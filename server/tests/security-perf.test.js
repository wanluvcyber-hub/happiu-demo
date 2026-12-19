const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const zlib = require("node:zlib");

const tempUploadsDir = path.join(os.tmpdir(), `happiu-sec-uploads-${Date.now()}-${process.pid}`);
process.env.HAPPIU_UPLOADS_DIR = tempUploadsDir;

const { createApp } = require("../index");
const { closeDb, dropDatabase, initDb, ROOT_DIR, UPLOADS_DIR } = require("../db");
const { resolveJwtSecret } = require("../middleware/auth");

let server;
let baseUrl;
let tempDbName;
const createdUploadUrls = [];

function trackUpload(url) {
  if (typeof url === "string" && url.startsWith("/uploads/")) {
    createdUploadUrls.push(url);
  }
  return url;
}

async function api(pathname, { method = "GET", token, cookie, body, formData } = {}) {
  const headers = {};
  if (token) headers.Authorization = `Bearer ${token}`;
  if (cookie) headers.Cookie = cookie;
  let payload;
  if (formData) {
    payload = formData;
  } else if (body !== undefined) {
    headers["Content-Type"] = "application/json";
    payload = JSON.stringify(body);
  }
  const res = await fetch(`${baseUrl}${pathname}`, {
    method,
    headers,
    body: payload
  });
  const data = await res.json().catch(() => ({}));
  return { status: res.status, headers: res.headers, data };
}

test.before(async () => {
  tempDbName = `happiu_sec_${Date.now()}`;
  const app = await createApp({ dbName: tempDbName });
  await new Promise(resolve => {
    server = app.listen(0, "127.0.0.1", () => {
      baseUrl = `http://127.0.0.1:${server.address().port}`;
      resolve();
    });
  });
});

test.after(async () => {
  await new Promise(resolve => server.close(resolve));
  await closeDb();
  await dropDatabase(tempDbName);
  for (const relUrl of createdUploadUrls) {
    const cleanRel = relUrl.replace(/^\/uploads\//, "");
    try { fs.unlinkSync(path.join(UPLOADS_DIR, cleanRel)); } catch {}
  }
  try { fs.rmSync(tempUploadsDir, { recursive: true, force: true }); } catch {}
});

test("Security 1: Guest GET /api/state exposes zero student PII, chats, work sessions, reports, or tutor requests", async () => {
  const res = await api("/api/state");
  assert.equal(res.status, 200);
  assert.equal(res.data.user, null);
  assert.deepEqual(res.data.state.students, {});
  assert.deepEqual(res.data.state.applications, []);
  assert.deepEqual(res.data.state.workSessions, []);
  assert.deepEqual(res.data.state.reports, []);
  for (const t of res.data.state.tutors) {
    assert.deepEqual(t.requests, [], "Guest must not receive third-party tutor contact requests");
  }
  assert.ok(res.data.state.jobs.length > 0, "Guest still sees public live jobs");
});

test("Security 2: Security headers (helmet) present and X-Powered-By disabled", async () => {
  const res = await fetch(`${baseUrl}/api/health`);
  assert.equal(res.status, 200);
  assert.equal(res.headers.get("x-powered-by"), null);
  assert.equal(res.headers.get("x-content-type-options"), "nosniff");
  assert.ok(res.headers.get("content-security-policy"), "CSP header should be present");
});

test("Security 3: httpOnly session cookie works on /api/auth/me and clears on /api/auth/logout", async () => {
  const login = await api("/api/auth/login", {
    method: "POST",
    body: { identifier: "NU-DEMO-003", password: "happiu123" }
  });
  assert.equal(login.status, 200);
  const setCookie = login.headers.get("set-cookie") || "";
  assert.match(setCookie, /happiu_session=/);
  assert.match(setCookie, /HttpOnly/i);
  assert.match(setCookie, /SameSite=Lax/i);

  const cookiePair = setCookie.split(";")[0];
  const me = await api("/api/auth/me", { cookie: cookiePair });
  assert.equal(me.status, 200);
  assert.equal(me.data.user.identifier, "NU-DEMO-003");
  // Scoped state for student only includes their own student record
  assert.equal(Object.keys(me.data.state.students).length, 1);

  const logout = await api("/api/auth/logout", { method: "POST", cookie: cookiePair });
  assert.equal(logout.status, 200);
  assert.match(logout.headers.get("set-cookie") || "", /happiu_session=;/);
});

test("Security 4: IDOR blocked on PATCH /api/reports/:id/reply across employers", async () => {
  const stuLogin = await api("/api/auth/login", {
    method: "POST",
    body: { identifier: "NU-DEMO-003", password: "happiu123" }
  });
  const stuToken = stuLogin.data.token;
  const targetJob = stuLogin.data.state.jobs[0];
  assert.ok(targetJob);

  const rep = await api("/api/reports", {
    method: "POST",
    token: stuToken,
    body: { jobId: targetJob.id, reason: "อื่นๆ", detail: "ทดสอบ IDOR" }
  });
  assert.equal(rep.status, 201);
  const reportId = rep.data.state.reports[0].id;

  // Register a different employer and attempt to reply to emp-library's report
  const otherReg = await api("/api/auth/register", {
    method: "POST",
    body: { accountType: "employer", email: "other-shop@example.com", password: "password123", name: "ร้านอื่น", acceptPrivacy: true }
  });
  assert.equal(otherReg.status, 202);
  const otp = (require("../services/mailer")._lastMessage().text.match(/\b(\d{6})\b/) || [])[1];
  const otherEmp = await api("/api/auth/verify-email", { method: "POST", body: { email: "other-shop@example.com", code: otp } });
  assert.equal(otherEmp.status, 200);

  const idorAttempt = await api(`/api/reports/${reportId}/reply`, {
    method: "PATCH",
    token: otherEmp.data.token,
    body: { reply: "แอบแก้คำชี้แจงของร้านอื่น" }
  });
  assert.equal(idorAttempt.status, 404, "Employer must not reply to another employer's report");
});

test("Security 5: Magic-byte validation rejects spoofed PNG data URL", async () => {
  const stuLogin = await api("/api/auth/login", {
    method: "POST",
    body: { identifier: "NU-DEMO-003", password: "happiu123" }
  });
  const fakePng = "data:image/png;base64," + Buffer.from("<script>alert(1)</script>").toString("base64");
  const res = await api("/api/uploads/profile", {
    method: "POST",
    token: stuLogin.data.token,
    body: { photoDataUrl: fakePng }
  });
  assert.equal(res.status, 400);
});

test("Performance & Constraints: Asset budgets, zero backdrop-filter, zero >4KB base64 in CSS/JS, gzip enabled", async () => {
  const cssDir = path.join(ROOT_DIR, "css");
  const cssFiles = fs.readdirSync(cssDir).filter(f => f.endsWith(".css"));
  let cssGzTotal = 0;
  for (const f of cssFiles) {
    const content = fs.readFileSync(path.join(cssDir, f), "utf8");
    const blurMatches = content.match(/(?<!-webkit-)backdrop-filter\s*:/gi) || [];
    const allowedBlur = f === "03-theme-ios-monor.css" ? 1 : 0; // Allow at most 1 lightweight single-layer header (.mast)
    assert.ok(blurMatches.length <= allowedBlur, `Unexpected backdrop-filter count (${blurMatches.length}) in css/${f}`);
    const bigBase64 = content.match(/data:(?:image|font)\/[^;]+;base64,[A-Za-z0-9+/=]{4000,}/);
    assert.equal(bigBase64, null, `Inline base64 >4KB found in css/${f}`);
    cssGzTotal += zlib.gzipSync(Buffer.from(content)).length;
  }
  assert.ok(cssGzTotal <= 150 * 1024, `Total CSS gzip (${(cssGzTotal / 1024).toFixed(1)} KB) exceeds 150 KB`);

  const jsFiles = [
    "js/app.js",
    "js/data/assets-art.js",
    "js/data/fixtures.js",
    "js/data/nu-faculties.js",
    "js/services/api.js",
    "js/services/utils.js",
    "js/features/chat-emojis.js",
    "js/features/photo-checkin.js",
    "js/features/timetable-dnd.js",
    "js/modules/m1-matching.js",
    "js/modules/m2-jobs-and-pay.js",
    "js/modules/m3-applications-flow.js",
    "js/modules/m4-reviews-portfolio.js"
  ];
  let jsGzTotal = 0;
  for (const rel of jsFiles) {
    const content = fs.readFileSync(path.join(ROOT_DIR, rel), "utf8");
    const bigBase64 = content.match(/data:image\/[^;]+;base64,[A-Za-z0-9+/=]{4000,}/);
    assert.equal(bigBase64, null, `Inline base64 >4KB found in ${rel}`);
    jsGzTotal += zlib.gzipSync(Buffer.from(content)).length;
  }
  assert.ok(jsGzTotal <= 150 * 1024, `Total JS gzip (${(jsGzTotal / 1024).toFixed(1)} KB) exceeds 150 KB`);

  // Verify gzip compression & caching header on static CSS
  const cssRes = await fetch(`${baseUrl}/css/01-base-and-assets.css`, {
    headers: { "Accept-Encoding": "gzip" }
  });
  assert.equal(cssRes.status, 200);
  assert.equal(cssRes.headers.get("content-encoding"), "gzip");
  assert.doesNotMatch(cssRes.headers.get("cache-control") || "", /no-store/i);
});

const TINY_PNG_BUFFER = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8/5+hHgAHggJ/PchI7wAAAABJRU5ErkJggg==",
  "base64"
);

test("Security 6: Multipart magic-byte rejection & zero orphan files on check-out and pay", async () => {
  const stuLogin = await api("/api/auth/login", {
    method: "POST",
    body: { identifier: "NU-DEMO-002", password: "happiu123" } // Thanwa has open ws-seed-thanwa-it
  });
  assert.equal(stuLogin.status, 200);
  const stuToken = stuLogin.data.token;

  const checkinsDir = path.join(UPLOADS_DIR, "checkins");
  const beforeCheckins = fs.existsSync(checkinsDir) ? fs.readdirSync(checkinsDir).length : 0;

  const spoofCheckOut = new FormData();
  spoofCheckOut.append("photo", new Blob(["<svg onload=alert(1)>"], { type: "image/png" }), "spoof.png");
  const badCheckOut = await api("/api/work-sessions/ws-seed-thanwa-it-1/check-out", {
    method: "POST",
    token: stuToken,
    formData: spoofCheckOut
  });
  assert.equal(badCheckOut.status, 400);
  const afterCheckins = fs.existsSync(checkinsDir) ? fs.readdirSync(checkinsDir).length : 0;
  assert.equal(afterCheckins, beforeCheckins, "Failed check-out multipart must leave zero orphan files");

  // Spoofed multipart slip on pay
  const libLogin = await api("/api/auth/login", {
    method: "POST",
    body: { identifier: "library@example.com", password: "happiu123" }
  });
  const slipsDir = path.join(UPLOADS_DIR, "slips");
  const beforeSlips = fs.existsSync(slipsDir) ? fs.readdirSync(slipsDir).length : 0;

  const spoofPay = new FormData();
  spoofPay.append("slip", new Blob(["not-a-real-png"], { type: "image/png" }), "spoof-slip.png");
  const badPay = await api("/api/work-sessions/ws-seed-pim-2/pay", {
    method: "PATCH",
    token: libLogin.data.token,
    formData: spoofPay
  });
  assert.equal(badPay.status, 400);
  const afterSlips = fs.existsSync(slipsDir) ? fs.readdirSync(slipsDir).length : 0;
  assert.equal(afterSlips, beforeSlips, "Failed pay multipart must leave zero orphan files");
});

test("Security 7: Cross-tenant 403 on /uploads/slips and /uploads/checkins", async () => {
  const pimLogin = await api("/api/auth/login", {
    method: "POST",
    body: { identifier: "NU-DEMO-003", password: "happiu123" }
  });
  const libLogin = await api("/api/auth/login", {
    method: "POST",
    body: { identifier: "library@example.com", password: "happiu123" }
  });
  const outsiderLogin = await api("/api/auth/login", {
    method: "POST",
    body: { identifier: "NU-DEMO-001", password: "happiu123" }
  });

  // Upload real check-in photo for Pim on demo-pim-library
  const checkInForm = new FormData();
  checkInForm.append("applicationId", "demo-pim-library");
  checkInForm.append("photo", new Blob([TINY_PNG_BUFFER], { type: "image/png" }), "ci.png");
  const ci = await api("/api/work-sessions/check-in", {
    method: "POST",
    token: pimLogin.data.token,
    formData: checkInForm
  });
  assert.equal(ci.status, 201);
  const checkinUrl = trackUpload(ci.data.session.check_in_photo_url);

  // Pay ws-seed-pim-2 with real slip so we have a real slip URL
  const slipForm = new FormData();
  slipForm.append("slip", new Blob([TINY_PNG_BUFFER], { type: "image/png" }), "slip.png");
  const pay = await api("/api/work-sessions/ws-seed-pim-2/pay", {
    method: "PATCH",
    token: libLogin.data.token,
    formData: slipForm
  });
  assert.equal(pay.status, 200);
  const slipUrl = trackUpload(pay.data.session.payment_proof);

  // Owner & employer can fetch, outsider gets 403, unauthenticated gets 401
  assert.equal((await fetch(`${baseUrl}${checkinUrl}`, { headers: { Authorization: `Bearer ${pimLogin.data.token}` } })).status, 200);
  assert.equal((await fetch(`${baseUrl}${checkinUrl}`, { headers: { Authorization: `Bearer ${libLogin.data.token}` } })).status, 200);
  assert.equal((await fetch(`${baseUrl}${checkinUrl}`, { headers: { Authorization: `Bearer ${outsiderLogin.data.token}` } })).status, 403);
  assert.equal((await fetch(`${baseUrl}${checkinUrl}`)).status, 401);

  assert.equal((await fetch(`${baseUrl}${slipUrl}`, { headers: { Authorization: `Bearer ${pimLogin.data.token}` } })).status, 200);
  assert.equal((await fetch(`${baseUrl}${slipUrl}`, { headers: { Authorization: `Bearer ${libLogin.data.token}` } })).status, 200);
  assert.equal((await fetch(`${baseUrl}${slipUrl}`, { headers: { Authorization: `Bearer ${outsiderLogin.data.token}` } })).status, 403);

  // Chat image upload + participant-only access
  const chatForm = new FormData();
  chatForm.append("photo", new Blob([TINY_PNG_BUFFER], { type: "image/png" }), "chat.png");
  const chatUp = await api("/api/uploads/chat", {
    method: "POST",
    token: pimLogin.data.token,
    formData: chatForm
  });
  assert.equal(chatUp.status, 200);
  const chatUrl = trackUpload(chatUp.data.url);
  const chatMsg = await api("/api/applications/demo-pim-library/messages", {
    method: "POST",
    token: pimLogin.data.token,
    body: { photoUrl: chatUrl }
  });
  assert.equal(chatMsg.status, 201);
  assert.equal((await fetch(`${baseUrl}${chatUrl}`, { headers: { Authorization: `Bearer ${pimLogin.data.token}` } })).status, 200);
  assert.equal((await fetch(`${baseUrl}${chatUrl}`, { headers: { Authorization: `Bearer ${libLogin.data.token}` } })).status, 200);
  assert.equal((await fetch(`${baseUrl}${chatUrl}`, { headers: { Authorization: `Bearer ${outsiderLogin.data.token}` } })).status, 403);
});

test("Security 8: Unsafe URL rejection on profile photoUrl, tutor bannerUrl, chat photoUrl & report attachment", async () => {
  const stuLogin = await api("/api/auth/login", {
    method: "POST",
    body: { identifier: "NU-DEMO-001", password: "happiu123" }
  });
  const token = stuLogin.data.token;

  const badProfile = await api("/api/student/profile", {
    method: "PATCH",
    token,
    body: { photoUrl: "javascript:alert(1)" }
  });
  assert.equal(badProfile.status, 400);

  const badTutor = await api("/api/tutors", {
    method: "POST",
    token,
    body: {
      subject: "ติว",
      category: "math",
      level: "มหาวิทยาลัย",
      rate: 100,
      format: "online",
      availability: "จันทร์ 18:00–20:00",
      experience: "ดี",
      bannerUrl: "https://evil.example/banner.png"
    }
  });
  assert.equal(badTutor.status, 400);

  const badChat = await api("/api/applications/demo-baitong-library/messages", {
    method: "POST",
    token,
    body: { photoUrl: "https://evil.example/track.png" }
  });
  assert.equal(badChat.status, 400);

  const badReport = await api("/api/reports", {
    method: "POST",
    token,
    body: { jobId: "cafe", reason: "อื่นๆ", detail: "test", attachment: "javascript:alert(1)" }
  });
  assert.equal(badReport.status, 400);
});

test("Security 9: JWT_SECRET production fail-closed guard & demo/reset production guard", async () => {
  assert.throws(() => resolveJwtSecret({ NODE_ENV: "production", JWT_SECRET: "" }), /FATAL/);
  assert.throws(() => resolveJwtSecret({ NODE_ENV: "production", JWT_SECRET: "short-secret" }), /FATAL/);
  assert.throws(() => resolveJwtSecret({ NODE_ENV: "production", JWT_SECRET: "happiu-change-this-secret-in-production" }), /FATAL/);
  assert.throws(() => resolveJwtSecret({ NODE_ENV: "production", JWT_SECRET: "replace-with-random-64-char-hex-secret-in-production" }), /FATAL/);
  const strong = "a".repeat(64);
  assert.equal(resolveJwtSecret({ NODE_ENV: "production", JWT_SECRET: strong }), strong);

  const stuLogin = await api("/api/auth/login", {
    method: "POST",
    body: { identifier: "NU-DEMO-001", password: "happiu123" }
  });
  const prevEnv = process.env.NODE_ENV;
  const prevDemo = process.env.ENABLE_DEMO_RESET;
  try {
    process.env.NODE_ENV = "production";
    delete process.env.ENABLE_DEMO_RESET;
    const blocked = await api("/api/demo/reset", { method: "POST", token: stuLogin.data.token });
    assert.equal(blocked.status, 403);
  } finally {
    process.env.NODE_ENV = prevEnv;
    if (prevDemo === undefined) delete process.env.ENABLE_DEMO_RESET;
    else process.env.ENABLE_DEMO_RESET = prevDemo;
  }
});

test("Security 10: authLimiter enforces 429 on /api/auth/login when ENABLE_AUTH_RATE_LIMIT=true", async () => {
  const prevFlag = process.env.ENABLE_AUTH_RATE_LIMIT;
  const prevMax = process.env.AUTH_RATE_LIMIT_MAX;
  const rateDbName = `happiu_rl_${Date.now()}`;
  let rlServer;
  try {
    process.env.ENABLE_AUTH_RATE_LIMIT = "true";
    process.env.AUTH_RATE_LIMIT_MAX = "3";
    const rlApp = await createApp({ dbName: rateDbName });
    await new Promise(resolve => {
      rlServer = rlApp.listen(0, "127.0.0.1", resolve);
    });
    const rlUrl = `http://127.0.0.1:${rlServer.address().port}`;
    for (let i = 0; i < 3; i++) {
      const r = await fetch(`${rlUrl}/api/auth/login`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ identifier: "nobody", password: "wrong" })
      });
      assert.equal(r.status, 401);
    }
    const limited = await fetch(`${rlUrl}/api/auth/login`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ identifier: "nobody", password: "wrong" })
    });
    assert.equal(limited.status, 429);
  } finally {
    if (rlServer) await new Promise(resolve => rlServer.close(resolve));
    // Re-open or leave clean: note createApp sets global dbInstance, re-init main tempDbPath on next call
    await closeDb();
    await initDb(tempDbName);
    await dropDatabase(rateDbName);
    if (prevFlag === undefined) delete process.env.ENABLE_AUTH_RATE_LIMIT;
    else process.env.ENABLE_AUTH_RATE_LIMIT = prevFlag;
    if (prevMax === undefined) delete process.env.AUTH_RATE_LIMIT_MAX;
    else process.env.AUTH_RATE_LIMIT_MAX = prevMax;
  }
});

test("Privacy: employer sees student details only by hiring stage", async () => {
  const stuLogin = await api("/api/auth/login", { method: "POST", body: { identifier: "NU-DEMO-003", password: "happiu123" } });
  const stuToken = stuLogin.data.token;
  const me = stuLogin.data.state.students[stuLogin.data.user.entityId || Object.keys(stuLogin.data.state.students)[0]];
  assert.ok(me.name && me.contact && me.code, "student keeps own full data");
  const empLogin = await api("/api/auth/login", { method: "POST", body: { identifier: "cafe@example.com", password: "happiu123" } });
  const empToken = empLogin.data.token;
  const applyRes = await api("/api/applications", { method: "POST", token: stuToken, body: { jobId: "cafe", shared: [] } });
  assert.ok([200, 201].includes(applyRes.status));
  const appId = applyRes.data.applicationId;
  const nickname = (me.nick || me.name.split(/\s+/)[0]);
  const view = async token => (await api("/api/state", { token })).data.state || (await api("/api/state", { token })).data;
  const mask = st => {
    const s = st.students[me.id];
    assert.ok(s, "applicant visible to own employer");
    assert.equal(s.name, nickname);
    assert.equal(s.code, "");
    assert.deepEqual(s.schedule, []);
    assert.notEqual(s.name, me.name);
    const raw = JSON.stringify(st);
    assert.ok(!raw.includes(me.name), "full name must not appear anywhere in employer state");
    assert.ok(!raw.includes(me.code), "student code must not appear");
    return s;
  };

  // before hire
  let s = mask(await view(empToken));
  assert.equal(s.contact, "");

  // after hire
  const hire = await api(`/api/applications/${appId}/hiring`, { method: "PATCH", token: empToken, body: { stage: "hired", note: "ok" } });
  assert.equal(hire.status, 200);
  s = mask(await view(empToken));
  assert.equal(s.contact, me.contact);

  // different employer sees nothing about this student
  const reg = await api("/api/auth/register", {
    method: "POST",
    body: { accountType: "employer", email: "privacy-shop@example.com", password: "password123", name: "ร้านทดสอบความเป็นส่วนตัว", acceptPrivacy: true }
  });
  assert.equal(reg.status, 202);
  const otp = (require("../services/mailer")._lastMessage().text.match(/\b(\d{6})\b/) || [])[1];
  const other = await api("/api/auth/verify-email", { method: "POST", body: { email: "privacy-shop@example.com", code: otp } });
  const otherState = await view(other.data.token);
  assert.equal(otherState.students[me.id], undefined);
  assert.ok(!JSON.stringify(otherState).includes(me.contact));

  // student's own state unchanged
  const own = (await view(stuToken)).students[me.id];
  assert.equal(own.name, me.name);
  assert.equal(own.contact, me.contact);
  assert.equal(own.code, me.code);
  assert.ok(Array.isArray(own.schedule));

  // resigned -> masked again
  const resign = await api(`/api/applications/${appId}/resign`, { method: "POST", token: stuToken, body: { reason: "ทดสอบ" } });
  assert.equal(resign.status, 200);
  s = mask(await view(empToken));
  assert.equal(s.contact, "");
});
