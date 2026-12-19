const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { createApp } = require("../index");
const { closeDb, dropDatabase, UPLOADS_DIR } = require("../db");
const { validateAndNormalizeAvailability } = require("../../js/modules/m1-matching");

// Tiny valid 1x1 PNG data URL for photo check-in/out & profile tests
const TINY_PNG_DATA_URL =
  "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8/5+hHgAHggJ/PchI7wAAAABJRU5ErkJggg==";
const TINY_PNG_BUFFER = Buffer.from(TINY_PNG_DATA_URL.split(",")[1], "base64");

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

async function api(route, { method = "GET", token, body, formData } = {}) {
  const headers = {};
  if (token) headers.Authorization = `Bearer ${token}`;
  let payload;
  if (formData) {
    payload = formData;
  } else if (body !== undefined) {
    headers["Content-Type"] = "application/json";
    payload = JSON.stringify(body);
  }
  const res = await fetch(`${baseUrl}${route}`, {
    method,
    headers,
    body: payload
  });
  const data = await res.json().catch(() => ({}));
  return { status: res.status, data };
}

test.before(async () => {
  tempDbName = `happiu_test_${Date.now()}`;
  const app = await createApp({ dbName: tempDbName });
  await new Promise(resolve => {
    server = app.listen(0, "127.0.0.1", () => {
      const addr = server.address();
      baseUrl = `http://127.0.0.1:${addr.port}`;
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
});

function lastOtp() {
  const msg = require("../services/mailer")._lastMessage();
  return msg && (msg.text.match(/\b(\d{6})\b/) || [])[1];
}

test("1. Auth: student registers with @nu.ac.th, must verify email before login", async () => {
  const bad = await api("/api/auth/register", {
    method: "POST",
    body: { accountType: "student", email: "someone@gmail.com", password: "mypassword", name: "ทดสอบ", acceptPrivacy: true }
  });
  assert.equal(bad.status, 400, "students must use an NU email");

  const noNotice = await api("/api/auth/register", {
    method: "POST",
    body: { accountType: "student", email: "somchai.t@nu.ac.th", password: "mypassword", name: "สมชาย ทดสอบ" }
  });
  assert.equal(noNotice.status, 400, "privacy notice acknowledgement is required");

  const reg = await api("/api/auth/register", {
    method: "POST",
    body: {
      accountType: "student", email: "Somchai.T@nu.ac.th", password: "mypassword", name: "สมชาย ทดสอบ",
      faculty: "คณะวิศวกรรมศาสตร์", major: "วิศวกรรมคอมพิวเตอร์", year: 2, acceptPrivacy: true
    }
  });
  assert.equal(reg.status, 202);
  assert.equal(reg.data.verificationRequired, true);
  assert.equal(reg.data.token, undefined, "no session before verification");
  // Demo inbox (no SMTP, non-production): the response carries the mock email and its code.
  assert.equal(reg.data.devMail?.code, lastOtp(), "demo inbox returns the issued code");
  assert.equal(reg.data.devMail?.to, "somchai.t@nu.ac.th");
  const code = lastOtp();
  assert.match(code, /^\d{6}$/);

  const early = await api("/api/auth/login", { method: "POST", body: { identifier: "somchai.t@nu.ac.th", password: "mypassword" } });
  assert.equal(early.status, 403);
  assert.equal(early.data.verificationRequired, true);

  const wrong = await api("/api/auth/verify-email", { method: "POST", body: { email: "somchai.t@nu.ac.th", code: code === "000000" ? "111111" : "000000" } });
  assert.equal(wrong.status, 400);

  const ok = await api("/api/auth/verify-email", { method: "POST", body: { email: "somchai.t@nu.ac.th", code: lastOtp() } });
  assert.equal(ok.status, 200);
  assert.equal(ok.data.user.role, "student");
  assert.ok(ok.data.token);

  const reuse = await api("/api/auth/verify-email", { method: "POST", body: { email: "somchai.t@nu.ac.th", code: lastOtp() } });
  assert.equal(reuse.status, 400, "a code works only once");

  const login = await api("/api/auth/login", {
    method: "POST",
    body: { identifier: "somchai.t@nu.ac.th", password: "mypassword" }
  });
  assert.equal(login.status, 200);
  assert.equal(login.data.user.role, "student");

  // Employer unified login by email (no role parameter!)
  const empLogin = await api("/api/auth/login", {
    method: "POST",
    body: { identifier: "cafe@example.com", password: "happiu123" }
  });
  assert.equal(empLogin.status, 200);
  assert.equal(empLogin.data.user.role, "employer");
  assert.equal(empLogin.data.user.entityId, "cafe");

  // Admin unified login by staff code
  const adminLogin = await api("/api/auth/login", {
    method: "POST",
    body: { identifier: "ADMIN-NU-001", password: "happiu123" }
  });
  assert.equal(adminLogin.status, 200);
  assert.equal(adminLogin.data.user.role, "admin");
});

test("2. Multi-session photo check-in/check-out, employer approval, payment & resignation flow", async () => {
  const stuLogin = await api("/api/auth/login", {
    method: "POST",
    body: { identifier: "somchai.t@nu.ac.th", password: "mypassword" }
  });
  const stuToken = stuLogin.data.token;

  const empLogin = await api("/api/auth/login", {
    method: "POST",
    body: { identifier: "cafe@example.com", password: "happiu123" }
  });
  const empToken = empLogin.data.token;

  // Student applies to cafe job
  const applyRes = await api("/api/applications", {
    method: "POST",
    token: stuToken,
    body: { jobId: "cafe", shared: ["nick"] }
  });
  assert.equal(applyRes.status, 201);
  const appId = applyRes.data.applicationId;

  // Duplicate apply to same job does NOT create duplicate application
  const dupRes = await api("/api/applications", {
    method: "POST",
    token: stuToken,
    body: { jobId: "cafe", shared: ["nick"] }
  });
  assert.equal(dupRes.status, 200);
  assert.equal(dupRes.data.duplicate, true);
  assert.equal(dupRes.data.applicationId, appId);

  // Employer updates hiring stage directly to 'hired' -> MUST sync student status to 'accepted'!
  const hireRes = await api(`/api/applications/${appId}/hiring`, {
    method: "PATCH",
    token: empToken,
    body: { stage: "hired", note: "ยินดีต้อนรับครับ" }
  });
  assert.equal(hireRes.status, 200);
  const updatedApp = hireRes.data.state.applications.find(a => a.id === appId);
  assert.equal(updatedApp.status, "accepted");
  assert.ok(updatedApp.shift, "Shift should be assigned when hired");

  // Round 1 Check-in with photo
  const ci1 = await api("/api/work-sessions/check-in", {
    method: "POST",
    token: stuToken,
    body: { applicationId: appId, photoDataUrl: TINY_PNG_DATA_URL, note: "เข้างานรอบ 1" }
  });
  assert.equal(ci1.status, 201);
  const ws1Id = ci1.data.session.id;
  assert.equal(ci1.data.session.status, "checked_in");
  assert.match(ci1.data.session.check_in_photo_url, /^\/uploads\/checkins\//);
  trackUpload(ci1.data.session.check_in_photo_url);

  // Cannot check in again while Round 1 is still checked_in
  const ciBlocked = await api("/api/work-sessions/check-in", {
    method: "POST",
    token: stuToken,
    body: { applicationId: appId, photoDataUrl: TINY_PNG_DATA_URL }
  });
  assert.equal(ciBlocked.status, 409);

  // Round 1 Check-out with photo
  const co1 = await api(`/api/work-sessions/${ws1Id}/check-out`, {
    method: "POST",
    token: stuToken,
    body: { photoDataUrl: TINY_PNG_DATA_URL }
  });
  assert.equal(co1.status, 200);
  assert.equal(co1.data.session.status, "pending_approval");
  assert.ok(co1.data.session.amount > 0);
  assert.match(co1.data.session.check_out_photo_url, /^\/uploads\/checkins\//);
  trackUpload(co1.data.session.check_out_photo_url);

  // Round 2 Check-in IMMEDIATELY allowed even while Round 1 is still pending_approval!
  const ci2 = await api("/api/work-sessions/check-in", {
    method: "POST",
    token: stuToken,
    body: { applicationId: appId, photoDataUrl: TINY_PNG_DATA_URL, note: "เข้างานรอบ 2" }
  });
  assert.equal(ci2.status, 201);
  const ws2Id = ci2.data.session.id;
  trackUpload(ci2.data.session.check_in_photo_url);

  // Cannot resign while Round 2 is still checked_in
  const resignBlocked = await api(`/api/applications/${appId}/resign`, {
    method: "POST",
    token: stuToken,
    body: { reason: "ติดสอบ" }
  });
  assert.equal(resignBlocked.status, 400);

  // Round 2 Check-out
  const co2 = await api(`/api/work-sessions/${ws2Id}/check-out`, {
    method: "POST",
    token: stuToken,
    body: { photoDataUrl: TINY_PNG_DATA_URL }
  });
  assert.equal(co2.status, 200);
  trackUpload(co2.data.session.check_out_photo_url);

  // Employer approves Round 1
  const appr = await api(`/api/work-sessions/${ws1Id}/approve`, { method: "PATCH", token: empToken });
  assert.equal(appr.status, 200);
  assert.equal(appr.data.session.status, "approved");

  // R2: Reject paying without slip image, with plain-text proof, with non-image dataUrl, or unapproved session
  const payEmpty = await api(`/api/work-sessions/${ws1Id}/pay`, {
    method: "PATCH",
    token: empToken,
    body: {}
  });
  assert.equal(payEmpty.status, 400);

  const payTextProof = await api(`/api/work-sessions/${ws1Id}/pay`, {
    method: "PATCH",
    token: empToken,
    body: { proof: "REF-2026-001" }
  });
  assert.equal(payTextProof.status, 400);

  const payBadDataUrl = await api(`/api/work-sessions/${ws1Id}/pay`, {
    method: "PATCH",
    token: empToken,
    body: { slipDataUrl: "data:text/plain;base64,SGVsbG8=" }
  });
  assert.equal(payBadDataUrl.status, 400);

  const payUnapproved = await api(`/api/work-sessions/${ws2Id}/pay`, {
    method: "PATCH",
    token: empToken,
    body: { slipDataUrl: TINY_PNG_DATA_URL }
  });
  assert.equal(payUnapproved.status, 400);

  // R2: Pay Round 1 with real payment slip image (slipDataUrl)
  const pay = await api(`/api/work-sessions/${ws1Id}/pay`, {
    method: "PATCH",
    token: empToken,
    body: { slipDataUrl: TINY_PNG_DATA_URL }
  });
  assert.equal(pay.status, 200);
  assert.equal(pay.data.session.status, "paid");
  const slipUrl = trackUpload(pay.data.session.payment_proof);
  assert.match(slipUrl, /^\/uploads\/slips\/.+\.png$/);

  // Verify slip image is protected from unauthenticated access (401) and fetchable when authenticated (200)
  const unauthSlip = await fetch(`${baseUrl}${slipUrl}`);
  assert.equal(unauthSlip.status, 401);
  const slipHttp = await fetch(`${baseUrl}${slipUrl}`, {
    headers: { Authorization: `Bearer ${stuToken}` }
  });
  assert.equal(slipHttp.status, 200);
  assert.match(slipHttp.headers.get("content-type") || "", /^image\//);

  const stuSessions = await api("/api/work-sessions", { token: stuToken });
  assert.equal(stuSessions.status, 200);
  const stuWs1 = stuSessions.data.sessions.find(s => s.id === ws1Id);
  assert.equal(stuWs1.status, "paid");
  assert.equal(stuWs1.payment_proof, slipUrl);

  const empSessions = await api("/api/work-sessions", { token: empToken });
  assert.equal(empSessions.status, 200);
  const empWs1 = empSessions.data.sessions.find(s => s.id === ws1Id);
  assert.equal(empWs1.status, "paid");
  assert.equal(empWs1.payment_proof, slipUrl);

  const stuState = await api("/api/state", { token: stuToken });
  assert.equal(stuState.status, 200);
  const stuStateWs1 = stuState.data.state.workSessions.find(s => s.id === ws1Id);
  assert.equal(stuStateWs1.paymentProof, slipUrl);
  const stuStateApp = stuState.data.state.applications.find(a => a.id === appId);
  assert.equal(stuStateApp.proof, slipUrl);

  const empState = await api("/api/state", { token: empToken });
  assert.equal(empState.status, 200);
  const empStateWs1 = empState.data.state.workSessions.find(s => s.id === ws1Id);
  assert.equal(empStateWs1.paymentProof, slipUrl);

  // Student resigns from the job -> stops new check-ins, preserves past sessions & earnings!
  const resign = await api(`/api/applications/${appId}/resign`, {
    method: "POST",
    token: stuToken,
    body: { reason: "เตรียมสอบปลายภาค" }
  });
  assert.equal(resign.status, 200);
  const resignedApp = resign.data.state.applications.find(a => a.id === appId);
  assert.equal(resignedApp.status, "resigned");
  assert.equal(resignedApp.workSessions.length, 2);

  // Round 3 check-in must be rejected after resigning
  const ci3 = await api("/api/work-sessions/check-in", {
    method: "POST",
    token: stuToken,
    body: { applicationId: appId, photoDataUrl: TINY_PNG_DATA_URL }
  });
  assert.equal(ci3.status, 400);
});

test("3. Tutor CRUD (including DELETE), reviews, profile photo upload & AI schedule parser", async () => {
  const stuLogin = await api("/api/auth/login", {
    method: "POST",
    body: { identifier: "NU-DEMO-001", password: "happiu123" }
  });
  const token = stuLogin.data.token;

  // Create tutor post with custom banner text
  const created = await api("/api/tutors", {
    method: "POST",
    token,
    body: {
      subject: "ติวแคลคูลัส 1 เข้มข้น",
      category: "math",
      level: "มหาวิทยาลัย",
      rate: 200,
      format: "online",
      availability: "เสาร์ 10:00-12:00",
      experience: "ได้เกรด A แคลคูลัส",
      bannerText: "สอนสด 1-on-1 พร้อมชีทสรุป"
    }
  });
  assert.equal(created.status, 201);
  const tutorId = created.data.tutorId;

  // Add review to tutor
  const rev = await api(`/api/tutors/${tutorId}/reviews`, {
    method: "POST",
    token,
    body: { reviewerName: "น้องบิว", rating: 5, comment: "อธิบายเข้าใจง่ายมาก" }
  });
  assert.equal(rev.status, 201);
  const foundTutor = rev.data.state.tutors.find(t => t.id === tutorId);
  assert.equal(foundTutor.reviews.length, 1);

  // Delete tutor post (น้องข้าว ข้อ 3)
  const del = await api(`/api/tutors/${tutorId}`, { method: "DELETE", token });
  assert.equal(del.status, 200);
  assert.equal(del.data.state.tutors.some(t => t.id === tutorId), false);

  // Real profile photo upload (น้องข้าว ข้อ 5)
  const up = await api("/api/uploads/profile", {
    method: "POST",
    token,
    body: { photoDataUrl: TINY_PNG_DATA_URL }
  });
  assert.equal(up.status, 200);
  assert.match(up.data.url, /^\/uploads\/profiles\//);
  trackUpload(up.data.url);

  // AI Schedule Parser (verifies Thai words containing น like 'การเขียน' stay intact!)
  const ai = await api("/api/schedule/ai-parse", {
    method: "POST",
    token,
    body: {
      mode: "merge",
      text: "จันทร์ 09:00-11:00 แคลคูลัส 1 MTH101 ห้อง SC2101\nอังคาร 13:00-15:00 น. การเขียนโปรแกรมเว็บ CS210 ห้อง SC LAB 2"
    }
  });
  assert.equal(ai.status, 200);
  assert.equal(ai.data.addedCount, 2);
  assert.equal(ai.data.entries[0].day, "จันทร์");
  assert.equal(ai.data.entries[0].start, "09:00");
  assert.equal(ai.data.entries[1].day, "อังคาร");
  assert.equal(ai.data.entries[1].course, "การเขียนโปรแกรมเว็บ");
});

test("4. MySQL Schema Reference Tables (NU Faculties/Majors), Profile Faculty/Major Update & SQL Views", async () => {
  const facRes = await api("/api/faculties");
  assert.equal(facRes.status, 200);
  assert.equal(facRes.data.faculties.length, 18);
  const sci = facRes.data.faculties.find(f => f.faculty === "คณะวิทยาศาสตร์");
  assert.ok(sci);
  assert.ok(sci.majors.includes("วิทยาการคอมพิวเตอร์"));

  const stuLogin = await api("/api/auth/login", {
    method: "POST",
    body: { identifier: "NU-DEMO-001", password: "happiu123" }
  });
  const upd = await api("/api/student/profile", {
    method: "PATCH",
    token: stuLogin.data.token,
    body: {
      faculty: "คณะโลจิสติกส์และดิจิทัลซัพพลายเชน",
      major: "ดิจิทัลซัพพลายเชน"
    }
  });
  assert.equal(upd.status, 200);
  assert.equal(upd.data.state.students.baitong.faculty, "คณะโลจิสติกส์และดิจิทัลซัพพลายเชน");
  assert.equal(upd.data.state.students.baitong.major, "ดิจิทัลซัพพลายเชน");

  const { getDb } = require("../db");
  const db = getDb();
  const loginAccounts = await db.prepare("SELECT * FROM v_login_accounts").all();
  assert.ok(loginAccounts.length >= 15);
  const workSummary = await db.prepare("SELECT * FROM v_student_work_summary").all();
  assert.ok(workSummary.length >= 1);
  const jobOverview = await db.prepare("SELECT * FROM v_job_overview").all();
  assert.ok(jobOverview.length >= 10);
});

test("5. R2 Payment Slip Multipart FormData Upload, Non-Image Rejection & Placeholder Slip", async () => {
  const libLogin = await api("/api/auth/login", {
    method: "POST",
    body: { identifier: "library@example.com", password: "happiu123" }
  });
  assert.equal(libLogin.status, 200);
  const libToken = libLogin.data.token;

  // Reject non-image multipart upload
  const badForm = new FormData();
  badForm.append("slip", new Blob(["not an image"], { type: "text/plain" }), "fake.txt");
  const badRes = await api("/api/work-sessions/ws-seed-pim-2/pay", {
    method: "PATCH",
    token: libToken,
    formData: badForm
  });
  assert.equal(badRes.status, 400);

  // Verify multipart upload on unapproved session returns 400 and leaves zero orphan slip files
  const slipsDir = path.join(UPLOADS_DIR, "slips");
  const beforeSlips = fs.existsSync(slipsDir) ? fs.readdirSync(slipsDir).length : 0;
  const unapprovedForm = new FormData();
  unapprovedForm.append("slip", new Blob([TINY_PNG_BUFFER], { type: "image/png" }), "slip.png");
  const unapprovedMultipartRes = await api("/api/work-sessions/ws-seed-pim-3/pay", {
    method: "PATCH",
    token: libToken,
    formData: unapprovedForm
  });
  assert.equal(unapprovedMultipartRes.status, 400);
  const afterSlips = fs.existsSync(slipsDir) ? fs.readdirSync(slipsDir).length : 0;
  assert.equal(afterSlips, beforeSlips, "Failed multipart upload must not leave orphan slip files");

  // Accept valid PNG multipart upload on seeded approved session ws-seed-pim-2
  const okForm = new FormData();
  okForm.append("slip", new Blob([TINY_PNG_BUFFER], { type: "image/png" }), "slip.png");
  const okRes = await api("/api/work-sessions/ws-seed-pim-2/pay", {
    method: "PATCH",
    token: libToken,
    formData: okForm
  });
  assert.equal(okRes.status, 200);
  assert.equal(okRes.data.session.status, "paid");
  const slipUrl = trackUpload(okRes.data.session.payment_proof);
  assert.match(slipUrl, /^\/uploads\/slips\/.+\.png$/);

  const unauthImg = await fetch(`${baseUrl}${slipUrl}`);
  assert.equal(unauthImg.status, 401);
  const imgFetch = await fetch(`${baseUrl}${slipUrl}`, {
    headers: { Authorization: `Bearer ${libToken}` }
  });
  assert.equal(imgFetch.status, 200);
  assert.match(imgFetch.headers.get("content-type") || "", /^image\/png/);

  // Seeded student (pim) also sees the uploaded slip URL
  const pimLogin = await api("/api/auth/login", {
    method: "POST",
    body: { identifier: "NU-DEMO-003", password: "happiu123" }
  });
  assert.equal(pimLogin.status, 200);
  const pimSessions = await api("/api/work-sessions", { token: pimLogin.data.token });
  const pimPaidWs = pimSessions.data.sessions.find(s => s.id === "ws-seed-pim-2");
  assert.equal(pimPaidWs.status, "paid");
  assert.equal(pimPaidWs.payment_proof, slipUrl);

  // Seeded placeholder slip SVG is valid and accessible for both roles
  const placeholderRes = await fetch(`${baseUrl}/api/uploads/placeholder/slip`);
  assert.equal(placeholderRes.status, 200);
  assert.match(placeholderRes.headers.get("content-type") || "", /^image\/svg\+xml/);
});

test("6. R1 Structured Day/Time Availability Validation & Persistence (Profile, Tutor & Seeded Data)", async () => {
  // Unit checks on shared validator (js/modules/m1-matching.js)
  {
    const validator = validateAndNormalizeAvailability;
    assert.equal(validator("ว่างทุกวัน").ok, false);
    assert.equal(validator("จันทร์หลัง 16:30").ok, false);
    assert.equal(validator("จันทร์ 20:00–17:00").ok, false);
    assert.equal(validator("จันทร์ 25:00–26:00").ok, false);
    assert.equal(validator("จันทร์ 22:00–24:15").ok, false);
    assert.equal(validator("", { allowEmpty: false }).ok, false);
    assert.equal(validator("", { allowEmpty: true }).ok, true);
    const end24 = validator("เสาร์ 18:00–24:00");
    assert.equal(end24.ok, true);
    assert.equal(end24.value, "เสาร์ 18:00–24:00");
    const dedup = validator("วันจันทร์ 16:30-20:00 น., จันทร์ 16:30–20:00, เสาร์ 09:00-12:00");
    assert.equal(dedup.ok, true);
    assert.equal(dedup.value, "จันทร์ 16:30–20:00, เสาร์ 09:00–12:00");
    const arrNorm = validator([{ day: "อังคาร", start: "13:00", end: "15:30" }]);
    assert.equal(arrNorm.ok, true);
    assert.equal(arrNorm.value, "อังคาร 13:00–15:30");
  }

  const stuLogin = await api("/api/auth/login", {
    method: "POST",
    body: { identifier: "NU-DEMO-001", password: "happiu123" }
  });
  const token = stuLogin.data.token;

  // Reject free text & invalid time ranges on student profile
  for (const badAvail of ["ว่างทุกวันหลังเลิกเรียน", "จันทร์หลัง 16:30", "จันทร์ 20:00–17:00", "จันทร์ 25:00–26:00"]) {
    const res = await api("/api/student/profile", {
      method: "PATCH",
      token,
      body: { availability: badAvail }
    });
    assert.equal(res.status, 400, `Expected 400 for profile availability: ${badAvail}`);
  }

  // Persist normalized structured availability on student profile
  const okProfile = await api("/api/student/profile", {
    method: "PATCH",
    token,
    body: { availability: "จันทร์ 16:30-20:00 น., เสาร์ 09:00-12:00 น." }
  });
  assert.equal(okProfile.status, 200);
  assert.equal(okProfile.data.state.students.baitong.availability, "จันทร์ 16:30–20:00, เสาร์ 09:00–12:00");

  // Reject empty, free-text & invalid range on POST /api/tutors
  for (const badTutorAvail of ["", "สะดวกคุยก่อน", "วันพุธหลัง 16:00", "เสาร์ 14:00–14:00", "เสาร์ 18:00–14:00"]) {
    const res = await api("/api/tutors", {
      method: "POST",
      token,
      body: {
        subject: "ติวทดสอบ",
        category: "math",
        level: "มหาวิทยาลัย",
        rate: 150,
        format: "online",
        availability: badTutorAvail,
        experience: "ทดสอบ"
      }
    });
    assert.equal(res.status, 400, `Expected 400 for tutor availability: ${badTutorAvail}`);
  }

  // Persist multi-slot availability (> 120 chars) without truncation on POST /api/tutors
  const multiSlot = "จันทร์ 17:00–19:00, อังคาร 17:00–19:00, พุธ 17:00–19:00, พฤหัสบดี 17:00–19:00, ศุกร์ 17:00–19:00, เสาร์ 09:00–12:00, อาทิตย์ 09:00–12:00";
  assert.ok(multiSlot.length > 120);
  const okTutor = await api("/api/tutors", {
    method: "POST",
    token,
    body: {
      subject: "ติวหลายช่วงเวลา",
      category: "math",
      level: "มหาวิทยาลัย",
      rate: 220,
      format: "both",
      availability: multiSlot,
      experience: "สอนได้ทุกวันตามตารางที่เลือก"
    }
  });
  assert.equal(okTutor.status, 201);
  const createdTutor = okTutor.data.state.tutors.find(t => t.id === okTutor.data.tutorId);
  assert.equal(createdTutor.availability, multiSlot);
  await api(`/api/tutors/${okTutor.data.tutorId}`, { method: "DELETE", token });

  // Verify every seeded student and tutor in GET /api/state has canonical structured availability
  const stateRes = await api("/api/state", { token });
  assert.equal(stateRes.status, 200);
  for (const [id, st] of Object.entries(stateRes.data.state.students)) {
    const check = validateAndNormalizeAvailability(st.availability, { allowEmpty: true });
    assert.equal(check.ok, true, `Seeded student ${id} has invalid availability: ${st.availability}`);
  }
  for (const t of stateRes.data.state.tutors) {
    const check = validateAndNormalizeAvailability(t.availability, { allowEmpty: false });
    assert.equal(check.ok, true, `Seeded tutor ${t.id} has invalid availability: ${t.availability}`);
  }
});

test("7. Tutor requests visibility scoped strictly to post owner", async () => {
  // Baitong (NU-DEMO-001) owns tutor-demo-canva (which has seeded request treq-1)
  const ownerLogin = await api("/api/auth/login", {
    method: "POST",
    body: { identifier: "NU-DEMO-001", password: "happiu123" }
  });
  assert.equal(ownerLogin.status, 200);
  const canvaAsOwner = ownerLogin.data.state.tutors.find(t => t.id === "tutor-demo-canva");
  assert.ok(canvaAsOwner.requests.length >= 1, "Tutor owner must receive their own tutor_requests");

  // Send a new request as guest/student
  const reqPost = await api("/api/tutors/tutor-demo-canva/requests", {
    method: "POST",
    body: { name: "น้องทิว", contact: "LINE: @tiw", message: "สนใจเรียนวันเสาร์ครับ" }
  });
  assert.equal(reqPost.status, 201);
  // Guest poster still does not see other requests on the tutor
  assert.deepEqual(reqPost.data.state.tutors.find(t => t.id === "tutor-demo-canva").requests, []);

  // Re-fetch as owner -> sees new request
  const ownerState = await api("/api/state", { token: ownerLogin.data.token });
  const ownerCanva = ownerState.data.state.tutors.find(t => t.id === "tutor-demo-canva");
  assert.ok(ownerCanva.requests.some(r => r.contact === "LINE: @tiw"));

  // Non-owner student (Pim) must see [] requests on tutor-demo-canva
  const pimLogin = await api("/api/auth/login", {
    method: "POST",
    body: { identifier: "NU-DEMO-003", password: "happiu123" }
  });
  const pimCanva = pimLogin.data.state.tutors.find(t => t.id === "tutor-demo-canva");
  assert.deepEqual(pimCanva.requests, []);
});

test("8. Admin workflows (employers, jobs, reports) & live job edit protection", async () => {
  const adminLogin = await api("/api/auth/login", {
    method: "POST",
    body: { identifier: "ADMIN-NU-001", password: "happiu123" }
  });
  const adminToken = adminLogin.data.token;

  const newReg = await api("/api/auth/register", {
    method: "POST",
    body: { accountType: "employer", email: "freshshop@example.com", password: "password123", name: "ร้านใหม่ใกล้มอ", acceptPrivacy: true }
  });
  assert.equal(newReg.status, 202);
  const newEmp = await api("/api/auth/verify-email", { method: "POST", body: { email: "freshshop@example.com", code: lastOtp() } });
  assert.equal(newEmp.status, 200);
  const empToken = newEmp.data.token;
  const empId = newEmp.data.user.entityId;

  // Admin verifies employer
  const verifyEmp = await api(`/api/admin/employers/${empId}`, {
    method: "PATCH",
    token: adminToken,
    body: { action: "verify" }
  });
  assert.equal(verifyEmp.status, 200);
  assert.equal(verifyEmp.data.state.employers[empId].status, "verified");

  // Employer creates draft job and submits for review
  const createJob = await api("/api/jobs", {
    method: "POST",
    token: empToken,
    body: {
      title: "พนักงานร้านน้ำปั่น",
      category: "อาหารและเครื่องดื่ม",
      location: "ประตู 4 มน.",
      payType: "hourly",
      rate: 60,
      deadline: "2026-12-31",
      description: "ช่วยชงเครื่องดื่มช่วงเย็น",
      shifts: [{ id: "SH-1", day: "จันทร์", start: "17:00", end: "20:00" }]
    }
  });
  assert.equal(createJob.status, 201);
  const jobId = createJob.data.jobId;

  const submitJob = await api(`/api/jobs/${jobId}/submit`, { method: "PATCH", token: empToken });
  assert.equal(submitJob.status, 200);
  assert.equal(submitJob.data.state.jobs.find(j => j.id === jobId).status, "review");

  // Cannot edit job while in review
  const editWhileReview = await api("/api/jobs", {
    method: "POST",
    token: empToken,
    body: {
      id: jobId,
      title: "แก้ระหว่างรอตรวจ",
      category: "อาหารและเครื่องดื่ม",
      location: "ประตู 4 มน.",
      payType: "hourly",
      rate: 65,
      deadline: "2026-12-31",
      description: "อัปเดต",
      shifts: [{ id: "SH-1", day: "จันทร์", start: "17:00", end: "20:00" }]
    }
  });
  assert.equal(editWhileReview.status, 400);

  // Admin requests edits -> employer can edit while preserving 'edits' status -> admin publishes
  const reqEdits = await api(`/api/admin/jobs/${jobId}`, {
    method: "PATCH",
    token: adminToken,
    body: { action: "edits", reason: "ระบุเวลาให้ชัดเจน" }
  });
  assert.equal(reqEdits.status, 200);

  const editWhenEdits = await api("/api/jobs", {
    method: "POST",
    token: empToken,
    body: {
      id: jobId,
      title: "พนักงานร้านน้ำปั่น (อัปเดต)",
      category: "อาหารและเครื่องดื่ม",
      location: "ประตู 4 มน.",
      payType: "hourly",
      rate: 65,
      deadline: "2026-12-31",
      description: "ระบุเวลาชัดเจนแล้ว",
      shifts: [{ id: "SH-1", day: "จันทร์", start: "17:00", end: "20:00" }]
    }
  });
  assert.equal(editWhenEdits.status, 200);
  assert.equal(editWhenEdits.data.state.jobs.find(j => j.id === jobId).status, "edits");

  const pubJob = await api(`/api/admin/jobs/${jobId}`, {
    method: "PATCH",
    token: adminToken,
    body: { action: "publish" }
  });
  assert.equal(pubJob.status, 200);
  assert.equal(pubJob.data.state.jobs.find(j => j.id === jobId).status, "live");

  // Reject editing a live job
  const editWhileLive = await api("/api/jobs", {
    method: "POST",
    token: empToken,
    body: {
      id: jobId,
      title: "แอบแก้งาน live",
      category: "อาหารและเครื่องดื่ม",
      location: "ประตู 4 มน.",
      payType: "hourly",
      rate: 70,
      deadline: "2026-12-31",
      description: "ไม่ควรผ่าน",
      shifts: [{ id: "SH-1", day: "จันทร์", start: "17:00", end: "20:00" }]
    }
  });
  assert.equal(editWhileLive.status, 400);

  // Admin report workflow: start -> request-reply -> pause
  const startRep = await api("/api/admin/reports/rep-seed-new", {
    method: "PATCH",
    token: adminToken,
    body: { action: "start" }
  });
  assert.equal(startRep.status, 200);
  assert.equal(startRep.data.state.reports.find(r => r.id === "rep-seed-new").status, "reviewing");

  const closeRep = await api("/api/admin/reports/rep-seed-new", {
    method: "PATCH",
    token: adminToken,
    body: { action: "close", reason: "ตรวจสอบเรียบร้อย" }
  });
  assert.equal(closeRep.status, 200);
  assert.equal(closeRep.data.state.reports.find(r => r.id === "rep-seed-new").status, "closed");
});

test("9. Application offer/accept/decline/withdraw, chat messages & mutual reviews", async () => {
  const stuLogin = await api("/api/auth/login", {
    method: "POST",
    body: { identifier: "NU-DEMO-003", password: "happiu123" }
  });
  const stuToken = stuLogin.data.token;

  const empLogin = await api("/api/auth/login", {
    method: "POST",
    body: { identifier: "cafe@example.com", password: "happiu123" }
  });
  const empToken = empLogin.data.token;

  // Apply and withdraw
  const app1 = await api("/api/applications", {
    method: "POST",
    token: stuToken,
    body: { jobId: "cafe" }
  });
  assert.equal(app1.status, 201);
  const withdrawRes = await api(`/api/applications/${app1.data.applicationId}/withdraw`, {
    method: "PATCH",
    token: stuToken
  });
  assert.equal(withdrawRes.status, 200);
  assert.equal(withdrawRes.data.state.applications.find(a => a.id === app1.data.applicationId).status, "withdrawn");

  // Re-apply after withdrawal, receive offer, decline offer
  const app2 = await api("/api/applications", {
    method: "POST",
    token: stuToken,
    body: { jobId: "cafe" }
  });
  assert.equal(app2.status, 201);
  const app2Id = app2.data.applicationId;
  const offer1 = await api(`/api/applications/${app2Id}/offer`, {
    method: "PATCH",
    token: empToken,
    body: { shiftId: "CF-01" }
  });
  assert.equal(offer1.status, 200);
  const declineOffer = await api(`/api/applications/${app2Id}/decline-offer`, {
    method: "PATCH",
    token: stuToken
  });
  assert.equal(declineOffer.status, 200);
  assert.equal(declineOffer.data.state.applications.find(a => a.id === app2Id).status, "offer_declined");

  // Re-apply, receive offer, accept offer, chat & review
  const app3 = await api("/api/applications", {
    method: "POST",
    token: stuToken,
    body: { jobId: "cafe" }
  });
  assert.equal(app3.status, 201);
  const app3Id = app3.data.applicationId;
  await api(`/api/applications/${app3Id}/offer`, {
    method: "PATCH",
    token: empToken,
    body: { shiftId: "CF-01" }
  });
  const acceptRes = await api(`/api/applications/${app3Id}/accept`, {
    method: "PATCH",
    token: stuToken
  });
  assert.equal(acceptRes.status, 200);
  assert.equal(acceptRes.data.state.applications.find(a => a.id === app3Id).status, "accepted");

  const msgRes = await api(`/api/applications/${app3Id}/messages`, {
    method: "POST",
    token: stuToken,
    body: { text: "สวัสดีครับ พร้อมเริ่มงานวันเสาร์นี้" }
  });
  assert.equal(msgRes.status, 201);
  assert.ok(msgRes.data.state.applications.find(a => a.id === app3Id).messages.some(m => m.text.includes("พร้อมเริ่มงาน")));

  const revStu = await api(`/api/applications/${app3Id}/review`, {
    method: "POST",
    token: stuToken,
    body: { rating: 5, comment: "ร้านน่ารักมาก" }
  });
  assert.equal(revStu.status, 200);
  assert.equal(revStu.data.state.applications.find(a => a.id === app3Id).studentReview.rating, 5);
});

test("Auth: OTP locks after 5 wrong attempts; resend-code never reveals accounts", async () => {
  await api("/api/auth/register", {
    method: "POST",
    body: { accountType: "employer", email: "lock@example.com", password: "password123", name: "ร้านล็อก", acceptPrivacy: true }
  });
  const real = lastOtp();
  const wrongCode = real === "123456" ? "654321" : "123456";
  for (let i = 0; i < 5; i++) {
    await api("/api/auth/verify-email", { method: "POST", body: { email: "lock@example.com", code: wrongCode } });
  }
  const locked = await api("/api/auth/verify-email", { method: "POST", body: { email: "lock@example.com", code: real } });
  assert.equal(locked.status, 400, "correct code is rejected once locked");

  const a = await api("/api/auth/resend-code", { method: "POST", body: { email: "lock@example.com" } });
  const b = await api("/api/auth/resend-code", { method: "POST", body: { email: "nobody@example.com" } });
  assert.equal(a.status, 200);
  // devMail exists only in demo mode (no SMTP, not production); strip it, the rest must be identical.
  const { devMail: _a, ...restA } = a.data; const { devMail: _b, ...restB } = b.data;
  assert.deepEqual(restA, restB, "same answer for existing and unknown emails");
});

test("Auth: non-string fields and over-long emails are rejected with 400 and never leak SQL errors", async () => {
  const base = { accountType: "employer", email: "typecheck@example.com", password: "mypassword", name: "ทดสอบ", acceptPrivacy: true };
  for (const bad of [{ password: {} }, { password: ["12345678"] }, { password: 12345678 }, { email: {} }, { name: {} }]) {
    const r = await api("/api/auth/register", { method: "POST", body: { ...base, ...bad } });
    assert.equal(r.status, 400, "register must reject " + JSON.stringify(bad));
  }
  const login = await api("/api/auth/login", { method: "POST", body: { identifier: "typecheck@example.com", password: {} } });
  assert.equal(login.status, 400);
  for (const accountType of ["student", "employer"]) {
    const long = await api("/api/auth/register", { method: "POST", body: { ...base, accountType, email: "a".repeat(190) + "@" + (accountType === "student" ? "nu.ac.th" : "example.com") } });
    assert.equal(long.status, 400, accountType + ": 200-char email is a 400");
    assert.doesNotMatch(JSON.stringify(long.data), /column|Data too long|SQL|mysql/i);
  }
});

test("Schedule: choosing a demo timetable picture lays its classes into the schedule", async () => {
  const { DEMO_TIMETABLES } = require("../services/demo-timetables");
  await api("/api/auth/register", { method: "POST", body: { accountType: "student", email: "demo.tt@nu.ac.th", password: "password123", name: "ตารางเดโม", acceptPrivacy: true } });
  const v = await api("/api/auth/verify-email", { method: "POST", body: { email: "demo.tt@nu.ac.th", code: lastOtp() } });
  assert.equal(v.status, 200);
  const stuId = v.data.user.entityId;
  const token = v.data.token;
  const schedule = async () => (await api("/api/state", { token })).data.state.students[stuId]?.schedule || [];
  const pick = (body) => api("/api/schedule/ai-parse", { method: "POST", token, body });

  const first = DEMO_TIMETABLES[0];
  const r1 = await pick({ demoId: first.id, mode: "replace" });
  assert.equal(r1.status, 200);
  assert.equal(r1.data.engine, "demo-image");
  assert.equal(r1.data.addedCount, first.classes.length);
  assert.deepEqual((await schedule()).map(c => c.code).sort(), first.classes.map(c => c.code).sort());

  const again = await pick({ demoId: first.id, mode: "merge" });
  assert.equal(again.data.addedCount, 0, "same picture twice must not duplicate");
  assert.equal((await schedule()).length, first.classes.length);

  const second = DEMO_TIMETABLES[1];
  await pick({ demoId: second.id, mode: "replace" });
  assert.deepEqual((await schedule()).map(c => c.code).sort(), second.classes.map(c => c.code).sort(), "replace swaps the whole schedule");

  for (const bad of ["nope", {}, ["eng-y2"], 5]) {
    assert.equal((await pick({ demoId: bad })).status, 400, "bad demoId " + JSON.stringify(bad));
  }
});

test("Auth: delete account erases the user and their data (PDPA erasure)", async () => {
  await api("/api/auth/register", {
    method: "POST",
    body: { accountType: "student", email: "bye.bye@nu.ac.th", password: "password123", name: "ลาก่อน", acceptPrivacy: true }
  });
  const v = await api("/api/auth/verify-email", { method: "POST", body: { email: "bye.bye@nu.ac.th", code: lastOtp() } });
  assert.equal(v.status, 200);

  const wrongPw = await api("/api/auth/account", { method: "DELETE", token: v.data.token, body: { password: "nope" } });
  assert.equal(wrongPw.status, 400);

  const del = await api("/api/auth/account", { method: "DELETE", token: v.data.token, body: { password: "password123" } });
  assert.equal(del.status, 200);

  const login = await api("/api/auth/login", { method: "POST", body: { identifier: "bye.bye@nu.ac.th", password: "password123" } });
  assert.equal(login.status, 401);
  const { getDb } = require("../db");
  assert.equal((await getDb().prepare("SELECT COUNT(*) AS n FROM students WHERE code = 'BYE.BYE'").get()).n, 0);
});

test("Retention: photos and slips of paid sessions are cleared after 90 days", async () => {
  const { getDb } = require("../db");
  const { purgePaidWorkPhotos } = require("../services/retention");
  const db = getDb();
  const s = await db.prepare("SELECT id FROM work_sessions LIMIT 1").get();
  if (!s) return; // seed has no sessions: nothing to purge
  await db.prepare("UPDATE work_sessions SET status = 'paid', check_in_photo_url = '/uploads/checkins/old.jpg', updated_at = '2000-01-01T00:00:00Z' WHERE id = ?").run(s.id);
  assert.ok(await purgePaidWorkPhotos(db) >= 1);
  assert.equal((await db.prepare("SELECT check_in_photo_url FROM work_sessions WHERE id = ?").get(s.id)).check_in_photo_url, "");
});

test("ML recommendations: student gets AI scores for open jobs; other roles blocked", async () => {
  const guest = await api("/api/recommendations");
  assert.equal(guest.status, 401);

  const emp = await api("/api/auth/login", { method: "POST", body: { identifier: "cafe@example.com", password: "happiu123" } });
  assert.equal((await api("/api/recommendations", { token: emp.data.token })).status, 403);

  const stu = await api("/api/auth/login", { method: "POST", body: { identifier: "NU-DEMO-001", password: "happiu123" } });
  assert.equal(stu.status, 200);
  const rec = await api("/api/recommendations", { token: stu.data.token });
  assert.equal(rec.status, 200);
  assert.equal(rec.data.model, require("../services/ml-ranker").MODEL_VERSION);
  const openJobs = stu.data.state.jobs.filter(j => j.status === "live" && stu.data.state.employers[j.employer]?.status === "verified");
  assert.ok(openJobs.length > 0);
  for (const job of openJobs) {
    assert.ok(Number.isFinite(rec.data.scores[job.id]), `score for ${job.id}`);
    const pct = rec.data.percents[job.id];
    assert.ok(Number.isInteger(pct) && pct >= 0 && pct <= 100, `percent 0–100 for ${job.id}`);
  }
  // % ต้องเรียงตามคะแนนดิบ (calibration เป็นฟังก์ชันไม่ลด)
  const byRaw = openJobs.map(j => j.id).sort((a, b) => rec.data.scores[a] - rec.data.scores[b]);
  for (let i = 1; i < byRaw.length; i++) assert.ok(rec.data.percents[byRaw[i]] >= rec.data.percents[byRaw[i - 1]]);
  const nonLive = stu.data.state.jobs.filter(j => j.status !== "live");
  for (const job of nonLive) assert.equal(rec.data.scores[job.id], undefined, `no score for non-live ${job.id}`);
});
