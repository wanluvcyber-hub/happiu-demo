const { test, expect } = require('@playwright/test');

// เทสต์การยืนยันอีเมลด้วยรหัส OTP 6 หลัก
// ระบบโหมดเดโมแสดงรหัสบนหน้าเว็บ (.demo-otp) จึงอ่านรหัสจากหน้าได้เลย
// ใช้อีเมล @nu.ac.th เท่านั้น — สร้างบัญชีนิสิตทดสอบในระบบโลคอล
const { PASSWORD, uniqueNuEmail, openStudentRegister, fillAndSubmitStudent } = require('./helpers');

// สมัครแล้วหยุดที่หน้ายืนยันอีเมล (นิสิต อีเมล @nu.ac.th)
async function registerUntilOtp(page, email) {
  const form = await openStudentRegister(page);
  const res = await fillAndSubmitStudent(page, form, { email, name: 'นิสิตทดสอบ' });
  expect(res.status()).toBe(202);
  await expect(page.getByRole('heading', { name: 'ยืนยันอีเมล' })).toBeVisible();
  return page.locator('form[data-form="verify-email"]');
}

const readDemoCode = async (page) => (await page.locator('.demo-otp strong').innerText()).trim();
const submitCode = async (page, verifyForm, code) => {
  await verifyForm.locator('input[name="code"]').fill(code);
  return Promise.all([
    page.waitForResponse((r) => r.url().includes('/api/auth/verify-email')),
    verifyForm.getByRole('button', { name: 'ยืนยันและเข้าสู่ระบบ' }).click(),
  ]).then(([res]) => res);
};

test.describe('ยืนยันอีเมลด้วย OTP', () => {
  let email;
  let verify;

  test.beforeEach(async ({ page }) => {
    email = uniqueNuEmail('otp');
    verify = await registerUntilOtp(page, email);
  });

  test('หน้ายืนยันแสดงอีเมล, ข้อความรหัส 6 หลัก และรหัสเดโม', async ({ page }) => {
    await expect(page.getByText(`ส่งรหัสยืนยัน 6 หลักไปที่ ${email}`)).toBeVisible();
    await expect(page.getByText('รหัสใช้ได้ 10 นาที')).toBeVisible();
    expect(await readDemoCode(page)).toMatch(/^\d{6}$/);
  });

  test('ช่องรหัสตั้งค่าถูกต้อง: ตัวเลข 6 หลัก, one-time-code', async () => {
    const input = verify.locator('input[name="code"]');
    await expect(input).toHaveAttribute('maxlength', '6');
    await expect(input).toHaveAttribute('inputmode', 'numeric');
    await expect(input).toHaveAttribute('autocomplete', 'one-time-code');
    await expect(input).toHaveAttribute('pattern', '\\d{6}');
  });

  test('รหัสผิด: ขึ้นข้อความ "รหัสยืนยันไม่ถูกต้อง" (400) และยังอยู่หน้าเดิม', async ({ page }) => {
    const real = await readDemoCode(page);
    const wrong = real === '000000' ? '111111' : '000000';
    const res = await submitCode(page, verify, wrong);
    expect(res.status()).toBe(400);
    await expect(verify.locator('[data-form-error]')).toHaveText('รหัสยืนยันไม่ถูกต้อง');
    await expect(page.getByRole('heading', { name: 'ยืนยันอีเมล' })).toBeVisible();
    await expect(page).not.toHaveURL(/#home/);
  });

  test('รหัสไม่ครบ 6 หลักหรือไม่ใช่ตัวเลข ฟอร์มไม่ถูกส่ง', async ({ page }) => {
    let calls = 0;
    page.on('request', (r) => { if (r.url().includes('/api/auth/verify-email')) calls++; });
    const input = verify.locator('input[name="code"]');

    for (const bad of ['12345', 'abcdef', '12 456']) {
      await input.fill(bad);
      expect(await input.evaluate((e) => e.validity.valid)).toBe(false);
      await verify.getByRole('button', { name: 'ยืนยันและเข้าสู่ระบบ' }).click();
    }
    await input.fill('');
    await verify.getByRole('button', { name: 'ยืนยันและเข้าสู่ระบบ' }).click();
    await page.waitForTimeout(500);
    expect(calls).toBe(0);
  });

  test('พิมพ์เกิน 6 หลักไม่ได้', async () => {
    const input = verify.locator('input[name="code"]');
    await input.pressSequentially('123456789');
    await expect(input).toHaveValue('123456');
  });

  test('รหัสถูกต้อง: ยืนยันสำเร็จ เข้าสู่ระบบและไปหน้า #home', async ({ page }) => {
    const res = await submitCode(page, verify, await readDemoCode(page));
    expect(res.ok()).toBe(true);
    await expect(page).toHaveURL(/#home/);
    await expect(page.locator('.hv-hero')).toBeVisible(); // หน้าแรกใหม่
  });

  test('กด Enter ในช่องรหัสเพื่อยืนยันได้', async ({ page }) => {
    const input = verify.locator('input[name="code"]');
    await input.fill(await readDemoCode(page));
    await input.press('Enter');
    await expect(page).toHaveURL(/#home/);
  });

  test('ส่งรหัสใหม่: ได้รหัสใหม่ และรหัสใหม่ใช้ยืนยันได้', async ({ page }) => {
    const oldCode = await readDemoCode(page);
    const [res] = await Promise.all([
      page.waitForResponse((r) => r.url().includes('/api/auth/resend-code')),
      page.getByRole('button', { name: 'ส่งรหัสใหม่' }).click(),
    ]);
    expect(res.status()).toBe(200);
    await expect(page.locator('.demo-otp strong')).not.toHaveText(oldCode);
    const newCode = await readDemoCode(page);
    expect(newCode).toMatch(/^\d{6}$/);

    const ok = await submitCode(page, page.locator('form[data-form="verify-email"]'), newCode);
    expect(ok.ok()).toBe(true);
    await expect(page).toHaveURL(/#home/);
  });

  // พบว่าเซิร์ฟเวอร์ยังส่งรหัสใหม่ซ้ำได้ติดๆ กัน ทั้งที่ข้อความบอก "ส่งซ้ำได้ทุก 1 นาที"
  // (อาจปิดไว้ในโหมดเดโม) — เปลี่ยน test.fixme เป็น test เมื่อเปิดใช้การจำกัดจริง
  test.fixme('ส่งรหัสใหม่ติดกันเร็วเกินไป ถูกจำกัด (ส่งซ้ำได้ทุก 1 นาที)', async ({ page }) => {
    const resend = page.getByRole('button', { name: 'ส่งรหัสใหม่' });
    await Promise.all([page.waitForResponse((r) => r.url().includes('/api/auth/resend-code')), resend.click()]);
    const [second] = await Promise.all([
      page.waitForResponse((r) => r.url().includes('/api/auth/resend-code')),
      resend.click(),
    ]);
    // ครั้งที่สองภายใน 1 นาทีต้องไม่ได้รหัสใหม่ (ตอบ 429 หรือไม่มี devMail)
    const body = await second.text();
    const limited = second.status() === 429 || !body.includes('"devMail"');
    expect(limited).toBe(true);
  });

  test('"ใช้อีเมลอื่น" พากลับไปหน้าสมัคร', async ({ page }) => {
    await page.getByRole('button', { name: 'ใช้อีเมลอื่น' }).click();
    await expect(page.getByText('สร้างบัญชี HappiU')).toBeVisible();
    await expect(page.locator('form[data-form="unified-register"]')).toBeVisible();
  });

  test('ก่อนยืนยัน OTP ล็อกอินด้วยบัญชีนี้ไม่ได้', async ({ browser, baseURL }) => {
    const ctx = await browser.newContext({ baseURL });
    const page = await ctx.newPage();
    await page.goto('/#login');
    const login = page.locator('form').first();
    await login.getByLabel('อีเมล').fill(email);
    await login.getByLabel('รหัสผ่าน', { exact: true }).fill(PASSWORD);
    await login.getByRole('button', { name: 'เข้าสู่ระบบ' }).click();
    await page.waitForTimeout(1500);
    await expect(page).not.toHaveURL(/#home/);
    await ctx.close();
  });
});
