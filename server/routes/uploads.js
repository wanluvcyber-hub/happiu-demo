const express = require("express");
const fs = require("fs");
const path = require("path");
const multer = require("multer");
const { UPLOADS_DIR, getDb, makeId } = require("../db");
const { requireAuth } = require("../middleware/auth");

const router = express.Router();

const ALLOWED_MIME = new Set(["image/jpeg", "image/png", "image/webp"]);
const EXT_BY_MIME = {
  "image/jpeg": ".jpg",
  "image/png": ".png",
  "image/webp": ".webp"
};

function detectImageMagic(buf) {
  if (!Buffer.isBuffer(buf) || buf.length < 12) return null;
  // JPEG: FF D8 FF
  if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return "image/jpeg";
  // PNG: 89 50 4E 47 0D 0A 1A 0A
  if (buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47) return "image/png";
  // WebP: RIFF....WEBP
  if (
    buf[0] === 0x52 && buf[1] === 0x49 && buf[2] === 0x46 && buf[3] === 0x46 &&
    buf[8] === 0x57 && buf[9] === 0x45 && buf[10] === 0x42 && buf[11] === 0x50
  ) return "image/webp";
  return null;
}

function verifyUploadedFileMagic(filePath) {
  try {
    const fd = fs.openSync(filePath, "r");
    const header = Buffer.alloc(16);
    const bytesRead = fs.readSync(fd, header, 0, 16, 0);
    fs.closeSync(fd);
    return detectImageMagic(header.subarray(0, bytesRead));
  } catch {
    return null;
  }
}

function makeUploader(folder) {
  const dest = path.join(UPLOADS_DIR, folder);
  fs.mkdirSync(dest, { recursive: true });
  return multer({
    storage: multer.diskStorage({
      destination: (_req, _file, cb) => cb(null, dest),
      filename: (_req, file, cb) => {
        const ext = EXT_BY_MIME[file.mimetype] || ".jpg";
        cb(null, `${makeId(folder)}${ext}`);
      }
    }),
    limits: { fileSize: 8 * 1024 * 1024 },
    fileFilter: (_req, file, cb) => {
      if (ALLOWED_MIME.has(file.mimetype)) cb(null, true);
      else cb(new Error("รองรับเฉพาะไฟล์รูปภาพ JPG, PNG หรือ WebP"));
    }
  });
}

function saveDataUrlImage(dataUrl, folder) {
  if (typeof dataUrl !== "string") return null;
  const match = dataUrl.match(/^data:(image\/(?:jpeg|png|webp));base64,([A-Za-z0-9+/=]+)$/);
  if (!match) return null;
  const buf = Buffer.from(match[2], "base64");
  if (buf.length > 8 * 1024 * 1024) throw new Error("ไฟล์รูปใหญ่เกิน 8 MB");
  const detectedMime = detectImageMagic(buf);
  if (!detectedMime) throw new Error("เนื้อหาไฟล์ไม่ใช่รูปภาพ JPG, PNG หรือ WebP ที่ถูกต้อง");
  const dest = path.join(UPLOADS_DIR, folder);
  fs.mkdirSync(dest, { recursive: true });
  const filename = `${makeId(folder)}${EXT_BY_MIME[detectedMime] || ".jpg"}`;
  fs.writeFileSync(path.join(dest, filename), buf);
  return `/uploads/${folder}/${filename}`;
}

const profileUpload = makeUploader("profiles");
const bannerUpload = makeUploader("banners");
const chatUpload = makeUploader("chat");

// Placeholder SVG for seeded sample check-in/out and payment slip records
router.get("/placeholder/:kind", (req, res) => {
  if (req.params.kind === "slip") {
    const slipSvg = `<svg xmlns="http://www.w3.org/2000/svg" width="540" height="680" viewBox="0 0 540 680">
      <defs><linearGradient id="sg" x1="0" y1="0" x2="1" y2="1"><stop offset="0%" stop-color="#ecfdf5"/><stop offset="100%" stop-color="#f8fafc"/></linearGradient></defs>
      <rect width="540" height="680" fill="#f1f5f9"/>
      <rect x="30" y="30" width="480" height="620" rx="20" fill="url(#sg)" stroke="#cbd5e1" stroke-width="2"/>
      <circle cx="270" cy="112" r="36" fill="#10b981"/>
      <path d="M254 112l11 11 22-24" fill="none" stroke="#ffffff" stroke-width="6" stroke-linecap="round" stroke-linejoin="round"/>
      <text x="270" y="180" text-anchor="middle" fill="#065f46" font-family="sans-serif" font-size="24" font-weight="700">โอนเงินค่าจ้างสำเร็จ</text>
      <text x="270" y="212" text-anchor="middle" fill="#475569" font-family="sans-serif" font-size="15">สลิปโอนเงินตัวอย่างจากระบบ HappiU</text>
      <line x1="64" y1="244" x2="476" y2="244" stroke="#cbd5e1" stroke-dasharray="6 6" stroke-width="2"/>
      <text x="68" y="294" fill="#64748b" font-family="sans-serif" font-size="15">ผู้โอน (ผู้จ้าง)</text>
      <text x="472" y="294" text-anchor="end" fill="#0f172a" font-family="sans-serif" font-size="16" font-weight="700">ผู้ประกอบการ / หน่วยงาน มน.</text>
      <text x="68" y="346" fill="#64748b" font-family="sans-serif" font-size="15">ผู้รับเงิน (นิสิต)</text>
      <text x="472" y="346" text-anchor="end" fill="#0f172a" font-family="sans-serif" font-size="16" font-weight="700">นิสิตมหาวิทยาลัยนเรศวร</text>
      <text x="68" y="398" fill="#64748b" font-family="sans-serif" font-size="15">สถานะรายการ</text>
      <text x="472" y="398" text-anchor="end" fill="#047857" font-family="sans-serif" font-size="16" font-weight="700">PAID · ชำระค่าจ้างแล้ว</text>
      <rect x="64" y="446" width="412" height="96" rx="14" fill="#ffffff" stroke="#d1fae5" stroke-width="2"/>
      <text x="270" y="486" text-anchor="middle" fill="#475569" font-family="sans-serif" font-size="14">บันทึกหลักฐานการจ่ายค่าจ้างรายรอบ</text>
      <text x="270" y="518" text-anchor="middle" fill="#c2410c" font-family="sans-serif" font-size="18" font-weight="700">HappiU Verified Payment Slip</text>
      <text x="270" y="608" text-anchor="middle" fill="#64748b" font-family="sans-serif" font-size="13">ภาพสลิปตัวอย่างสำหรับข้อมูลเริ่มต้นในระบบเดโม</text>
    </svg>`;
    res.setHeader("Content-Type", "image/svg+xml; charset=utf-8");
    res.setHeader("Cache-Control", "public, max-age=86400");
    return res.send(slipSvg);
  }
  const isOut = req.params.kind === "checkout";
  const label = isOut ? "CHECK-OUT" : "CHECK-IN";
  const bg = isOut ? "#1e3a5f" : "#0f4c3a";
  const accent = isOut ? "#f97316" : "#10b981";
  const timeText = isOut ? "20:00 น." : "17:00 น.";
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="640" height="420" viewBox="0 0 640 420">
    <defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0%" stop-color="${bg}"/><stop offset="100%" stop-color="#0f172a"/></linearGradient></defs>
    <rect width="640" height="420" fill="url(#g)"/>
    <circle cx="320" cy="150" r="56" fill="rgba(255,255,255,0.12)"/>
    <text x="320" y="160" text-anchor="middle" fill="#ffffff" font-family="sans-serif" font-size="24" font-weight="700">HappiU</text>
    <rect x="24" y="300" width="592" height="96" rx="14" fill="rgba(15,23,42,0.78)" stroke="${accent}" stroke-width="2"/>
    <rect x="40" y="318" width="126" height="28" rx="14" fill="${accent}"/>
    <text x="103" y="337" text-anchor="middle" fill="#ffffff" font-family="sans-serif" font-size="14" font-weight="700">${label}</text>
    <text x="182" y="338" fill="#ffffff" font-family="sans-serif" font-size="18" font-weight="700">เวลา ${timeText} · ห้องสมุด มน.</text>
    <text x="40" y="374" fill="#cbd5e1" font-family="sans-serif" font-size="14">ภาพตัวอย่างการลงเวลาเข้า-ออกงาน (ประทับเวลาจากระบบ HappiU)</text>
  </svg>`;
  res.setHeader("Content-Type", "image/svg+xml; charset=utf-8");
  res.setHeader("Cache-Control", "public, max-age=86400");
  res.send(svg);
});

function validateMultipartImage(req, folder) {
  if (!req.file) return "";
  if (!verifyUploadedFileMagic(req.file.path)) {
    try { fs.unlinkSync(req.file.path); } catch {}
    throw new Error("เนื้อหาไฟล์ไม่ใช่รูปภาพ JPG, PNG หรือ WebP ที่ถูกต้อง");
  }
  return `/uploads/${folder}/${req.file.filename}`;
}

router.post("/profile", requireAuth, profileUpload.single("photo"), async (req, res) => {
  try {
    let url = "";
    if (req.file) {
      url = validateMultipartImage(req, "profiles");
    } else if (req.body?.photoDataUrl) {
      url = saveDataUrlImage(req.body.photoDataUrl, "profiles");
    }
    if (!url) return res.status(400).json({ error: "กรุณาเลือกรูปโปรไฟล์ (JPG, PNG หรือ WebP)" });

    if (req.user.role === "student" && req.user.entityId) {
      const db = getDb();
      await db.prepare("UPDATE students SET photo = ? WHERE id = ?").run(url, req.user.entityId);
    }
    res.json({ url });
  } catch (err) {
    if (req.file?.path) { try { fs.unlinkSync(req.file.path); } catch {} }
    res.status(400).json({ error: err.message || "อัปโหลดรูปไม่สำเร็จ" });
  }
});

router.post("/banner", requireAuth, bannerUpload.single("photo"), (req, res) => {
  try {
    let url = "";
    if (req.file) {
      url = validateMultipartImage(req, "banners");
    } else if (req.body?.photoDataUrl) {
      url = saveDataUrlImage(req.body.photoDataUrl, "banners");
    }
    if (!url) return res.status(400).json({ error: "กรุณาเลือกรูปแบนเนอร์ (JPG, PNG หรือ WebP)" });
    res.json({ url });
  } catch (err) {
    res.status(400).json({ error: err.message || "อัปโหลดแบนเนอร์ไม่สำเร็จ" });
  }
});

router.post("/chat", requireAuth, chatUpload.single("photo"), (req, res) => {
  try {
    let url = "";
    if (req.file) {
      url = validateMultipartImage(req, "chat");
    } else if (req.body?.photoDataUrl) {
      url = saveDataUrlImage(req.body.photoDataUrl, "chat");
    }
    if (!url) return res.status(400).json({ error: "กรุณาเลือกรูปภาพ (JPG, PNG หรือ WebP)" });
    res.json({ url });
  } catch (err) {
    if (req.file?.path) { try { fs.unlinkSync(req.file.path); } catch {} }
    res.status(400).json({ error: err.message || "อัปโหลดรูปไม่สำเร็จ" });
  }
});

module.exports = router;
module.exports.saveDataUrlImage = saveDataUrlImage;
module.exports.makeUploader = makeUploader;
module.exports.verifyUploadedFileMagic = verifyUploadedFileMagic;
