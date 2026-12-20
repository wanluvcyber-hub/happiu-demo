const { test, expect } = require('@playwright/test');
const { PASSWORD, uniqueNuEmail, signUpAndLogin, openStudentRegister, fillAndSubmitStudent } = require('./helpers');

// เทสต์ข้อมูลผิดปกติ: รหัสผ่านผิด/สั้นเกิน, อีเมลรูปแบบผิด, OTP ผิด และอักขระแปลกๆ ในช่องข้อความ
// เกณฑ์หลัก: เซิร์ฟเวอร์ต้องไม่ล่ม (ไม่ตอบ 5xx), หน้าเว็บไม่รันสคริปต์ที่ใส่เข้าไป
const WEIRD = {
  emoji: 'สวัสดี 😀🔥👨‍👩‍👧‍👦',
  rtl: 'שלום עולם مرحبا',
  zeroWidth: 'ab\u200B\u200C\u200Dcd\uFEFF',
  control: 'a\u0000b\u0007c\u001Fd',
  newlines: 'บรรทัด1\r\nบรรทัด2\t\tแท็บ',
  thaiStack: 'ก็็็็็็็็็็็็็็็็็็็็็็็็็',
  script: '<script>window.__xss=1</script>',
  imgOnerror: '"><img src=x onerror="window.__xss=1">',
  sql: "'; DROP TABLE users; --",
  sqlOr: "' OR '1'='1",
  template: '{{7*7}} ${7*7} %s %d',
  path: '../../etc/passwd',
  long: 'ก'.repeat(5000),
};
const weirdEntries = Object.entries(WEIRD);

const noServerError = (res, what) => expect(res.status(), `${what} ต้องไม่ใช่ 5xx`).toBeLessThan(500);

// ตรวจว่าหน้าไม่ถูกแทรกสคริปต์/แท็กจากข้อความที่ใส่
async function expectNoInjection(page) {
  expect(await page.evaluate(() => window.__xss)).toBeUndefined();
  await expect(page.locator('img[src="x"]')).toHaveCount(0);
  await expect(page.locator('body')).not.toContainText(/TypeError|undefined is not/);
}

test.describe('ล็อกอิน: ข้อมูลผิด', () => {
  test('ช่องว่าง/มีแต่ช่องว่าง → 400', async ({ request }) => {
    for (const data of [{}, { identifier: '', password: '' }, { identifier: '   ', password: '   ' }, { identifier: 'a@nu.ac.th' }, { password: PASSWORD }]) {
      expect((await request.post('/api/auth/login', { data })).status()).toBe(400);
    }
  });

  test('อีเมล/รหัสผ่านผิดรูปแบบต่างๆ → 401 (ไม่ใช่ 5xx)', async ({ request }) => {
    const bad = ['not-an-email', 'a@@nu.ac.th', 'a b@nu.ac.th', '@nu.ac.th', 'a@nu.ac.th.', ...Object.values(WEIRD)];
    for (const identifier of bad) {
      const res = await request.post('/api/auth/login', { data: { identifier, password: PASSWORD } });
      expect([400, 401], `identifier=${identifier.slice(0, 20)}`).toContain(res.status());
    }
  });

  test('ชนิดข้อมูลผิด (ตัวเลข/อาเรย์/อ็อบเจ็กต์/null) ไม่ทำให้เซิร์ฟเวอร์ล่ม', async ({ request }) => {
    for (const data of [{ identifier: 123, password: 456 }, { identifier: [], password: {} }, { identifier: null, password: null }, { identifier: { $ne: '' }, password: { $ne: '' } }]) {
      noServerError(await request.post('/api/auth/login', { data }), JSON.stringify(data));
    }
  });

  test('รหัสผ่านยาวมาก (100,000 ตัว) → ไม่ 5xx', async ({ request }) => {
    noServerError(await request.post('/api/auth/login', { data: { identifier: uniqueNuEmail('x'), password: 'a'.repeat(100000) } }), 'long password');
  });

  test('UI: รหัสผ่านผิดหลายครั้งติดกัน ยังขึ้นข้อความเดิมและไม่ล่ม', async ({ page }) => {
    await page.goto('/#login');
    const form = page.locator('form').first();
    for (let i = 0; i < 3; i++) {
      await form.getByLabel('อีเมล').fill(uniqueNuEmail('wrong'));
      await form.getByLabel('รหัสผ่าน', { exact: true }).fill('รหัสผ่านผิด' + i);
      await form.getByRole('button', { name: 'เข้าสู่ระบบ' }).click();
      await expect(page.getByText(/อีเมลหรือรหัสผ่านไม่ถูกต้อง|พยายาม.*ครั้ง|ลองใหม่/).first()).toBeVisible();
    }
  });
});

test.describe('สมัครสมาชิก: อีเมลและรหัสผ่านผิด', () => {
  const base = { accountType: 'student', name: 'ทดสอบ', year: '1', acceptPrivacy: true };

  test('นิสิต: รูปแบบอีเมลผิดทุกแบบ → 400', async ({ request }) => {
    const bad = ['plainaddress', 'a@nu.ac', 'a@@nu.ac.th', 'a@nu.ac.th.evil.com', 'a@xnu.ac.th', 'a b@nu.ac.th', '@nu.ac.th', 'a@nu,ac,th',
      'a@NU.AC.TH.x', 'user@gmail.com', 'a@nu.ac.th<script>', ...[WEIRD.emoji + '@nu.ac.th']];
    for (const email of bad) {
      const res = await request.post('/api/auth/register', { data: { ...base, email, password: PASSWORD } });
      expect([400], `email=${email.slice(0, 30)}`).toContain(res.status());
    }
  });

  test('รหัสผ่าน: 0, 1, 7 ตัว, 73+ ตัว, และชนิดผิด → 400', async ({ request }) => {
    for (const password of ['', 'a', '1234567', 'a'.repeat(73), 'a'.repeat(5000), null, []]) {
      const res = await request.post('/api/auth/register', { data: { ...base, email: uniqueNuEmail('pw'), password } });
      expect(res.status(), `password=${String(password).slice(0, 10)}`).toBe(400);
    }
  });

  test('ฟิลด์ข้อความที่ส่งมาเป็นชนิดอื่น (อ็อบเจ็กต์ อาเรย์ ตัวเลข) ต้องถูกปฏิเสธ 400 ทั้งสมัครและล็อกอิน', async ({ request }) => {
    for (const bad of [{}, [], 12345678, true]) {
      for (const field of ['password', 'email', 'name', 'faculty', 'major']) {
        const res = await request.post('/api/auth/register', {
          data: { ...base, email: uniqueNuEmail('type'), password: PASSWORD, [field]: bad },
        });
        expect(res.status(), `register ${field}=${JSON.stringify(bad)}`).toBe(400);
      }
      const login = await request.post('/api/auth/login', { data: { identifier: bad, password: PASSWORD } });
      expect(login.status(), `login identifier=${JSON.stringify(bad)}`).toBe(400);
      const login2 = await request.post('/api/auth/login', { data: { identifier: uniqueNuEmail('x'), password: bad } });
      expect(login2.status(), `login password=${JSON.stringify(bad)}`).toBe(400);
    }
  });

  test('อีเมลถูกรูปแบบ a@nu.ac.th และรหัสผ่านสตริงยาว 8 ตัว เป็นข้อมูลที่ถูกต้อง สมัครได้ (202)', async ({ request }) => {
    const local = `a${Date.now()}${Math.floor(Math.random() * 1e4)}`;
    const res = await request.post('/api/auth/register', { data: { ...base, email: `${local}@nu.ac.th`, password: '12345678' } });
    expect(res.status()).toBe(202);
  });

  // ---- ข้อบกพร่องที่ยังเหลือจากการยิง API จริง ----

  test('[รอตรวจ] อีเมลยาว 200 ตัวอักษร ต้องไม่เปิดเผยข้อความผิดพลาดภายในของฐานข้อมูล', async ({ request }) => {
    const res = await request.post('/api/auth/register', { data: { ...base, email: 'a'.repeat(200) + '@nu.ac.th', password: PASSWORD } });
    expect(res.status()).toBe(400);
    expect(await res.text()).not.toMatch(/column|Data too long|SQL|sqlite|mysql/i);
  });

  test('อีเมลที่มีช่องว่าง/ขึ้นบรรทัดใหม่ท้ายสุด ถูกตัดออก (trim) และอีเมลถูกแปลงเป็นตัวพิมพ์เล็ก', async ({ request }) => {
    const local = `pw-trim-${Date.now()}`;
    const res = await request.post('/api/auth/register', { data: { ...base, email: `  ${local.toUpperCase()}@NU.AC.TH\n`, password: PASSWORD } });
    expect(res.status()).toBe(202);
    expect((await res.json()).email).toBe(`${local}@nu.ac.th`);
  });

  test('รหัสผ่านขอบเขต: 8 ตัวและ 72 ตัว ใช้ได้', async ({ request }) => {
    for (const password of ['abcd1234', 'a1'.repeat(36)]) {
      const res = await request.post('/api/auth/register', { data: { ...base, email: uniqueNuEmail('edge'), password } });
      expect(res.status()).toBe(202);
    }
  });

  test('UI: รหัสผ่าน 7 ตัว ฟอร์มไม่ถูกส่ง (minlength)', async ({ page }) => {
    const form = await openStudentRegister(page);
    await form.locator('input[name="email"]').fill(uniqueNuEmail('ui'));
    await form.locator('input[name="name"]').fill('ทดสอบ');
    await form.locator('input[name="password"]').fill('1234567');
    await form.locator('input[name="acceptPrivacy"]').check();
    expect(await form.evaluate((f) => f.checkValidity())).toBe(false);
  });

  test('ชื่อ/คณะ/สาขายาวเกินกำหนด หรือเป็นชนิดผิด → 400 หรือถูกตัด ไม่ใช่ 5xx', async ({ request }) => {
    for (const patch of [{ name: 'ก'.repeat(10000) }, { name: '' }, { name: '   ' }, { name: 12345 }, { faculty: 'x'.repeat(10000) }, { major: ['a'] }, { year: '99' }, { year: 'abc' }]) {
      const res = await request.post('/api/auth/register', { data: { ...base, email: uniqueNuEmail('f'), password: PASSWORD, ...patch } });
      noServerError(res, JSON.stringify(patch).slice(0, 40));
    }
  });
});

test.describe('OTP: รหัสผิด', () => {
  async function toOtp(page) {
    const form = await openStudentRegister(page);
    await fillAndSubmitStudent(page, form, { email: uniqueNuEmail('otp-bad') });
    await expect(page.getByRole('heading', { name: 'ยืนยันอีเมล' })).toBeVisible();
    return page.locator('form[data-form="verify-email"]');
  }
  const badCodes = ['000000', '123', '1234567', 'abcdef', '12 345', '１２３４５６', '12345\u0000', WEIRD.sql, WEIRD.script, WEIRD.emoji];

  test('API: รหัสผิดรูปแบบ/ผิดค่าต่างๆ → 400 ไม่ใช่ 5xx และไม่ล็อกอิน', async ({ page, request }) => {
    const verify = await toOtp(page);
    const email = (await page.getByText(/ส่งรหัสยืนยัน 6 หลักไปที่/).innerText()).match(/[^\s]+@nu\.ac\.th/)[0];
    const real = (await page.locator('.demo-otp strong').innerText()).trim();
    for (const code of badCodes.filter((c) => c !== real)) {
      const res = await request.post('/api/auth/verify-email', { data: { email, code } });
      expect([400, 429], `code=${code.slice(0, 12)}`).toContain(res.status());
    }
    await expect(verify).toBeVisible();
  });

  test('API: ชนิดข้อมูลผิด (ตัวเลข/null/อาเรย์) และไม่ส่งอีเมล → 4xx', async ({ request }) => {
    for (const data of [{}, { email: uniqueNuEmail('x') }, { code: '123456' }, { email: uniqueNuEmail('x'), code: 123456 }, { email: null, code: null }, { email: [], code: [] }]) {
      const res = await request.post('/api/auth/verify-email', { data });
      expect(res.status(), JSON.stringify(data)).toBeGreaterThanOrEqual(400);
      expect(res.status()).toBeLessThan(500);
    }
  });

  test('API: อีเมลที่ไม่เคยสมัครส่งรหัสมายืนยัน → 4xx ไม่ใช่ 5xx', async ({ request }) => {
    const res = await request.post('/api/auth/verify-email', { data: { email: uniqueNuEmail('ghost'), code: '123456' } });
    expect(res.status()).toBeGreaterThanOrEqual(400);
    expect(res.status()).toBeLessThan(500);
  });

  test('UI: ใส่รหัสผิดซ้ำหลายครั้ง แล้วใส่รหัสถูกต้อง ยังเข้าสู่ระบบได้', async ({ page }) => {
    const verify = await toOtp(page);
    const real = (await page.locator('.demo-otp strong').innerText()).trim();
    for (const wrong of ['111111', '222222', '333333']) {
      if (wrong === real) continue;
      await verify.locator('input[name="code"]').fill(wrong);
      await verify.getByRole('button', { name: 'ยืนยันและเข้าสู่ระบบ' }).click();
      await expect(verify.locator('[data-form-error]')).not.toHaveText('');
    }
    await verify.locator('input[name="code"]').fill(real);
    await verify.getByRole('button', { name: 'ยืนยันและเข้าสู่ระบบ' }).click();
    await expect(page).toHaveURL(/#home/);
  });

  test('UI: ช่องรหัสไม่รับตัวอักษร (pattern ตัวเลข 6 หลัก) สำหรับค่าแปลกๆ', async ({ page }) => {
    const verify = await toOtp(page);
    const input = verify.locator('input[name="code"]');
    for (const bad of ['abcdef', '12 456', '１２３４５６', '12-456', '12345']) {
      await input.fill(bad);
      expect(await input.evaluate((e) => e.validity.valid), bad).toBe(false);
    }
  });
});

test.describe('อักขระแปลกๆ ในช่องข้อความทุกช่อง', () => {
  test.describe('สมัครสมาชิก (ช่องชื่อ)', () => {
    for (const [label, value] of weirdEntries) {
      test(`ชื่อ = ${label}`, async ({ page, request }) => {
        const email = uniqueNuEmail('wn');
        const res = await request.post('/api/auth/register', {
          data: { accountType: 'student', email, name: value, year: '1', password: PASSWORD, acceptPrivacy: true },
        });
        noServerError(res, `name=${label}`);
        if (res.status() === 202) {
          const { devMail } = await res.json();
          await page.goto('/#login');
          const ver = await page.request.post('/api/auth/verify-email', { data: { email, code: devMail.code } });
          noServerError(ver, 'verify');
          await page.goto('/#profile');
          await page.waitForTimeout(500);
          await expectNoInjection(page);
        }
      });
    }
  });

  test.describe('ลงประกาศรับสอน + ติดต่อ + รีวิว', () => {
    let tutorId;
    let owner;
    test.beforeAll(async ({ browser, baseURL }) => {
      const ctx = await browser.newContext({ baseURL });
      owner = await ctx.newPage();
      await signUpAndLogin(owner, { kind: 'student', name: 'ติวเตอร์ ทดสอบอักขระ' });
      const res = await owner.request.post('/api/tutors', {
        data: { subject: 'วิชาทดสอบอักขระ PW', level: 'มัธยมศึกษา', rate: 100, format: 'online', experience: 'x',
          availability: 'จันทร์ 18:00–20:00', category: 'math' },
      });
      tutorId = (await res.json()).tutorId;
    });

    for (const [label, value] of weirdEntries) {
      test(`ประกาศรับสอน subject/experience = ${label}`, async () => {
        const res = await owner.request.post('/api/tutors', {
          data: { subject: value, level: 'มัธยมศึกษา', rate: 100, format: 'online', experience: value,
            availability: 'จันทร์ 18:00–20:00', category: 'math' },
        });
        noServerError(res, `tutor ${label}`);
      });

      test(`คำขอติดต่อ name/contact/message = ${label}`, async ({ request }) => {
        const res = await request.post(`/api/tutors/${tutorId}/requests`, { data: { name: value, contact: value, message: value } });
        noServerError(res, `request ${label}`);
      });

      test(`รีวิว reviewerName/comment = ${label}`, async ({ request, page }) => {
        const res = await request.post(`/api/tutors/${tutorId}/reviews`, { data: { reviewerName: value, rating: 4, comment: value } });
        noServerError(res, `review ${label}`);
        await page.goto(`/#tutor-detail?tutor=${tutorId}`);
        await page.waitForTimeout(400);
        await expectNoInjection(page);
      });
    }

    test('รายการติวเตอร์และรีวิวทั้งหมดที่ใส่อักขระแปลก ยังเปิดดูได้ ไม่รันสคริปต์', async ({ page }) => {
      await page.goto('/#tutors');
      await expectNoInjection(page);
      await page.goto(`/#tutor-detail?tutor=${tutorId}`);
      await expectNoInjection(page);
    });
  });

  test.describe('ผู้จ้าง: ประกาศงาน', () => {
    for (const [label, value] of weirdEntries) {
      test(`title/location/description = ${label}`, async ({ page }) => {
        await signUpAndLogin(page, { kind: 'employer', name: 'ร้านทดสอบอักขระ' });
        const res = await page.request.post('/api/jobs', {
          data: { id: '', title: value, kind: 'campus', category: value, location: value, payType: 'hourly', rate: 100,
            description: value, shifts: [{ day: 'จันทร์', start: '09:00', end: '12:00', capacity: 2 }] },
        });
        noServerError(res, `job ${label}`);
        await page.goto('/#home');
        await page.waitForTimeout(400);
        await expectNoInjection(page);
      });
    }
  });

  test.describe('นิสิต: แจ้งเรื่องประกาศ', () => {
    for (const [label, value] of weirdEntries) {
      test(`reason/detail = ${label}`, async ({ page }) => {
        await signUpAndLogin(page, { kind: 'student' });
        const res = await page.request.post('/api/reports', { data: { jobId: 'demo-library-data', reason: value, detail: value } });
        noServerError(res, `report ${label}`);
        await page.goto('/#reports');
        await page.waitForTimeout(400);
        await expectNoInjection(page);
      });
    }
  });

  test('UI: พิมพ์อักขระแปลกๆ ลงช่องค้นหาติวเตอร์ ไม่ทำให้หน้าล่ม', async ({ page }) => {
    await page.goto('/#tutors');
    for (const value of Object.values(WEIRD)) {
      await page.locator('input[name="q"]').fill(value);
      await page.getByRole('button', { name: 'ค้นหาติวเตอร์' }).click();
      await expectNoInjection(page);
    }
  });

  test('UI: ฟอร์มสมัคร กรอกอักขระแปลกในช่องชื่อ แล้วไม่รันสคริปต์', async ({ page }) => {
    const form = await openStudentRegister(page);
    for (const value of Object.values(WEIRD)) {
      await form.locator('input[name="name"]').fill(value);
      const kept = await form.locator('input[name="name"]').inputValue();
      expect(kept.length).toBeLessThanOrEqual(80); // maxlength
      await expectNoInjection(page);
    }
  });
});
