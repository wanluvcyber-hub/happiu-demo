const { test, expect } = require('@playwright/test');
const { uniqueNuEmail, createVerifiedStudent } = require('./helpers');


test.describe('หน้าเข้าสู่ระบบ #login', () => {
  test.beforeEach(async ({ page }) => {
    await page.goto('/#login');
    await expect(page.getByRole('heading', { name: 'เข้าสู่ระบบ HappiU' })).toBeVisible();
  });

  test('แสดงองค์ประกอบของฟอร์มครบ', async ({ page }) => {
    const form = page.locator('form');
    await expect(page).toHaveTitle(/HappiU/);
    await expect(form.getByLabel('อีเมล')).toBeVisible();
    await expect(form.getByLabel('รหัสผ่าน', { exact: true })).toHaveAttribute('type', 'password');
    await expect(form.getByRole('button', { name: 'เข้าสู่ระบบ' })).toBeEnabled();
    await expect(page.getByRole('button', { name: 'สร้างบัญชีใหม่' })).toBeVisible();
  });

  test('อีเมล/รหัสผ่านผิด แสดงข้อความผิดพลาดและไม่ออกจากหน้า login', async ({ page }) => {
    const form = page.locator('form');
    await form.getByLabel('อีเมล').fill('wrong@nu.ac.th');
    await form.getByLabel('รหัสผ่าน', { exact: true }).fill('badpass123');
    await form.getByRole('button', { name: 'เข้าสู่ระบบ' }).click();

    await expect(page.getByText('อีเมลหรือรหัสผ่านไม่ถูกต้อง')).toBeVisible();
    await expect(page).toHaveURL(/#login/);
    await expect(page.getByRole('heading', { name: 'เข้าสู่ระบบ HappiU' })).toBeVisible();
  });

  test('ส่งฟอร์มว่างแล้วต้องไม่เข้าสู่ระบบ', async ({ page }) => {
    await page.locator('form').getByRole('button', { name: 'เข้าสู่ระบบ' }).click();
    await expect(page).toHaveURL(/#login/);
    await expect(page.getByRole('heading', { name: 'เข้าสู่ระบบ HappiU' })).toBeVisible();
  });

  test('ช่องรหัสผ่านซ่อนข้อความ และกด Enter เพื่อส่งฟอร์มได้', async ({ page }) => {
    const form = page.locator('form');
    await form.getByLabel('อีเมล').fill('wrong@nu.ac.th');
    await form.getByLabel('รหัสผ่าน', { exact: true }).fill('badpass123');
    await form.getByLabel('รหัสผ่าน', { exact: true }).press('Enter');
    await expect(page.getByText('อีเมลหรือรหัสผ่านไม่ถูกต้อง')).toBeVisible();
  });

  test('SQL injection ในช่องอีเมลต้องไม่ผ่านการล็อกอิน', async ({ page }) => {
    const form = page.locator('form');
    await form.getByLabel('อีเมล').fill("' OR '1'='1' --");
    await form.getByLabel('รหัสผ่าน', { exact: true }).fill("' OR '1'='1' --");
    await form.getByRole('button', { name: 'เข้าสู่ระบบ' }).click();
    await expect(page).toHaveURL(/#login/);
    await expect(page.getByRole('heading', { name: 'เข้าสู่ระบบ HappiU' })).toBeVisible();
  });

  test('สลับไปแท็บ "สร้างบัญชีใหม่" ได้ และสลับกลับได้', async ({ page }) => {
    await page.getByRole('button', { name: 'สร้างบัญชีใหม่' }).click();
    await expect(page.getByText('สร้างบัญชี HappiU')).toBeVisible();
    await expect(page.getByText('อีเมลมหาวิทยาลัย (@nu.ac.th)')).toBeVisible();
    await expect(page.getByRole('button', { name: /สมัครและรับรหัสยืนยัน/ })).toBeVisible();

    await page.getByRole('button', { name: 'เข้าสู่ระบบ' }).first().click();
    await expect(page.getByRole('heading', { name: 'เข้าสู่ระบบ HappiU' })).toBeVisible();
  });

  test('ปุ่มโลโก้พากลับหน้าแรก', async ({ page }) => {
    await page.getByRole('button', { name: 'HappiU หน้าแรก' }).click();
    await expect(page.getByRole('heading', { name: 'เข้าสู่ระบบ HappiU' })).toBeHidden();
  });

  test('ล็อกอินสำเร็จด้วยบัญชีที่สร้างและยืนยันแล้ว', async ({ page, browser, baseURL }) => {
    // สร้างบัญชีเองทุกครั้ง จึงไม่ต้องพึ่งบัญชีใน .env
    const acc = await createVerifiedStudent(browser, baseURL, { email: uniqueNuEmail('login') });
    await page.goto('/#login');
    const form = page.locator('form');
    await form.getByLabel('อีเมล').fill(acc.email);
    await form.getByLabel('รหัสผ่าน', { exact: true }).fill(acc.password);
    await form.getByRole('button', { name: 'เข้าสู่ระบบ' }).click();
    await expect(page).toHaveURL(/#home/);
    await expect(page.getByText('อีเมลหรือรหัสผ่านไม่ถูกต้อง')).toHaveCount(0);
  });
});
