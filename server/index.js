require("dotenv").config();
const express = require("express");
const compression = require("compression");
const helmet = require("helmet");
const rateLimit = require("express-rate-limit");
const path = require("path");
const { ROOT_DIR, UPLOADS_DIR, initDb } = require("./db");
const { seedDatabase } = require("./seed");
const { requireAuth } = require("./middleware/auth");

const authRoutes = require("./routes/auth");
const stateRoutes = require("./routes/state");
const uploadRoutes = require("./routes/uploads");
const workSessionRoutes = require("./routes/work-sessions");
const applicationRoutes = require("./routes/applications");
const tutorRoutes = require("./routes/tutors");
const scheduleAiRoutes = require("./routes/schedule-ai");

function createApp({ dbPath } = {}) {
  const db = initDb(dbPath);
  if (process.env.NODE_ENV !== "production" || process.env.AUTO_SEED === "true") {
    seedDatabase(db);
  }

  const app = express();
  app.disable("x-powered-by");

  // Security headers (CSP, nosniff, X-Frame-Options, Referrer-Policy, HSTS in prod)
  app.use(helmet({
    contentSecurityPolicy: {
      directives: {
        defaultSrc: ["'self'"],
        scriptSrc: ["'self'"],
        styleSrc: ["'self'", "'unsafe-inline'"],
        imgSrc: ["'self'", "data:", "blob:"],
        fontSrc: ["'self'", "data:"],
        connectSrc: ["'self'"],
        mediaSrc: ["'self'", "blob:"],
        objectSrc: ["'none'"],
        frameAncestors: ["'none'"]
      }
    },
    crossOriginEmbedderPolicy: false
  }));

  // HTTP compression (gzip/deflate)
  app.use(compression());

  // Rate limiting (relaxed in test environment)
  const isTest = process.env.NODE_ENV === "test";
  if (!isTest) {
    const authLimiter = rateLimit({
      windowMs: 15 * 60 * 1000,
      max: 20,
      standardHeaders: true,
      legacyHeaders: false,
      message: { error: "พยายามเข้าสู่ระบบบ่อยเกินไป กรุณารอสักครู่แล้วลองใหม่" }
    });
    const aiLimiter = rateLimit({
      windowMs: 60 * 60 * 1000,
      max: 20,
      standardHeaders: true,
      legacyHeaders: false,
      message: { error: "ใช้งาน AI แปลงตารางเรียนเกินโควต้าต่อชั่วโมง กรุณารอสักครู่" }
    });
    const apiLimiter = rateLimit({
      windowMs: 15 * 60 * 1000,
      max: 400,
      standardHeaders: true,
      legacyHeaders: false,
      message: { error: "ส่งคำขอบ่อยเกินไป กรุณารอสักครู่" }
    });
    app.use("/api/auth/login", authLimiter);
    app.use("/api/auth/register", authLimiter);
    app.use("/api/schedule/ai-parse", aiLimiter);
    app.use("/api", apiLimiter);
  }

  // Tighter global JSON body limit; larger limit only on image/base64 routes
  const largeJson = express.json({ limit: "12mb" });
  app.use("/api/uploads", largeJson);
  app.use("/api/schedule/ai-parse", largeJson);
  app.use("/api/work-sessions", largeJson);
  app.use("/api/applications", largeJson);
  app.use(express.json({ limit: "512kb" }));
  app.use(express.urlencoded({ extended: true, limit: "512kb" }));

  // Static uploaded images: sensitive folders (slips, checkins, chat) require auth
  const immutableUploadOpts = { maxAge: "365d", immutable: true, setHeaders: res => res.setHeader("X-Content-Type-Options", "nosniff") };
  app.use("/uploads/slips", requireAuth, express.static(path.join(UPLOADS_DIR, "slips"), immutableUploadOpts));
  app.use("/uploads/checkins", requireAuth, express.static(path.join(UPLOADS_DIR, "checkins"), immutableUploadOpts));
  app.use("/uploads/chat", requireAuth, express.static(path.join(UPLOADS_DIR, "chat"), immutableUploadOpts));
  app.use("/uploads/profiles", express.static(path.join(UPLOADS_DIR, "profiles"), immutableUploadOpts));
  app.use("/uploads/banners", express.static(path.join(UPLOADS_DIR, "banners"), immutableUploadOpts));

  // Health check
  app.get("/api/health", (_req, res) => {
    res.json({ ok: true, service: "happiu-api", now: new Date().toISOString() });
  });

  // API Routes
  app.use("/api/auth", authRoutes);
  app.use("/api/uploads", uploadRoutes);
  app.use("/api/work-sessions", workSessionRoutes);
  app.use("/api/applications", applicationRoutes);
  app.use("/api/tutors", tutorRoutes);
  app.use("/api/schedule", scheduleAiRoutes);
  app.use("/api", stateRoutes);

  // Serve Frontend Static Assets with proper caching (keeps bfcache working on HTML)
  app.use("/css", express.static(path.join(ROOT_DIR, "css"), { maxAge: "7d" }));
  app.use("/js", express.static(path.join(ROOT_DIR, "js"), { maxAge: "7d" }));
  app.use("/img", express.static(path.join(ROOT_DIR, "img"), { maxAge: "30d" }));
  app.use("/fonts", express.static(path.join(ROOT_DIR, "fonts"), { maxAge: "365d", immutable: true }));
  const htmlHeaders = res => res.setHeader("Cache-Control", "no-cache");
  app.get("/", (_req, res) => {
    htmlHeaders(res);
    res.sendFile(path.join(ROOT_DIR, "index.html"));
  });
  app.get("/index.html", (_req, res) => {
    htmlHeaders(res);
    res.sendFile(path.join(ROOT_DIR, "index.html"));
  });

  // Global error handler (never leak raw SQLite/internal errors)
  app.use((err, _req, res, _next) => {
    if (!err) return res.status(500).json({ error: "เกิดข้อผิดพลาดภายในเซิร์ฟเวอร์" });
    if (err.code === "LIMIT_FILE_SIZE") {
      return res.status(413).json({ error: "ไฟล์รูปภาพใหญ่เกินกำหนด (สูงสุด 8 MB)" });
    }
    const status = err.status || (err.type === "entity.too.large" ? 413 : 400);
    const isSafeClientMsg = status >= 400 && status < 500 && err.message && !/SQLITE_|FOREIGN KEY|CHECK constraint|no such/i.test(err.message);
    if (!isSafeClientMsg) console.error("[HappiU Error]", err);
    res.status(status).json({ error: isSafeClientMsg ? err.message : "คำขอไม่ถูกต้องหรือไม่สามารถดำเนินการได้" });
  });

  return app;
}

if (require.main === module) {
  const PORT = Number(process.env.PORT || 8081);
  const HOST = process.env.HOST || (process.env.RENDER || process.env.PORT ? "0.0.0.0" : "127.0.0.1");
  const app = createApp();
  app.listen(PORT, HOST, () => {
    console.log(`HappiU Full-Stack Server running at http://${HOST}:${PORT}`);
  });
}

module.exports = { createApp };
