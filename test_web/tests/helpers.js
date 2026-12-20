// ตัวช่วยกลาง: ทุกเทสต์ที่ใช้อีเมลต้องใช้ @nu.ac.th เท่านั้น
const { expect } = require('@playwright/test');

const NU_DOMAIN = '@nu.ac.th';
const PASSWORD = 'Passw0rd!pw-test';

// อีเมลทดสอบไม่ซ้ำกันในแต่ละครั้ง (ระบบเดโมไม่ส่งอีเมลจริง)
const uniqueNuEmail = (tag = 't') =>
  `pw-${tag}-${Date.now()}-${Math.floor(Math.random() * 1e5)}${NU_DOMAIN}`;

// เปิดหน้า "สร้างบัญชีใหม่" ในโหมดนิสิต มน. (ค่าเริ่มต้น)
async function openStudentRegister(page) {
  await page.goto('/#login');
  await page.getByRole('button', { name: 'สร้างบัญชีใหม่' }).click();
  const form = page.locator('form[data-form="unified-register"]');
  await expect(form).toBeVisible();
  await expect(form.locator('input[name="accountType"]')).toHaveValue('student');
  return form;
}

// กดเลือกคณะ แล้วกดเลือกสาขาจากรายการ (ค่าเริ่มต้น = รายการแรกของคณะนั้น)
async function pickFacultyAndMajor(page, form, { faculty, major } = {}) {
  await form.getByRole('button', { name: 'เปิดรายชื่อคณะทั้งหมด' }).click();
  const facultyOptions = page.getByRole('listbox', { name: 'รายชื่อคณะ' }).getByRole('option');
  await (faculty ? facultyOptions.filter({ hasText: faculty }).first() : facultyOptions.first()).click();
  await expect(form.locator('input[name="faculty"]')).not.toHaveValue('');

  // หลังเลือกคณะ รายการสาขามักเปิดเองอยู่แล้ว (กดปุ่มสลับซ้ำจะปิด) จึงกดช่องสาขา แล้วถ้ายังไม่เห็นรายการค่อยกดปุ่มสลับ
  const majorOptions = page.locator('[data-nu-list="major"] [role="option"]');
  await form.locator('input[name="major"]').click();
  if (!(await majorOptions.first().isVisible().catch(() => false))) {
    await page.waitForTimeout(300);
    if (!(await majorOptions.first().isVisible().catch(() => false))) {
      await form.getByRole('button', { name: 'เปิดรายชื่อสาขาทั้งหมด' }).click();
    }
  }
  await expect(majorOptions.first()).toBeVisible();
  await (major ? majorOptions.filter({ hasText: major }).first() : majorOptions.first()).click();
  await expect(form.locator('input[name="major"]')).not.toHaveValue('');
}

// กรอกฟอร์มสมัครนิสิตแล้วกดส่ง คืนค่า response ของ /api/auth/register
async function fillAndSubmitStudent(page, form, { email, name = 'นิสิตทดสอบ', password = PASSWORD, year = '1', faculty, major } = {}) {
  await form.locator('input[name="email"]').fill(email);
  await form.locator('input[name="name"]').fill(name);
  await pickFacultyAndMajor(page, form, { faculty, major });
  await form.locator('select[name="year"]').selectOption(year);
  await form.locator('input[name="password"]').fill(password);
  await form.locator('input[name="acceptPrivacy"]').check();
  const [res] = await Promise.all([
    page.waitForResponse((r) => r.url().includes('/api/auth/register') && r.request().method() === 'POST'),
    form.getByRole('button', { name: /สมัคร/ }).click(),
  ]);
  return res;
}

module.exports = { pickFacultyAndMajor, NU_DOMAIN, PASSWORD, uniqueNuEmail, openStudentRegister, fillAndSubmitStudent };

// สมัครนิสิตใหม่ + ยืนยัน OTP ให้เสร็จ ในบริบทเบราว์เซอร์แยก (จบแล้วไม่เหลือ session ค้าง)
async function createVerifiedStudent(browser, baseURL, { email, name = 'นิสิตทดสอบ', password = PASSWORD } = {}) {
  const ctx = await browser.newContext({ baseURL });
  const page = await ctx.newPage();
  const form = await openStudentRegister(page);
  const res = await fillAndSubmitStudent(page, form, { email, name, password });
  expect(res.status()).toBe(202);
  const { devMail } = await res.json();
  await page.getByLabel('รหัสยืนยัน').fill(devMail.code);
  await page.getByRole('button', { name: 'ยืนยันและเข้าสู่ระบบ' }).click();
  await expect(page).toHaveURL(/#home/);
  await ctx.close();
  return { email, name, password };
}

// ล็อกอินที่หน้า #login คืนค่า response ของ /api/auth/login
async function loginViaUi(page, email, password) {
  await page.goto('/#login');
  const form = page.locator('form').first();
  await expect(form.getByLabel('รหัสผ่าน', { exact: true })).toBeVisible();
  await form.getByLabel('อีเมล').fill(email);
  await form.getByLabel('รหัสผ่าน', { exact: true }).fill(password);
  const [res] = await Promise.all([
    page.waitForResponse((r) => r.url().includes('/api/auth/login')),
    form.getByRole('button', { name: 'เข้าสู่ระบบ' }).click(),
  ]);
  return res;
}

Object.assign(module.exports, { createVerifiedStudent, loginViaUi });

// สมัคร + ยืนยัน OTP + เข้าสู่ระบบค้างไว้ใน page เดิม (ใช้กับเทสต์ที่ต้องอยู่หลังล็อกอิน)
// kind: 'student' | 'employer' — ใช้อีเมล @nu.ac.th ทั้งคู่
async function signUpAndLogin(page, { kind = 'student', name } = {}) {
  const email = uniqueNuEmail(kind.slice(0, 3));
  const displayName = name || (kind === 'student' ? 'นิสิตทดสอบ' : 'ร้านทดสอบ');
  await page.goto('/#login');
  await page.getByRole('button', { name: 'สร้างบัญชีใหม่' }).click();
  if (kind === 'employer') await page.getByText('ฉันเป็นผู้จ้าง').first().click();
  const form = page.locator('form[data-form="unified-register"]');
  await form.locator('input[name="email"]').fill(email);
  await form.locator('input[name="name"]').fill(displayName);
  if (kind === 'student') await pickFacultyAndMajor(page, form);
  await form.locator('input[name="password"]').fill(PASSWORD);
  await form.locator('input[name="acceptPrivacy"]').check();
  await form.getByRole('button', { name: /สมัคร/ }).click();
  await page.waitForSelector('.demo-otp strong');
  await page.getByLabel('รหัสยืนยัน').fill((await page.locator('.demo-otp strong').innerText()).trim());
  await page.getByRole('button', { name: 'ยืนยันและเข้าสู่ระบบ' }).click();
  await expect(page).toHaveURL(/#home/);
  return { email, name: displayName, password: PASSWORD };
}

// viewport มือถือตามสเปก (390×844)
const MOBILE_VIEWPORT = { width: 390, height: 844 };

Object.assign(module.exports, { signUpAndLogin, MOBILE_VIEWPORT });
