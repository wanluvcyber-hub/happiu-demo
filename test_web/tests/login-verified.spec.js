const { test, expect } = require('@playwright/test');
const { PASSWORD, uniqueNuEmail, createVerifiedStudent, loginViaUi, openStudentRegister, fillAndSubmitStudent } = require('./helpers');

// เทสต์ล็อกอินด้วยบัญชีที่เพิ่งสมัครและ "ยืนยันอีเมล (OTP) แล้ว"
// แต่ละเคสสร้างบัญชีนิสิตทดสอบใหม่ (@nu.ac.th) ในระบบโลคอล
test.describe('ล็อกอินด้วยบัญชีที่ยืนยันตัวตนแล้ว', () => {
  test('สมัคร → ยืนยัน OTP → ล็อกอินใหม่ด้วยบัญชีเดิมสำเร็จ', async ({ page, browser, baseURL }) => {
    const acc = await createVerifiedStudent(browser, baseURL, { email: uniqueNuEmail('lg-ok') });

    const res = await loginViaUi(page, acc.email, acc.password);
    expect(res.status()).toBe(200);
    await expect(page).toHaveURL(/#home/);
    await expect(page.locator('.hv-hero')).toBeVisible(); // หน้าแรกใหม่: ส่วนหัวแบรนด์ + เมนู 6 ช่อง (ไม่มีข้อความทักทายชื่อแล้ว)
    await expect(page.getByRole('heading', { name: 'เข้าสู่ระบบ HappiU' })).toHaveCount(0);
  });

  test('ล็อกอินแล้วรีเฟรชหน้า ยังคงอยู่ในระบบ', async ({ page, browser, baseURL }) => {
    const acc = await createVerifiedStudent(browser, baseURL, { email: uniqueNuEmail('lg-reload') });
    await loginViaUi(page, acc.email, acc.password);
    await expect(page).toHaveURL(/#home/);

    await page.reload();
    await expect(page.locator('.hv-hero')).toBeVisible(); // หน้าแรกใหม่: ส่วนหัวแบรนด์ + เมนู 6 ช่อง (ไม่มีข้อความทักทายชื่อแล้ว)
    await expect(page.getByRole('heading', { name: 'เข้าสู่ระบบ HappiU' })).toHaveCount(0);
  });

  test('รหัสผ่านผิด: ล็อกอินไม่ได้ ขึ้นข้อความแจ้ง (401)', async ({ page, browser, baseURL }) => {
    const acc = await createVerifiedStudent(browser, baseURL, { email: uniqueNuEmail('lg-badpw') });

    const res = await loginViaUi(page, acc.email, acc.password + 'x');
    expect(res.status()).toBe(401);
    await expect(page.getByText('อีเมลหรือรหัสผ่านไม่ถูกต้อง')).toBeVisible();
    await expect(page).not.toHaveURL(/#home/);
  });

  test('รหัสผ่านต่างตัวพิมพ์ใหญ่/เล็ก ล็อกอินไม่ได้ (รหัสผ่านแยกตัวพิมพ์)', async ({ page, browser, baseURL }) => {
    const acc = await createVerifiedStudent(browser, baseURL, { email: uniqueNuEmail('lg-case-pw') });

    const res = await loginViaUi(page, acc.email, acc.password.toUpperCase());
    expect(res.status()).toBe(401);
  });

  test('อีเมลพิมพ์ตัวพิมพ์ใหญ่ ล็อกอินได้เหมือนอีเมลเดิม', async ({ page, browser, baseURL }) => {
    const acc = await createVerifiedStudent(browser, baseURL, { email: uniqueNuEmail('lg-case-em') });
    const [local, domain] = acc.email.split('@');

    const res = await loginViaUi(page, local.toUpperCase() + '@' + domain, acc.password);
    expect(res.status()).toBe(200);
    await expect(page).toHaveURL(/#home/);
  });

  test('อีเมลที่ไม่เคยสมัคร ล็อกอินไม่ได้ และข้อความไม่บอกว่าไม่มีบัญชี', async ({ page }) => {
    const res = await loginViaUi(page, uniqueNuEmail('lg-ghost'), PASSWORD);
    expect(res.status()).toBe(401);
    // ข้อความเดียวกับกรณีรหัสผ่านผิด เพื่อไม่เปิดเผยว่าอีเมลนี้มีบัญชีหรือไม่
    await expect(page.getByText('อีเมลหรือรหัสผ่านไม่ถูกต้อง')).toBeVisible();
  });

  test('บัญชีที่ "ยังไม่ยืนยัน OTP" ล็อกอินไม่ได้ (403) และถูกพาไปหน้ายืนยันอีเมล', async ({ page, browser, baseURL }) => {
    const email = uniqueNuEmail('lg-unverified');
    // สมัครแล้วทิ้งไว้ที่หน้ายืนยัน ไม่กรอก OTP
    const ctx = await browser.newContext({ baseURL });
    const regPage = await ctx.newPage();
    const form = await openStudentRegister(regPage);
    const reg = await fillAndSubmitStudent(regPage, form, { email });
    expect(reg.status()).toBe(202);
    await ctx.close();

    const res = await loginViaUi(page, email, PASSWORD);
    expect(res.status()).toBe(403);
    expect((await res.json()).verificationRequired).toBe(true);
    await expect(page).not.toHaveURL(/#home/);
    await expect(page.getByRole('heading', { name: 'ยืนยันอีเมล' })).toBeVisible();
    await expect(page.getByText(email)).toBeVisible();

    // กรอก OTP ที่ระบบส่งมา แล้วเข้าสู่ระบบได้ทันที
    await page.getByLabel('รหัสยืนยัน').fill((await page.locator('.demo-otp strong').innerText()).trim());
    await page.getByRole('button', { name: 'ยืนยันและเข้าสู่ระบบ' }).click();
    await expect(page).toHaveURL(/#home/);
  });

  test('หลังยืนยัน OTP แล้ว ล็อกอินซ้ำหลายครั้งในเบราว์เซอร์คนละตัวได้', async ({ browser, baseURL }) => {
    const acc = await createVerifiedStudent(browser, baseURL, { email: uniqueNuEmail('lg-multi') });

    for (let i = 0; i < 2; i++) {
      const ctx = await browser.newContext({ baseURL });
      const page = await ctx.newPage();
      const res = await loginViaUi(page, acc.email, acc.password);
      expect(res.status()).toBe(200);
      await expect(page).toHaveURL(/#home/);
      await ctx.close();
    }
  });
});
