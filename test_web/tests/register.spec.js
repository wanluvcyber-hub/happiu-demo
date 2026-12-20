const { test, expect } = require('@playwright/test');

// เทสต์ฟอร์มสมัครสมาชิก — ตรวจ validation ฝั่งหน้าเว็บเท่านั้น
// ไม่ส่งฟอร์มที่ถูกต้องจริง เพื่อไม่ให้สร้างบัญชีหรือส่งอีเมลโดยไม่ตั้งใจ
test.describe('สมัครสมาชิก (สร้างบัญชีใหม่)', () => {
  let form;

  test.beforeEach(async ({ page }) => {
    await page.goto('/#login');
    await page.getByRole('button', { name: 'สร้างบัญชีใหม่' }).click();
    form = page.locator('form[data-form="unified-register"]');
    await expect(page.getByText('สร้างบัญชี HappiU')).toBeVisible();
  });

  const isValid = (loc) => loc.evaluate((el) => el.validity.valid);

  test('แสดงช่องกรอกครบสำหรับนิสิต', async ({ page }) => {
    await expect(form.locator('input[name="email"]')).toBeVisible();
    await expect(form.locator('input[name="name"]')).toBeVisible();
    await expect(form.locator('input[name="faculty"]')).toBeVisible();
    await expect(form.locator('input[name="major"]')).toBeVisible();
    await expect(form.locator('select[name="year"] option')).toHaveCount(6);
    await expect(form.locator('input[name="password"]')).toHaveAttribute('type', 'password');
    await expect(form.locator('input[name="acceptPrivacy"]')).not.toBeChecked();
    await expect(form.getByRole('button', { name: /สมัครและรับรหัสยืนยัน/ })).toBeEnabled();
  });

  test('นิสิตต้องใช้อีเมล @nu.ac.th เท่านั้น', async () => {
    const email = form.locator('input[name="email"]');
    await email.fill('someone@gmail.com');
    expect(await isValid(email)).toBe(false);
    await email.fill('someone@nu.ac.th');
    expect(await isValid(email)).toBe(true);
    await email.fill('someone@nu.ac.th.evil.com');
    expect(await isValid(email)).toBe(false);
  });

  test('รหัสผ่านต้องมีอย่างน้อย 8 ตัวอักษร', async () => {
    const pw = form.locator('input[name="password"]');
    await pw.fill('1234567');
    expect(await isValid(pw)).toBe(false);
    await pw.fill('12345678');
    expect(await isValid(pw)).toBe(true);
  });

  test('ต้องติ๊กยอมรับประกาศความเป็นส่วนตัว', async () => {
    const box = form.locator('input[name="acceptPrivacy"]');
    expect(await isValid(box)).toBe(false);
    await box.check();
    expect(await isValid(box)).toBe(true);
  });

  test('กดสมัครโดยไม่กรอกอะไรเลย ฟอร์มไม่ถูกส่ง', async ({ page }) => {
    let apiCalls = 0;
    page.on('request', (r) => { if (r.method() === 'POST') apiCalls++; });
    await form.getByRole('button', { name: /สมัครและรับรหัสยืนยัน/ }).click();
    await page.waitForTimeout(500);
    expect(apiCalls).toBe(0);
    expect(await form.evaluate((f) => f.checkValidity())).toBe(false);
    await expect(page.getByText('สร้างบัญชี HappiU')).toBeVisible();
  });

  test('กรอกครบและถูกต้อง ฟอร์มผ่าน validation (ยังไม่กดส่ง)', async () => {
    await form.locator('input[name="email"]').fill('test.user@nu.ac.th');
    await form.locator('input[name="name"]').fill('ทดสอบ ระบบ');
    await form.locator('select[name="year"]').selectOption('3');
    await form.locator('input[name="password"]').fill('Passw0rd!test');
    await form.locator('input[name="acceptPrivacy"]').check();
    expect(await form.evaluate((f) => f.checkValidity())).toBe(true);
  });

  test('เลือกคณะจากรายการ combobox ได้', async ({ page }) => {
    await form.getByRole('button', { name: 'เปิดรายชื่อคณะทั้งหมด' }).click();
    const list = page.getByRole('listbox', { name: 'รายชื่อคณะ' });
    await expect(list).toBeVisible();
    const first = list.getByRole('option').first();
    const label = (await first.innerText()).trim();
    await first.click();
    await expect(form.locator('input[name="faculty"]')).toHaveValue(new RegExp(label.slice(0, 5)));
  });

  test('ลิงก์ประกาศความเป็นส่วนตัวชี้ไปยัง #privacy', async () => {
    await expect(form.getByRole('link', { name: 'ประกาศความเป็นส่วนตัว' })).toHaveAttribute('href', '#privacy');
  });

  test('สลับเป็น "ฉันเป็นผู้จ้าง" แล้วฟอร์มเปลี่ยน', async ({ page }) => {
    await page.getByText('ฉันเป็นผู้จ้าง').first().click();
    await expect(form.locator('input[name="accountType"]')).not.toHaveValue('student');
    const email = form.locator('input[name="email"]');
    await email.fill('boss.test@nu.ac.th');
    expect(await isValid(email)).toBe(true);
  });
});
