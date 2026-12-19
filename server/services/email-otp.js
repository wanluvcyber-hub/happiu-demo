// One-time email verification codes: 6 digits, stored as salted SHA-256,
// valid 10 minutes, 5 attempts, 60 s resend cooldown.
const crypto = require("crypto");
const { sendMail, isMock } = require("./mailer");

// Demo mode (no SMTP, not production): the random code is shown in the page; no resend cooldown.

const TTL_MS = 10 * 60 * 1000;
const COOLDOWN_MS = 60 * 1000;
const MAX_ATTEMPTS = 5;

const hash = (salt, code) => crypto.createHash("sha256").update(salt + ":" + code).digest("hex");

/** Issue (or re-issue) a code. Returns false when still in cooldown. */
async function issueCode(db, email) {
  const key = email.toLowerCase();
  const row = await db.prepare("SELECT last_sent_at FROM email_otps WHERE email = ?").get(key);
  const demo = isMock();
  if (!demo && row && Date.now() - Date.parse(row.last_sent_at) < COOLDOWN_MS) return false;

  const code = String(crypto.randomInt(0, 1_000_000)).padStart(6, "0");
  const salt = crypto.randomBytes(16).toString("hex");
  const now = new Date();
  await db.prepare(`
    INSERT INTO email_otps (email, code_hash, salt, expires_at, attempts, last_sent_at)
    VALUES (?, ?, ?, ?, 0, ?)
    ON DUPLICATE KEY UPDATE code_hash = VALUES(code_hash), salt = VALUES(salt),
      expires_at = VALUES(expires_at), attempts = 0, last_sent_at = VALUES(last_sent_at)
  `).run(key, hash(salt, code), salt, new Date(now.getTime() + TTL_MS).toISOString(), now.toISOString());

  await sendMail({
    to: key,
    subject: `รหัสยืนยันอีเมล HappiU: ${code}`,
    text: `รหัสยืนยันอีเมลของคุณคือ ${code}\nรหัสนี้ใช้ได้ 10 นาที หากคุณไม่ได้สมัคร HappiU ไม่ต้องทำอะไร`
  });
  return true;
}

/** Returns "ok" | "invalid" | "expired" | "locked". Consumes the code on success. */
async function checkCode(db, email, code) {
  const key = email.toLowerCase();
  const row = await db.prepare("SELECT * FROM email_otps WHERE email = ?").get(key);
  if (!row) return "invalid";
  if (row.attempts >= MAX_ATTEMPTS) return "locked";
  if (Date.now() > Date.parse(row.expires_at)) return "expired";
  const given = Buffer.from(hash(row.salt, String(code || "").trim()), "hex");
  const want = Buffer.from(row.code_hash, "hex");
  if (given.length !== want.length || !crypto.timingSafeEqual(given, want)) {
    await db.prepare("UPDATE email_otps SET attempts = attempts + 1 WHERE email = ?").run(key);
    return "invalid";
  }
  await db.prepare("DELETE FROM email_otps WHERE email = ?").run(key);
  return "ok";
}

module.exports = { issueCode, checkCode };
