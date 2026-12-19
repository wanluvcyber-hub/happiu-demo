require("dotenv").config();
require("express-async-errors"); // lets async route handlers pass errors to the error handler
const express = require("express");
const compression = require("compression");
const helmet = require("helmet");
const rateLimit = require("express-rate-limit");
const path = require("path");
const { ROOT_DIR, UPLOADS_DIR, initDb, getDb } = require("./db");
const { seedDatabase } = require("./seed");
const { startRetentionJob } = require("./services/retention");
const { requireAuth } = require("./middleware/auth");

const authRoutes = require("./routes/auth");
const stateRoutes = require("./routes/state");
const uploadRoutes = require("./routes/uploads");
const workSessionRoutes = require("./routes/work-sessions");
const applicationRoutes = require("./routes/applications");
const tutorRoutes = require("./routes/tutors");
const scheduleAiRoutes = require("./routes/schedule-ai");
const recommendationRoutes = require("./routes/recommendations");

function authorizeUploadAccess(folder) {
  return async (req, res, next) => {
    await requireAuth(req, res, () => {});
    if (!req.user) return;
    if (req.user.role === "admin") return next();
    const entityId = req.user.entityId;
    if (!entityId) {
      return res.status(403).json({ error: "บัญชีนี้ไม่มีสิทธิ์เข้าถึงไฟล์นี้" });
    }

    let relPath = "";
    try {
      relPath = decodeURIComponent(req.path || "").replace(/^\/+/, "");
    } catch {
      return res.status(400).json({ error: "พาธไฟล์ไม่ถูกต้อง" });
    }
    if (!relPath || relPath.includes("..") || relPath.includes("/") || relPath.includes("\\")) {
      return res.status(403).json({ error: "ไม่มีสิทธิ์เข้าถึงไฟล์นี้" });
    }

    const targetUrl = `/uploads/${folder}/${relPath}`;
    const db = getDb();
    let allowed = false;

    if (folder === "slips") {
      allowed = Boolean(
        await db.prepare(
          "SELECT 1 FROM work_sessions WHERE payment_proof = ? AND (student_id = ? OR employer_id = ?) LIMIT 1"
        ).get(targetUrl, entityId, entityId) ||
        await db.prepare(
          "SELECT 1 FROM applications WHERE work_proof = ? AND (student_id = ? OR employer_id = ?) LIMIT 1"
        ).get(targetUrl, entityId, entityId)
      );
    } else if (folder === "checkins") {
      allowed = Boolean(
        await db.prepare(
          "SELECT 1 FROM work_sessions WHERE (check_in_photo_url = ? OR check_out_photo_url = ?) AND (student_id = ? OR employer_id = ?) LIMIT 1"
        ).get(targetUrl, targetUrl, entityId, entityId)
      );
    } else if (folder === "chat") {
      allowed = Boolean(
        await db.prepare(
          "SELECT 1 FROM chat_messages WHERE photo_url = ? AND (student_id = ? OR employer_id = ?) LIMIT 1"
        ).get(targetUrl, entityId, entityId)
      );
    }

    if (!allowed) {
      allowed = Boolean(
        await db.prepare(
          `SELECT 1 FROM reports r
           LEFT JOIN jobs j ON j.id = r.job_id
           WHERE r.attachment = ? AND (r.student_id = ? OR j.employer_id = ?)
           LIMIT 1`
        ).get(targetUrl, entityId, entityId)
      );
    }

    if (!allowed) {
      return res.status(403).json({ error: "ไม่มีสิทธิ์เข้าถึงไฟล์นี้" });
    }
    next();
  };
}

async function createApp({ dbName } = {}) {
  const db = await initDb(dbName);
  if (process.env.AUTO_SEED !== "false") {
    await seedDatabase(db); // seeded demo accounts are inserted pre-verified
  }
  startRetentionJob(db);

  const app = express();
  app.disable("x-powered-by");
  if (process.env.RENDER || process.env.NODE_ENV === "production") {
    app.set("trust proxy", 1);
  }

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

  // Rate limiting (relaxed in test environment unless ENABLE_AUTH_RATE_LIMIT=true)
  const isTest = process.env.NODE_ENV === "test";
  // DISABLE_RATE_LIMIT=true turns off every limiter below (ignored in production and tests).
  const limitsOff = process.env.DISABLE_RATE_LIMIT === "true" && !isTest && process.env.NODE_ENV !== "production";
  if (limitsOff) console.warn("[rate-limit] DISABLED via DISABLE_RATE_LIMIT (development only)");
  if (!limitsOff && (!isTest || process.env.ENABLE_AUTH_RATE_LIMIT === "true")) {
    const authLimiter = rateLimit({
      windowMs: 15 * 60 * 1000,
      max: Number(process.env.AUTH_RATE_LIMIT_MAX || 30),
      standardHeaders: true,
      legacyHeaders: false,
      message: { error: "พยายามเข้าสู่ระบบหรือสมัครสมาชิกบ่อยเกินไป กรุณารอสักครู่" }
    });
    app.use("/api/auth/login", authLimiter);
    app.use("/api/auth/register", authLimiter);
    app.use("/api/auth/verify-email", authLimiter);
    app.use("/api/auth/resend-code", authLimiter);
  }
  if (!isTest && !limitsOff) {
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
      skip: req => req.path.startsWith("/auth/"),
      message: { error: "ส่งคำขอบ่อยเกินไป กรุณารอสักครู่" }
    });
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

  // Static uploaded images: sensitive folders (slips, checkins, chat) verify participant/owner access
  const immutableUploadOpts = { maxAge: "365d", immutable: true, setHeaders: res => res.setHeader("X-Content-Type-Options", "nosniff") };
  app.use("/uploads/slips", authorizeUploadAccess("slips"), express.static(path.join(UPLOADS_DIR, "slips"), immutableUploadOpts));
  app.use("/uploads/checkins", authorizeUploadAccess("checkins"), express.static(path.join(UPLOADS_DIR, "checkins"), immutableUploadOpts));
  app.use("/uploads/chat", authorizeUploadAccess("chat"), express.static(path.join(UPLOADS_DIR, "chat"), immutableUploadOpts));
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
  app.use("/api/recommendations", recommendationRoutes);
  app.use("/api", stateRoutes);

  // Serve Frontend Static Assets with proper caching (keeps bfcache working on HTML)
  // Dev: always revalidate (ETag -> 304 when unchanged) so edits show on a normal refresh.
  // Production keeps the 7d cache; bump the ?v= query in index.html when releasing.
  const isDevServe = !(process.env.RENDER || process.env.NODE_ENV === "production");
  const codeAssetOpts = isDevServe ? { maxAge: 0, etag: true, setHeaders: res => res.setHeader("Cache-Control", "no-cache") } : { maxAge: "7d" };
  app.use("/css", express.static(path.join(ROOT_DIR, "css"), codeAssetOpts));
  app.use("/js", express.static(path.join(ROOT_DIR, "js"), codeAssetOpts));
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
    // Any database-driver error (has an ER_* code / SQL state) or SQL-flavoured text is never shown to the client.
    const isDbError = Boolean(err.sqlState || err.sqlMessage || /^ER_/.test(String(err.code || "")));
    const isSafeClientMsg = !isDbError && status >= 400 && status < 500 && err.message && !/ER_|SQLSTATE|Data too long|for column|Incorrect \w+ value|Out of range|Data truncated|MySQL|SQL syntax|FOREIGN KEY|CHECK constraint|Unknown column|doesn't exist|Duplicate entry/i.test(err.message);
    if (!isSafeClientMsg) console.error("[HappiU Error]", err);
    res.status(status).json({ error: isSafeClientMsg ? err.message : "คำขอไม่ถูกต้องหรือไม่สามารถดำเนินการได้" });
  });

  return app;
}

if (require.main === module) {
  const PORT = Number(process.env.PORT || 8081);
  const HOST = process.env.HOST || (process.env.RENDER || process.env.PORT ? "0.0.0.0" : "127.0.0.1");
  createApp()
    .then(app => {
      app.listen(PORT, HOST, () => {
        console.log(`HappiU Full-Stack Server running at http://${HOST}:${PORT}`);
      });
    })
    .catch(err => {
      console.error("[HappiU] ไม่สามารถเริ่มเซิร์ฟเวอร์ได้ (ตรวจสอบการเชื่อมต่อ MySQL ใน .env):", err.message);
      process.exit(1);
    });
}

module.exports = { createApp };
