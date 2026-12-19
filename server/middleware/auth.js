const crypto = require("crypto");
const jwt = require("jsonwebtoken");
const { getDb } = require("../db");

const IS_PROD = process.env.NODE_ENV === "production";
const COOKIE_NAME = "happiu_session";
const JWT_EXPIRES_IN = "7d";
const COOKIE_MAX_AGE_MS = 7 * 24 * 60 * 60 * 1000;

const INSECURE_JWT_PLACEHOLDERS = [
  "change-in-prod",
  "change-this-secret",
  "replace-with-"
];

function resolveJwtSecret(env = process.env) {
  const configured = String(env.JWT_SECRET || "").trim();
  const isProd = env.NODE_ENV === "production";
  if (isProd) {
    const lower = configured.toLowerCase();
    if (
      !configured ||
      configured.length < 32 ||
      INSECURE_JWT_PLACEHOLDERS.some(placeholder => lower.includes(placeholder))
    ) {
      throw new Error("FATAL: JWT_SECRET must be set to a strong secret (>= 32 chars) in production.");
    }
    return configured;
  }
  return configured || crypto.randomBytes(32).toString("hex");
}

const JWT_SECRET = resolveJwtSecret();

function signToken(user) {
  return jwt.sign(
    {
      sub: user.id,
      identifier: user.identifier,
      role: user.role,
      entityId: user.entity_id || user.entityId || null,
      displayName: user.display_name || user.displayName || ""
    },
    JWT_SECRET,
    { algorithm: "HS256", expiresIn: JWT_EXPIRES_IN }
  );
}

function setAuthCookie(res, token) {
  res.cookie(COOKIE_NAME, token, {
    httpOnly: true,
    sameSite: "lax",
    secure: IS_PROD,
    maxAge: COOKIE_MAX_AGE_MS,
    path: "/"
  });
}

function clearAuthCookie(res) {
  res.clearCookie(COOKIE_NAME, {
    httpOnly: true,
    sameSite: "lax",
    secure: IS_PROD,
    path: "/"
  });
}

function parseCookies(cookieHeader) {
  const map = {};
  if (!cookieHeader) return map;
  for (const part of String(cookieHeader).split(";")) {
    const idx = part.indexOf("=");
    if (idx <= 0) continue;
    const k = part.slice(0, idx).trim();
    const v = part.slice(idx + 1).trim();
    try { map[k] = decodeURIComponent(v); } catch { map[k] = v; }
  }
  return map;
}

function extractToken(req) {
  const auth = req.headers.authorization || "";
  if (auth.startsWith("Bearer ")) return auth.slice(7).trim();
  const cookies = parseCookies(req.headers.cookie);
  if (cookies[COOKIE_NAME]) return cookies[COOKIE_NAME];
  return null;
}

async function optionalAuth(req, _res, next) {
  const token = extractToken(req);
  if (!token) {
    req.user = null;
    return next();
  }
  let user = null;
  try {
    const payload = jwt.verify(token, JWT_SECRET, { algorithms: ["HS256"] });
    const db = getDb();
    user = await db.prepare("SELECT id, identifier, role, display_name, entity_id FROM users WHERE id = ?").get(payload.sub);
  } catch {
    user = null;
  }
  req.user = user
    ? {
        id: user.id,
        identifier: user.identifier,
        role: user.role,
        displayName: user.display_name,
        entityId: user.entity_id
      }
    : null;
  next();
}

async function requireAuth(req, res, next) {
  await optionalAuth(req, res, () => {});
  if (!req.user) {
    return res.status(401).json({ error: "กรุณาเข้าสู่ระบบก่อนดำเนินการ" });
  }
  next();
}

function requireRole(...roles) {
  return async (req, res, next) => {
    await requireAuth(req, res, () => {});
    if (!req.user) return;
    if (!roles.includes(req.user.role)) {
      return res.status(403).json({ error: "บัญชีนี้ไม่มีสิทธิ์ใช้งานส่วนนี้" });
    }
    next();
  };
}

module.exports = {
  COOKIE_NAME,
  JWT_SECRET,
  resolveJwtSecret,
  signToken,
  setAuthCookie,
  clearAuthCookie,
  optionalAuth,
  requireAuth,
  requireRole
};
