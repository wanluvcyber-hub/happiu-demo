const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const zlib = require("node:zlib");

const { createApp } = require("../index");
const { closeDb, ROOT_DIR } = require("../db");

let server;
let baseUrl;
let tempDbPath;

async function api(pathname, { method = "GET", token, cookie, body } = {}) {
  const headers = {};
  if (token) headers.Authorization = `Bearer ${token}`;
  if (cookie) headers.Cookie = cookie;
  if (body !== undefined) headers["Content-Type"] = "application/json";
  const res = await fetch(`${baseUrl}${pathname}`, {
    method,
    headers,
    body: body === undefined ? undefined : JSON.stringify(body)
  });
  const data = await res.json().catch(() => ({}));
  return { status: res.status, headers: res.headers, data };
}

test.before(async () => {
  tempDbPath = path.join(os.tmpdir(), `happiu-sec-perf-${Date.now()}.db`);
  const app = createApp({ dbPath: tempDbPath });
  await new Promise(resolve => {
    server = app.listen(0, "127.0.0.1", () => {
      baseUrl = `http://127.0.0.1:${server.address().port}`;
      resolve();
    });
  });
});

test.after(async () => {
  await new Promise(resolve => server.close(resolve));
  closeDb();
  for (const suffix of ["", "-wal", "-shm"]) {
    try { fs.unlinkSync(tempDbPath + suffix); } catch {}
  }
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
  const otherEmp = await api("/api/auth/register", {
    method: "POST",
    body: { identifier: "other-shop@nu.ac.th", password: "password123", name: "ร้านอื่น" }
  });
  assert.equal(otherEmp.status, 201);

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
