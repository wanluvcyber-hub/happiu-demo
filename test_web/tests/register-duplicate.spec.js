const { test, expect } = require('@playwright/test');
const { PASSWORD, uniqueNuEmail, openStudentRegister, fillAndSubmitStudent } = require('./helpers');

// เทสต์ "ห้ามสมัครด้วยอีเมลซ้ำ" — ใช้อีเมล @nu.ac.th (นิสิต) เท่านั้น
// หมายเหตุ: สร้างบัญชีนิสิตทดสอบจริงในระบบโลคอล (ระบบเดโมไม่ส่งอีเมลจริง
// แต่แสดงรหัสใน response)

// สมัครบัญชีใหม่ให้เสร็จสมบูรณ์ (ยืนยันอีเมลด้วยรหัสเดโม) ในบริบทเบราว์เซอร์แยก
async function createVerifiedAccount(browser, baseURL, email) {
  const ctx = await browser.newContext({ baseURL });
  const page = await ctx.newPage();
  const form = await openStudentRegister(page);
  const res = await fillAndSubmitStudent(page, form, { email });
  expect(res.status()).toBe(202);
  const { devMail } = await res.json();
  await page.getByLabel('รหัสยืนยัน').fill(devMail.code);
  await page.getByRole('button', { name: 'ยืนยันและเข้าสู่ระบบ' }).click();
  await expect(page).toHaveURL(/#home/);
  await ctx.close();
}

test.describe('สมัครสมาชิกด้วยอีเมลซ้ำ', () => {
  test('อีเมลที่มีบัญชีแล้ว สมัครซ้ำไม่ได้ และแสดงข้อความแจ้ง', async ({ page, browser, baseURL }) => {
    const email = uniqueNuEmail('dup-same');
    await createVerifiedAccount(browser, baseURL, email);

    const form = await openStudentRegister(page);
    const res = await fillAndSubmitStudent(page, form, { email });

    expect(res.status()).toBe(409);
    await expect(form.locator('[data-form-error]')).toHaveText('อีเมลนี้มีบัญชีในระบบแล้ว');
    await expect(page.getByText('ยืนยันและเข้าสู่ระบบ')).toHaveCount(0);
    expect(JSON.stringify(await res.json())).not.toContain('devMail');
  });

  test('สมัครซ้ำด้วยตัวพิมพ์ใหญ่/เล็กต่างกัน ต้องถือเป็นอีเมลเดียวกัน', async ({ page, browser, baseURL }) => {
    const email = uniqueNuEmail('dup-case');
    await createVerifiedAccount(browser, baseURL, email);

    const form = await openStudentRegister(page);
    // pattern ของช่องอีเมลเป็น lowercase-sensitive จึงใช้ตัวพิมพ์ใหญ่เฉพาะส่วนหน้า @
    const [local, domain] = email.split('@');
    const res = await fillAndSubmitStudent(page, form, { email: local.toUpperCase() + '@' + domain });

    expect(res.status()).toBe(409);
    await expect(form.locator('[data-form-error]')).toHaveText('อีเมลนี้มีบัญชีในระบบแล้ว');
  });

  test('สมัครซ้ำด้วยชื่อ/รหัสผ่าน/ชั้นปีอื่น ก็ยังสมัครไม่ได้', async ({ page, browser, baseURL }) => {
    const email = uniqueNuEmail('dup-diff');
    await createVerifiedAccount(browser, baseURL, email);

    const form = await openStudentRegister(page);
    const res = await fillAndSubmitStudent(page, form, {
      email, name: 'ชื่ออื่นโดยสิ้นเชิง', password: 'AnotherPass#999', year: '4',
    });
    expect(res.status()).toBe(409);
  });

  test('อีเมลใหม่ที่ไม่ซ้ำ สมัครได้ (ได้ 202 และไปหน้ายืนยันอีเมล)', async ({ page }) => {
    const form = await openStudentRegister(page);
    const res = await fillAndSubmitStudent(page, form, { email: uniqueNuEmail('dup-new') });
    expect(res.status()).toBe(202);
    await expect(page.getByRole('heading', { name: 'ยืนยันอีเมล' })).toBeVisible();
  });

  test('ล็อกอินด้วยบัญชีเดิมยังใช้ได้ หลังมีคนพยายามสมัครซ้ำ', async ({ page, browser, baseURL }) => {
    const email = uniqueNuEmail('dup-login');
    await createVerifiedAccount(browser, baseURL, email);

    const form = await openStudentRegister(page);
    const dup = await fillAndSubmitStudent(page, form, { email });
    expect(dup.status()).toBe(409);

    await page.getByRole('button', { name: 'เข้าสู่ระบบ' }).first().click();
    const login = page.locator('form').first();
    await expect(login.getByLabel('รหัสผ่าน', { exact: true })).toBeVisible();
    await login.getByLabel('อีเมล').fill(email);
    await login.getByLabel('รหัสผ่าน', { exact: true }).fill(PASSWORD);
    await login.getByRole('button', { name: 'เข้าสู่ระบบ' }).click();
    await expect(page).toHaveURL(/#home/);
  });
});
