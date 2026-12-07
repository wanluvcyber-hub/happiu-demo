const express = require("express");
const bcrypt = require("bcryptjs");
const { getDb, makeId, getScopedState } = require("../db");
const { signToken, setAuthCookie, clearAuthCookie, requireAuth } = require("../middleware/auth");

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

// Unified Login: single identifier field (Student ID / Staff ID / Employer Email) + password
router.post("/login", async (req, res) => {
  const db = getDb();
  const rawId = String(req.body?.identifier || "").trim();
  const password = String(req.body?.password || "");

  if (!rawId || !password) {
    return res.status(400).json({ error: "กรุณากรอกรหัสประจำตัวหรืออีเมล และรหัสผ่าน" });
  }

  const normalized = rawId.includes("@") ? rawId.toLowerCase() : rawId.toUpperCase();
  const user = db.prepare("SELECT * FROM users WHERE UPPER(identifier) = UPPER(?)").get(normalized);

  const ok = user ? await bcrypt.compare(password, user.password_hash) : false;
  if (!user || !ok) {
    return res.status(401).json({ error: "รหัสประจำตัว/อีเมล หรือรหัสผ่านไม่ถูกต้อง" });
  }

  const formatted = formatUserResponse(user);
  const token = signToken(user);
  setAuthCookie(res, token);
  res.json({
    token,
    user: formatted,
    state: getScopedState(db, formatted)
  });
});

// Unified Registration: Student (by Student ID) or Employer (by Email)
router.post("/register", async (req, res) => {
  const db = getDb();
  const rawId = String(req.body?.identifier || "").trim();
  const password = String(req.body?.password || "");
  const displayName = String(req.body?.name || "").trim();

  if (!rawId || !password || !displayName) {
    return res.status(400).json({ error: "กรุณากรอกรหัสนิสิต/อีเมล ชื่อ และรหัสผ่านให้ครบ" });
  }
  if (password.length < 6 || password.length > 72) {
    return res.status(400).json({ error: "รหัสผ่านต้องมี 6–72 ตัวอักษร" });
  }

  const isEmail = rawId.includes("@");
  const role = isEmail ? "employer" : "student";
  const identifier = isEmail ? rawId.toLowerCase() : rawId.toUpperCase();

  const existing = db.prepare("SELECT id FROM users WHERE UPPER(identifier) = UPPER(?)").get(identifier);
  if (existing) {
    return res.status(409).json({ error: isEmail ? "อีเมลนี้มีบัญชีในระบบแล้ว" : "รหัสนิสิตนี้มีบัญชีในระบบแล้ว" });
  }

  const passwordHash = await bcrypt.hash(password, BCRYPT_ROUNDS);
  const userId = makeId("usr");

  if (role === "student") {
    const studentId = makeId("stu");
    const faculty = String(req.body?.faculty || "คณะวิทยาศาสตร์").trim();
    const major = String(req.body?.major || "วิทยาการคอมพิวเตอร์").trim();
    const year = Math.max(1, Math.min(6, Number(req.body?.year || 1) || 1));
    const contact = String(req.body?.contact || `${identifier.toLowerCase()}@nu.ac.th`).trim();
    const nick = String(req.body?.nick || displayName.split(/\s+/)[0]).trim();

    db.exec("BEGIN IMMEDIATE");
    try {
      db.prepare(`
        INSERT INTO students (id, code, name, nick, year, faculty, major, contact, photo, intro, skills, experience, interests_json, availability, schedule_json)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, '', '', '', '', '[]', '', '[]')
      `).run(studentId, identifier, displayName, nick, year, faculty, major, contact);

      db.prepare(`
        INSERT INTO users (id, identifier, password_hash, role, display_name, entity_id)
        VALUES (?, ?, ?, 'student', ?, ?)
      `).run(userId, identifier, passwordHash, displayName, studentId);
      db.exec("COMMIT");
    } catch (txErr) {
      db.exec("ROLLBACK");
      if (/UNIQUE constraint/i.test(txErr?.message || "")) {
        return res.status(409).json({ error: "รหัสนิสิตนี้มีบัญชีในระบบแล้ว" });
      }
      throw txErr;
    }

    const user = db.prepare("SELECT * FROM users WHERE id = ?").get(userId);
    const formatted = formatUserResponse(user);
    const token = signToken(user);
    setAuthCookie(res, token);
    return res.status(201).json({
      token,
      user: formatted,
      state: getScopedState(db, formatted)
    });
  }

  // Employer registration
  const empId = makeId("emp");
  const empType = ["campus", "near", "online"].includes(req.body?.type) ? req.body.type : "near";

  db.exec("BEGIN IMMEDIATE");
  try {
    db.prepare(`
      INSERT INTO employers (id, name, type, contact, status, reason, document)
      VALUES (?, ?, ?, ?, 'pending', 'รอเจ้าหน้าที่มหาวิทยาลัยตรวจสอบข้อมูลผู้จ้าง', '')
    `).run(empId, displayName, empType, identifier);

    db.prepare(`
      INSERT INTO users (id, identifier, password_hash, role, display_name, entity_id)
      VALUES (?, ?, ?, 'employer', ?, ?)
    `).run(userId, identifier, passwordHash, displayName, empId);
    db.exec("COMMIT");
  } catch (txErr) {
    db.exec("ROLLBACK");
    if (/UNIQUE constraint/i.test(txErr?.message || "")) {
      return res.status(409).json({ error: "อีเมลนี้มีบัญชีในระบบแล้ว" });
    }
    throw txErr;
  }

  const user = db.prepare("SELECT * FROM users WHERE id = ?").get(userId);
  const formatted = formatUserResponse(user);
  const token = signToken(user);
  setAuthCookie(res, token);
  return res.status(201).json({
    token,
    user: formatted,
    state: getScopedState(db, formatted)
  });
});

router.post("/logout", (_req, res) => {
  clearAuthCookie(res);
  res.json({ ok: true });
});

router.get("/me", requireAuth, (req, res) => {
  const db = getDb();
  res.json({
    user: req.user,
    state: getScopedState(db, req.user)
  });
});

module.exports = router;
