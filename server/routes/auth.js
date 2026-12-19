const express = require("express");
const bcrypt = require("bcryptjs");
const { getDb, makeId, getScopedState, tx, isDuplicateError } = require("../db");
const { signToken, setAuthCookie, clearAuthCookie, requireAuth } = require("../middleware/auth");
const { issueCode, checkCode } = require("../services/email-otp");
const { canSend, isMock, _lastMessage } = require("../services/mailer");
const { removeUpload } = require("../services/retention");

const router = express.Router();
const BCRYPT_ROUNDS = process.env.NODE_ENV === "test" ? 8 : 12;

function formatUserResponse(user) {
  return {
    id: user.id,
    identifier: user.identifier,
    role: user.role,
    displayName: user.display_name || user.displayName,
    entityId: user.entity_id || user.entityId
  };
}

const NU_EMAIL = /^[a-z0-9._%+-]+@nu\.ac\.th$/i;
const ANY_EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

// Reject arrays/objects/numbers: String({}) would otherwise become "[object Object]" and pass length checks.
const allStrings = (body, keys) => keys.every(k => body?.[k] === undefined || typeof body[k] === "string");
const BAD_TYPES = { error: "ข้อมูลที่ส่งมามีรูปแบบไม่ถูกต้อง" };

async function signIn(res, db, user, status = 200) {
  const formatted = formatUserResponse(user);
  const token = signToken(user);
  setAuthCookie(res, token);
  return res.status(status).json({ token, user: formatted, state: await getScopedState(db, formatted) });
}

// Demo inbox: only when SMTP is not configured and NODE_ENV !== "production".
function demoMail(email, issued) {
  const m = issued && isMock() ? _lastMessage() : null;
  if (!m || m.to !== String(email).toLowerCase()) return {};
  return { devMail: { to: m.to, subject: m.subject, text: m.text, code: (m.text.match(/\b(\d{6})\b/) || [])[1] || "" } };
}

async function sendVerification(db, email) {
  try {
    return await issueCode(db, email);
  } catch (err) {
    console.warn("[auth] could not send verification email:", err.message);
    return false;
  }
}

// Login: email (or legacy seeded code) + password. Unverified accounts get a fresh code.
router.post("/login", async (req, res) => {
  const db = getDb();
  if (!allStrings(req.body, ["identifier", "password"])) return res.status(400).json(BAD_TYPES);
  const rawId = String(req.body?.identifier || "").trim();
  const password = String(req.body?.password || "");

  if (!rawId || !password) {
    return res.status(400).json({ error: "กรุณากรอกอีเมลและรหัสผ่าน" });
  }

  const user = await db.prepare("SELECT * FROM users WHERE LOWER(identifier) = LOWER(?)").get(rawId);
  const ok = user ? await bcrypt.compare(password, user.password_hash) : false;
  if (!user || !ok) {
    return res.status(401).json({ error: "อีเมลหรือรหัสผ่านไม่ถูกต้อง" });
  }
  if (!user.email_verified_at) {
    const issued = await sendVerification(db, user.identifier);
    return res.status(403).json({
      error: "ยังไม่ได้ยืนยันอีเมล เราส่งรหัสยืนยันไปที่อีเมลของคุณแล้ว",
      verificationRequired: true,
      email: user.identifier,
      ...demoMail(user.identifier, issued)
    });
  }
  return signIn(res, db, user);
});

// Registration. Students: @nu.ac.th only. Employers: any email, then admin approval
// before they can publish jobs. Only what the service needs is collected (PDPA).
router.post("/register", async (req, res) => {
  const db = getDb();
  if (!allStrings(req.body, ["email", "identifier", "password", "name", "faculty", "major"])) return res.status(400).json(BAD_TYPES);
  const accountType = req.body?.accountType === "employer" ? "employer" : "student";
  const email = String(req.body?.email || req.body?.identifier || "").trim().toLowerCase();
  const password = String(req.body?.password || "");
  const displayName = String(req.body?.name || "").trim().slice(0, 80);

  if (!email || !password || !displayName) {
    return res.status(400).json({ error: "กรุณากรอกอีเมล ชื่อ และรหัสผ่านให้ครบ" });
  }
  // RFC 5321 limits: 254 chars overall, 64 before the @ (the student code is derived from it).
  if (email.length > 254 || email.split("@")[0].length > 64) {
    return res.status(400).json({ error: "อีเมลยาวเกินไป" });
  }
  if (accountType === "student" && !NU_EMAIL.test(email)) {
    return res.status(400).json({ error: "นิสิตต้องสมัครด้วยอีเมลมหาวิทยาลัย (@nu.ac.th)" });
  }
  if (accountType === "employer" && !ANY_EMAIL.test(email)) {
    return res.status(400).json({ error: "รูปแบบอีเมลไม่ถูกต้อง" });
  }
  if (password.length < 8 || password.length > 72) {
    return res.status(400).json({ error: "รหัสผ่านต้องมี 8–72 ตัวอักษร" });
  }
  if (req.body?.acceptPrivacy !== true) {
    return res.status(400).json({ error: "กรุณาอ่านและรับทราบประกาศความเป็นส่วนตัวก่อนสมัคร" });
  }
  if (!canSend()) {
    return res.status(503).json({ error: "ระบบส่งอีเมลยืนยันยังไม่พร้อม กรุณาติดต่อผู้ดูแลระบบ" });
  }

  const existing = await db.prepare("SELECT id, email_verified_at FROM users WHERE LOWER(identifier) = ?").get(email);
  if (existing) {
    // Unverified duplicate: just resend the code instead of revealing/locking the address.
    if (!existing.email_verified_at) {
      const issued = await sendVerification(db, email);
      return res.status(202).json({ verificationRequired: true, email, ...demoMail(email, issued) });
    }
    return res.status(409).json({ error: "อีเมลนี้มีบัญชีในระบบแล้ว" });
  }

  const passwordHash = await bcrypt.hash(password, BCRYPT_ROUNDS);
  const userId = makeId("usr");
  const nowIso = new Date().toISOString();

  try {
    await tx(async () => {
      let entityId;
      if (accountType === "student") {
        entityId = makeId("stu");
        const faculty = String(req.body?.faculty || "").trim().slice(0, 120);
        const major = String(req.body?.major || "").trim().slice(0, 120);
        const year = Math.max(1, Math.min(8, Number(req.body?.year || 1) || 1));
        const code = email.split("@")[0].toUpperCase();
        const nick = displayName.split(/\s+/)[0];
        await db.prepare(`
          INSERT INTO students (id, code, name, nick, year, faculty, major, contact, photo, intro, skills, experience, interests_json, availability, schedule_json)
          VALUES (?, ?, ?, ?, ?, ?, ?, ?, '', '', '', '', '[]', '', '[]')
        `).run(entityId, code, displayName, nick, year, faculty, major, email);
      } else {
        entityId = makeId("emp");
        const empType = ["campus", "near", "online"].includes(req.body?.type) ? req.body.type : "near";
        await db.prepare(`
          INSERT INTO employers (id, name, type, contact, status, reason, document)
          VALUES (?, ?, ?, ?, 'pending', 'รอเจ้าหน้าที่มหาวิทยาลัยตรวจสอบข้อมูลผู้จ้าง', '')
        `).run(entityId, displayName, empType, email);
      }
      await db.prepare(`
        INSERT INTO users (id, identifier, password_hash, role, display_name, entity_id, email_verified_at, created_at)
        VALUES (?, ?, ?, ?, ?, ?, NULL, ?)
      `).run(userId, email, passwordHash, accountType, displayName, entityId, nowIso);
    });
  } catch (txErr) {
    if (isDuplicateError(txErr)) {
      return res.status(409).json({ error: "อีเมลนี้มีบัญชีในระบบแล้ว" });
    }
    throw txErr;
  }

  const issued = await sendVerification(db, email);
  return res.status(202).json({ verificationRequired: true, email, ...demoMail(email, issued) });
});

router.post("/verify-email", async (req, res) => {
  const db = getDb();
  const email = String(req.body?.email || "").trim().toLowerCase();
  const code = String(req.body?.code || "").trim();
  if (!email || !/^\d{6}$/.test(code)) {
    return res.status(400).json({ error: "กรุณากรอกรหัสยืนยัน 6 หลัก" });
  }
  const user = await db.prepare("SELECT * FROM users WHERE LOWER(identifier) = ?").get(email);
  if (!user) return res.status(400).json({ error: "รหัสยืนยันไม่ถูกต้อง" });
  if (user.email_verified_at) return res.status(400).json({ error: "อีเมลนี้ยืนยันแล้ว กรุณาเข้าสู่ระบบ" });

  const result = await checkCode(db, email, code);
  if (result !== "ok") {
    const msg = {
      invalid: "รหัสยืนยันไม่ถูกต้อง",
      expired: "รหัสยืนยันหมดอายุแล้ว กรุณากดส่งรหัสใหม่",
      locked: "กรอกผิดหลายครั้งเกินไป กรุณากดส่งรหัสใหม่"
    }[result];
    return res.status(400).json({ error: msg });
  }
  await db.prepare("UPDATE users SET email_verified_at = ? WHERE id = ?").run(new Date().toISOString(), user.id);
  return signIn(res, db, await db.prepare("SELECT * FROM users WHERE id = ?").get(user.id));
});

// Always answers the same way so it can't be used to discover registered emails.
router.post("/resend-code", async (req, res) => {
  const db = getDb();
  const email = String(req.body?.email || "").trim().toLowerCase();
  const user = email && await db.prepare("SELECT email_verified_at FROM users WHERE LOWER(identifier) = ?").get(email);
  const issued = user && !user.email_verified_at ? await sendVerification(db, email) : false;
  // devMail is only present in demo mode (no SMTP, not production), so the new code can be shown.
  res.json({ ok: true, message: "หากอีเมลนี้รอการยืนยัน เราได้ส่งรหัสใหม่ให้แล้ว (ส่งซ้ำได้ทุก 1 นาที)", ...demoMail(email, issued) });
});

// PDPA right to erasure: delete the account and everything tied to it.
router.delete("/account", requireAuth, async (req, res) => {
  const db = getDb();
  const password = String(req.body?.password || "");
  const user = await db.prepare("SELECT * FROM users WHERE id = ?").get(req.user.id);
  if (!user) return res.status(404).json({ error: "ไม่พบบัญชี" });
  if (user.role === "admin") return res.status(400).json({ error: "บัญชีผู้ดูแลระบบลบเองไม่ได้" });
  if (!password || !(await bcrypt.compare(password, user.password_hash))) {
    return res.status(400).json({ error: "รหัสผ่านไม่ถูกต้อง" });
  }

  const col = user.role === "student" ? "student_id" : "employer_id";
  const files = [];
  for (const r of await db.prepare(`SELECT check_in_photo_url, check_out_photo_url, payment_proof FROM work_sessions WHERE ${col} = ?`).all(user.entity_id)) {
    files.push(r.check_in_photo_url, r.check_out_photo_url, r.payment_proof);
  }
  if (user.role === "student") {
    const st = await db.prepare("SELECT photo FROM students WHERE id = ?").get(user.entity_id);
    if (st) files.push(st.photo);
  }

  await tx(async () => {
    if (user.role === "student") await db.prepare("DELETE FROM students WHERE id = ?").run(user.entity_id);
    else await db.prepare("DELETE FROM employers WHERE id = ?").run(user.entity_id);
    await db.prepare("DELETE FROM users WHERE id = ?").run(user.id);
    await db.prepare("DELETE FROM email_otps WHERE email = ?").run(String(user.identifier).toLowerCase());
  });
  files.forEach(removeUpload);
  clearAuthCookie(res);
  res.json({ ok: true });
});

router.get("/config", (_req, res) => {
  res.json({ demoLogin: process.env.ENABLE_DEMO_LOGIN === "true" });
});

router.post("/logout", (_req, res) => {
  clearAuthCookie(res);
  res.json({ ok: true });
});

router.get("/me", requireAuth, async (req, res) => {
  const db = getDb();
  res.json({
    user: req.user,
    state: await getScopedState(db, req.user)
  });
});

module.exports = router;
