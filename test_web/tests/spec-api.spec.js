const { test, expect } = require('@playwright/test');
const { PASSWORD, uniqueNuEmail } = require('./helpers');

// เทสต์ระดับ API ตามเอกสาร (server/routes/*.js) — ไม่ต้องเปิดเบราว์เซอร์
test.describe('API: auth', () => {
  const base = { name: 'ทดสอบ', year: '1', acceptPrivacy: true };

  test('register: นิสิตใช้อีเมลนอก @nu.ac.th → 400', async ({ request }) => {
    const res = await request.post('/api/auth/register', {
      data: { ...base, accountType: 'student', email: 'x@gmail.com', password: PASSWORD },
    });
    expect(res.status()).toBe(400);
  });

  test('register: รหัสผ่านสั้นกว่า 8 หรือยาวกว่า 72 → 400', async ({ request }) => {
    for (const password of ['1234567', 'a'.repeat(73)]) {
      const res = await request.post('/api/auth/register', {
        data: { ...base, accountType: 'student', email: uniqueNuEmail('api-pw'), password },
      });
      expect(res.status()).toBe(400);
    }
  });

  test('register: ไม่ยอมรับ PDPA (acceptPrivacy ≠ true) → 400', async ({ request }) => {
    const res = await request.post('/api/auth/register', {
      data: { ...base, acceptPrivacy: false, accountType: 'student', email: uniqueNuEmail('api-priv'), password: PASSWORD },
    });
    expect(res.status()).toBe(400);
  });

  test('login: ไม่ส่ง identifier/password → 400', async ({ request }) => {
    const res = await request.post('/api/auth/login', { data: {} });
    expect(res.status()).toBe(400);
  });

  test('login: ไม่มีบัญชี → 401', async ({ request }) => {
    const res = await request.post('/api/auth/login', { data: { identifier: uniqueNuEmail('ghost'), password: PASSWORD } });
    expect(res.status()).toBe(401);
  });

  test('login สำเร็จ ตั้ง cookie happiu_session แบบ HttpOnly', async ({ playwright, baseURL }) => {
    const api = await playwright.request.newContext({ baseURL });
    const email = uniqueNuEmail('api-cookie');
    const reg = await api.post('/api/auth/register', {
      data: { ...base, accountType: 'student', email, password: PASSWORD },
    });
    expect(reg.status()).toBe(202);
    const code = (await reg.json()).devMail.code;
    const ver = await api.post('/api/auth/verify-email', { data: { email, identifier: email, code } });
    expect(ver.ok()).toBe(true);
    const cookies = (await api.storageState()).cookies;
    const session = cookies.find((c) => c.name === 'happiu_session');
    expect(session).toBeTruthy();
    expect(session.httpOnly).toBe(true);
    await api.dispose();
  });
});

test.describe('API: สิทธิ์การเข้าถึง', () => {
  test('ยังไม่ล็อกอิน: สมัครงาน/เสนองาน/เช็กอิน/อนุมัติ/จ่าย/โปรไฟล์/แจ้งเรื่อง/ลบบัญชี ต้องได้ 401', async ({ request }) => {
    const calls = [
      request.post('/api/applications', { data: { jobId: 'demo-library-data' } }),
      request.patch('/api/applications/x/accept'),
      request.patch('/api/applications/x/offer'),
      request.post('/api/work-sessions/check-in'),
      request.patch('/api/work-sessions/x/approve'),
      request.patch('/api/work-sessions/x/pay'),
      request.patch('/api/employer/profile', { data: { contact: 'x' } }),
      request.post('/api/reports', { data: { jobId: 'x', detail: 'x' } }),
      request.delete('/api/auth/account'),
    ];
    for (const res of await Promise.all(calls)) {
      expect(res.status()).toBe(401);
      expect((await res.json()).error).toBe('กรุณาเข้าสู่ระบบก่อนดำเนินการ');
    }
  });

  test('ส่งคำขอไปยังประกาศติวเตอร์ที่ไม่มีอยู่ ได้ 404 (ไม่ต้องล็อกอิน เพราะเป็น optionalAuth)', async ({ request }) => {
    const res = await request.post('/api/tutors/not-exist/requests', { data: { name: 'ก', contact: 'x', message: 'y' } });
    expect(res.status()).toBe(404);
  });

  test('หน้าเว็บ/ไฟล์สถิตหลัก โหลดได้ (200)', async ({ request }) => {
    for (const p of ['/', '/css/00-tokens.css?v=orange1']) {
      expect((await request.get(p)).status()).toBe(200);
    }
  });
});
