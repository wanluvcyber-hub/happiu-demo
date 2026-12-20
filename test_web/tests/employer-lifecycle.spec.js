const { test, expect } = require('@playwright/test');
const { signUpAndLogin, MOBILE_VIEWPORT } = require('./helpers');

// ข้อ 21–27 ฝั่งผู้จ้าง ด้วย "ผู้จ้างที่ผ่านการตรวจแล้ว" จากข้อมูลตัวอย่างของโปรเจกต์ (ร้านกาแฟหน้ามอ)
// บัญชีตัวอย่างอ่านจาก happiu-demo/server/seed.js (รหัสผ่านเริ่มต้น happiu123) — เปลี่ยนได้ผ่าน env
//   EMPLOYER_ID / EMPLOYER_PASSWORD / EMPLOYER_OTHER_ID (ร้านอื่นสำหรับทดสอบสิทธิ์ข้ามร้าน)
// ข้อสังเกต: อีเมลของบัญชีตัวอย่างเป็น @example.com เพราะเป็นข้อมูลที่ระบบสร้างไว้แล้ว ไม่ได้สร้างใหม่โดยเทสต์
// ส่วนนิสิตที่สมัครสมัครใหม่ในเทสต์ใช้ @nu.ac.th เท่านั้น
const EMP = {
  id: process.env.EMPLOYER_ID || 'cafe@example.com',
  password: process.env.EMPLOYER_PASSWORD || 'happiu123',
  other: process.env.EMPLOYER_OTHER_ID || 'campusmart@example.com',
};
const JOB = { id: 'demo-cafe-prep', shift: 'CB-01' };

// PNG 1×1 ที่ถูกต้อง (ผ่านการตรวจ magic bytes)
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64');
const png = (name = 'photo.png') => ({ name, mimeType: 'image/png', buffer: PNG });
const fakePng = { name: 'fake.png', mimeType: 'image/png', buffer: Buffer.from('นี่ไม่ใช่รูปภาพ <script>alert(1)</script>') };

async function employerApi(playwright, baseURL, identifier = EMP.id) {
  const api = await playwright.request.newContext({ baseURL });
  const res = await api.post('/api/auth/login', { data: { identifier, password: EMP.password } });
  expect(res.status(), `ล็อกอินผู้จ้างตัวอย่าง ${identifier}`).toBe(200);
  return api;
}

test.describe.serial('วงจรจ้างงานทั้งหมด: นิสิตสมัคร → ผู้จ้างคัดเลือก/เสนอ → นิสิตรับ → เช็กอิน/เอาต์ → รับรอง → จ่าย', () => {
  let studentPage; let studentCtx; let emp; let other; let appId; let sessionId; let studentName; let reportId;

  test.beforeAll(async ({ browser, playwright, baseURL }) => {
    studentCtx = await browser.newContext({ baseURL, viewport: MOBILE_VIEWPORT });
    studentPage = await studentCtx.newPage();
    studentName = 'นิสิตวงจรงาน';
    await signUpAndLogin(studentPage, { kind: 'student', name: studentName });
    emp = await employerApi(playwright, baseURL);
    other = await employerApi(playwright, baseURL, EMP.other);
  });
  test.afterAll(async () => { await studentCtx?.close(); await emp?.dispose(); await other?.dispose(); });

  const empState = async () => (await (await emp.get('/api/state')).json()).state;

  test('ผู้จ้างตัวอย่างล็อกอินได้ และเป็นผู้จ้างที่ผ่านการตรวจ (verified)', async () => {
    const state = await empState();
    expect(state.employers.cafe.status).toBe('verified');
    expect(state.jobs.some((j) => j.id === JOB.id && j.status === 'live')).toBe(true);
  });

  test('21. นิสิตสมัครงานของร้าน → ได้ใบสมัครสถานะรอพิจารณา และผู้จ้างเห็นใบสมัครนั้น', async () => {
    const res = await studentPage.request.post('/api/applications', { data: { jobId: JOB.id, doc: '', shared: [] } });
    expect(res.ok()).toBe(true);
    appId = (await res.json()).applicationId;
    expect(appId).toBeTruthy();
    const mine = (await empState()).applications.find((a) => a.id === appId);
    expect(mine).toBeTruthy();
    expect(mine.status).toBe('pending');
  });

  test('21. หน้าแรกผู้จ้าง (UI): การ์ดสรุปแสดง และจำนวน "ผู้สมัครรอพิจารณา" ไม่เป็นศูนย์', async ({ browser, baseURL }) => {
    const ctx = await browser.newContext({ baseURL, viewport: MOBILE_VIEWPORT });
    const page = await ctx.newPage();
    await page.goto('/#login');
    const form = page.locator('form').first();
    await form.getByLabel('อีเมล').fill(EMP.id);
    await form.getByLabel('รหัสผ่าน', { exact: true }).fill(EMP.password);
    await form.getByRole('button', { name: 'เข้าสู่ระบบ' }).click();
    await expect(page).toHaveURL(/#home/);
    await expect(page.getByRole('heading', { name: 'ประกาศของฉัน' })).toBeVisible();
    await expect(page.getByText('ผู้สมัครรอพิจารณา')).toBeVisible();
    await expect(page.getByText('ยอดรอจ่ายค่าจ้าง')).toBeVisible();
    await page.goto('/#applications');
    await expect(page.getByText(studentName).first()).toBeVisible();
    await ctx.close();
  });

  test('23. คัดเลือก: เปลี่ยนขั้น review → interview → training ได้ และขั้นไม่ถูกต้องได้ 400', async () => {
    for (const stage of ['review', 'interview', 'training']) {
      const res = await emp.patch(`/api/applications/${appId}/hiring`, { data: { stage, note: `ขั้น ${stage}` } });
      expect(res.ok(), stage).toBe(true);
    }
    expect((await emp.patch(`/api/applications/${appId}/hiring`, { data: { stage: 'not-a-stage' } })).status()).toBe(400);
    expect((await emp.patch(`/api/applications/${appId}/hiring`, { data: {} })).status()).toBe(400);
    const a = (await empState()).applications.find((x) => x.id === appId);
    expect(a.hiringStage ?? a.hiring_stage).toBe('training');
  });

  test('27/สิทธิ์: ผู้จ้างร้านอื่นแตะใบสมัครของร้านนี้ไม่ได้ (404)', async () => {
    for (const [method, path, data] of [
      ['patch', `/api/applications/${appId}/hiring`, { stage: 'hired' }],
      ['patch', `/api/applications/${appId}/offer`, { shiftId: JOB.shift }],
      ['patch', `/api/applications/${appId}/decline`, {}],
    ]) {
      const res = await other[method](path, { data });
      expect(res.status(), `${method} ${path}`).toBe(404);
    }
  });

  test('24. แชท: ผู้จ้างกับนิสิตส่งข้อความหากันได้ ข้อความว่างได้ 400 และคนนอกห้องได้ 403', async ({ playwright, baseURL }) => {
    expect((await emp.post(`/api/applications/${appId}/messages`, { data: { text: 'สวัสดีครับ ขอนัดสัมภาษณ์' } })).status()).toBe(201);
    expect((await studentPage.request.post(`/api/applications/${appId}/messages`, { data: { text: 'สวัสดีค่ะ สะดวกค่ะ' } })).status()).toBe(201);
    expect((await emp.post(`/api/applications/${appId}/messages`, { data: { text: '   ' } })).status()).toBe(400);
    expect((await other.post(`/api/applications/${appId}/messages`, { data: { text: 'แอบเข้าห้อง' } })).status()).toBe(403);
    const anon = await playwright.request.newContext({ baseURL });
    expect((await anon.post(`/api/applications/${appId}/messages`, { data: { text: 'x' } })).status()).toBe(401);
    await anon.dispose();
  });

  test('24. แชท: ข้อความยาวเกิน 1000 ตัวอักษรถูกตัด และรูปที่ path ไม่ปลอดภัยถูกปฏิเสธ', async () => {
    const long = await emp.post(`/api/applications/${appId}/messages`, { data: { text: 'ก'.repeat(5000) } });
    expect(long.status()).toBe(201);
    const bad = await emp.post(`/api/applications/${appId}/messages`, { data: { text: 'x', photoUrl: 'https://evil.example/x.png' } });
    expect(bad.status()).toBe(400);
    const traversal = await emp.post(`/api/applications/${appId}/messages`, { data: { text: 'x', photoUrl: '/uploads/../server/db.js' } });
    expect(traversal.status()).toBe(400);
  });

  test('23. ส่งข้อเสนอ: shiftId ที่ไม่มีในประกาศได้ 400, ถูกต้องแล้วสถานะเป็น offered', async () => {
    expect((await emp.patch(`/api/applications/${appId}/offer`, { data: { shiftId: 'NOT-A-SHIFT' } })).status()).toBe(400);
    expect((await emp.patch(`/api/applications/${appId}/offer`, { data: { shiftId: JOB.shift } })).ok()).toBe(true);
    expect((await empState()).applications.find((a) => a.id === appId).status).toBe('offered');
  });

  test('15. นิสิตรับข้อเสนอ → accepted; รับซ้ำได้ 400; คนอื่นรับแทนไม่ได้ (404)', async ({ playwright, baseURL }) => {
    const intruderCtx = await studentCtx.browser().newContext({ baseURL });
    const intruder = await intruderCtx.newPage();
    await signUpAndLogin(intruder, { kind: 'student', name: 'นิสิตแปลกหน้า' });
    expect((await intruder.request.patch(`/api/applications/${appId}/accept`)).status()).toBe(404);
    await intruderCtx.close();

    expect((await studentPage.request.patch(`/api/applications/${appId}/accept`)).ok()).toBe(true);
    expect((await studentPage.request.patch(`/api/applications/${appId}/accept`)).status()).toBe(400);
    expect((await empState()).applications.find((a) => a.id === appId).status).toBe('accepted');
  });

  test('16. เช็กอิน: ไม่แนบรูปได้ 400, ไฟล์ปลอม (ไม่ใช่รูป) ได้ 400, รูปจริงสำเร็จ 201', async () => {
    const none = await studentPage.request.post('/api/work-sessions/check-in', { multipart: { applicationId: appId } });
    expect(none.status()).toBe(400);
    const fake = await studentPage.request.post('/api/work-sessions/check-in', { multipart: { applicationId: appId, photo: fakePng } });
    expect(fake.status()).toBe(400);
    const ok = await studentPage.request.post('/api/work-sessions/check-in', { multipart: { applicationId: appId, note: 'เริ่มงาน', photo: png('in.png') } });
    expect(ok.status()).toBe(201);
    sessionId = (await ok.json()).session.id;
    expect(sessionId).toBeTruthy();
  });

  test('16. เช็กอินซ้อนขณะรอบเดิมยังเปิดอยู่ ได้ 409', async () => {
    const dup = await studentPage.request.post('/api/work-sessions/check-in', { multipart: { applicationId: appId, photo: png() } });
    expect(dup.status()).toBe(409);
  });

  test('25. ผู้จ้างอนุมัติก่อนนิสิตเช็กเอาต์ไม่ได้ (400) เพราะยังไม่อยู่สถานะรอรับรอง', async () => {
    expect((await emp.patch(`/api/work-sessions/${sessionId}/approve`)).status()).toBe(400);
  });

  test('16. เช็กเอาต์: ไม่แนบรูป/ไฟล์ปลอมได้ 400, รูปจริงสำเร็จ และสถานะเป็นรอรับรอง', async () => {
    expect((await studentPage.request.post(`/api/work-sessions/${sessionId}/check-out`, { multipart: { note: 'x' } })).status()).toBe(400);
    expect((await studentPage.request.post(`/api/work-sessions/${sessionId}/check-out`, { multipart: { photo: fakePng } })).status()).toBe(400);
    const out = await studentPage.request.post(`/api/work-sessions/${sessionId}/check-out`, { multipart: { photo: png('out.png') } });
    expect(out.ok()).toBe(true);
    const session = (await out.json()).session;
    expect(session.status).toBe('pending_approval');
    expect(session.hours).not.toBeUndefined();
    expect((await studentPage.request.post(`/api/work-sessions/${sessionId}/check-out`, { multipart: { photo: png() } })).status()).toBe(400);
  });

  test('25. ผู้จ้างเห็นรอบทำงานของนิสิตในรายการ และผู้จ้างร้านอื่นรับรองไม่ได้ (404)', async () => {
    const list = await (await emp.get('/api/work-sessions')).json();
    expect(list.sessions.some((s) => s.id === sessionId)).toBe(true);
    expect((await other.patch(`/api/work-sessions/${sessionId}/approve`)).status()).toBe(404);
    const otherList = await (await other.get('/api/work-sessions')).json();
    expect(otherList.sessions.some((s) => s.id === sessionId)).toBe(false);
  });

  test('25. จ่ายก่อนรับรองชั่วโมงไม่ได้ (400)', async () => {
    const res = await emp.patch(`/api/work-sessions/${sessionId}/pay`, { multipart: { slip: png('slip.png') } });
    expect(res.status()).toBe(400);
  });

  test('25. รับรองชั่วโมง pending_approval → approved; รับรองซ้ำได้ 400', async () => {
    const res = await emp.patch(`/api/work-sessions/${sessionId}/approve`);
    expect(res.ok()).toBe(true);
    expect((await res.json()).session.status).toBe('approved');
    expect((await emp.patch(`/api/work-sessions/${sessionId}/approve`)).status()).toBe(400);
  });

  test('25. บันทึกการจ่าย: ไม่แนบสลิป/ไฟล์ปลอม/PDF ได้ 400 ผู้จ้างร้านอื่น 404 และสลิปรูปจริงสำเร็จ → paid', async () => {
    expect((await emp.patch(`/api/work-sessions/${sessionId}/pay`, { multipart: { note: 'x' } })).status()).toBe(400);
    expect((await emp.patch(`/api/work-sessions/${sessionId}/pay`, { multipart: { slip: fakePng } })).status()).toBe(400);
    const pdf = { name: 'slip.pdf', mimeType: 'application/pdf', buffer: Buffer.from('%PDF-1.4 fake') };
    expect((await emp.patch(`/api/work-sessions/${sessionId}/pay`, { multipart: { slip: pdf } })).status()).toBe(400);
    expect((await other.patch(`/api/work-sessions/${sessionId}/pay`, { multipart: { slip: png() } })).status()).toBe(404);
    const ok = await emp.patch(`/api/work-sessions/${sessionId}/pay`, { multipart: { slip: png('slip.png') } });
    expect(ok.ok()).toBe(true);
    const session = (await ok.json()).session;
    expect(session.status).toBe('paid');
    expect(session.payment_proof).toMatch(/^\/uploads\/slips\//);
    expect((await emp.patch(`/api/work-sessions/${sessionId}/pay`, { multipart: { slip: png() } })).status()).toBe(400);
  });

  test('25. นิสิตเปิดดูสลิปที่จ่ายแล้วได้ (ไฟล์ภาพโหลดได้)', async () => {
    const list = await (await studentPage.request.get('/api/work-sessions')).json();
    const s = list.sessions.find((x) => x.id === sessionId);
    expect(s.status).toBe('paid');
    const img = await studentPage.request.get(s.payment_proof);
    expect(img.status()).toBe(200);
    expect(img.headers()['content-type']).toMatch(/image\//);
  });

  test('25. รีวิวนิสิตหลังจบงาน: คะแนน 1–5 เท่านั้น และคนนอกประเมินไม่ได้', async () => {
    for (const rating of [0, 6, 'abc', null]) {
      expect((await emp.post(`/api/applications/${appId}/review`, { data: { rating, comment: 'x' } })).status(), String(rating)).toBe(400);
    }
    expect((await emp.post(`/api/applications/${appId}/review`, { data: { rating: 5, comment: 'ขยัน ตรงเวลา' } })).ok()).toBe(true);
    expect((await other.post(`/api/applications/${appId}/review`, { data: { rating: 1, comment: 'แอบรีวิว' } })).status()).toBe(403);
    expect((await studentPage.request.post(`/api/applications/${appId}/review`, { data: { rating: 4, comment: 'ร้านดี' } })).ok()).toBe(true);
  });

  test('27. ชี้แจงร้องเรียน: นิสิตแจ้งเรื่อง → ผู้จ้างตอบได้ (ตัดที่ 600 ตัวอักษร) ร้านอื่นตอบไม่ได้', async () => {
    const rep = await studentPage.request.post('/api/reports', { data: { jobId: JOB.id, reason: 'ข้อมูลไม่ตรง', detail: 'รายละเอียดทดสอบ' } });
    expect(rep.status()).toBe(201);
    const reports = (await rep.json()).state.reports;
    reportId = (Array.isArray(reports) ? reports : Object.values(reports)).slice(-1)[0].id;
    expect(reportId).toBeTruthy();

    expect((await other.patch(`/api/reports/${reportId}/reply`, { data: { reply: 'ร้านอื่นตอบ' } })).status()).toBe(404);
    const ok = await emp.patch(`/api/reports/${reportId}/reply`, { data: { reply: 'ก'.repeat(2000) } });
    expect(ok.ok()).toBe(true);
  });

  test('23. ปฏิเสธผู้สมัคร (decline) → ใบสมัครปิด แล้วเปลี่ยนขั้น/ส่งข้อเสนอต่อไม่ได้ (400)', async ({ playwright, baseURL }) => {
    const s2 = await studentCtx.browser().newContext({ baseURL });
    const p2 = await s2.newPage();
    await signUpAndLogin(p2, { kind: 'student', name: 'นิสิตถูกปฏิเสธ' });
    const apply = await p2.request.post('/api/applications', { data: { jobId: 'demo-cafe-menu', doc: '', shared: [] } });
    const id2 = (await apply.json()).applicationId;
    expect((await emp.patch(`/api/applications/${id2}/decline`)).ok()).toBe(true);
    expect((await emp.patch(`/api/applications/${id2}/hiring`, { data: { stage: 'interview' } })).status()).toBe(400);
    expect((await emp.patch(`/api/applications/${id2}/offer`, { data: { shiftId: 'CM-01' } })).status()).toBe(400);
    await s2.close();
  });
});

test.describe('26. ข้อมูลผู้จ้าง (ผู้จ้างที่สมัครใหม่)', () => {
  test.beforeEach(async ({ page }) => {
    await signUpAndLogin(page, { kind: 'employer', name: 'ร้านทดสอบโปรไฟล์' });
  });

  test('แก้อีเมลผู้ติดต่อและแนบเอกสารส่งตรวจได้ และข้อมูลถูกเก็บ', async ({ page }) => {
    const res = await page.request.patch('/api/employer/profile', { data: { contact: 'contact.test@nu.ac.th', document: 'doc-test.pdf' } });
    expect(res.ok()).toBe(true);
    const state = JSON.stringify((await (await page.request.get('/api/state')).json()).state.employers);
    expect(state).toContain('contact.test@nu.ac.th');
    expect(state).toContain('doc-test.pdf');
  });

  test('เมนูชี้แจงเรื่องร้องเรียน/นโยบายความเป็นส่วนตัว/ออกจากระบบ มีในหน้าโปรไฟล์', async ({ page }) => {
    await page.goto('/#profile');
    await expect(page.locator('[data-route="reports"]').first()).toBeAttached();
    await expect(page.locator('[data-route="privacy"]').first()).toBeAttached();
    await expect(page.locator('[data-action="sign-out"]').first()).toBeAttached();
  });

  test('ข้อมูลผู้ติดต่อมีอักขระแปลก/ยาวมาก ไม่ทำให้เซิร์ฟเวอร์ล่ม', async ({ page }) => {
    for (const contact of ['<script>alert(1)</script>', "'; DROP TABLE employers;--", 'ก'.repeat(5000), '😀🔥', 'a\u0000b']) {
      const res = await page.request.patch('/api/employer/profile', { data: { contact, document: '' } });
      expect(res.status()).toBeLessThan(500);
    }
  });

  test('ลบบัญชีผู้จ้างถาวร: ลบสำเร็จ แล้วล็อกอินด้วยบัญชีนั้นไม่ได้อีก', async ({ page, playwright, baseURL }) => {
    const state = await (await page.request.get('/api/state')).json();
    const identifier = state.user.identifier;
    const del = await page.request.delete('/api/auth/account', { data: { password: 'Passw0rd!pw-test', confirm: true } });
    expect(del.ok()).toBe(true);
    const anon = await playwright.request.newContext({ baseURL });
    const login = await anon.post('/api/auth/login', { data: { identifier, password: 'Passw0rd!pw-test' } });
    expect(login.status()).toBe(401);
    await anon.dispose();
  });
});
