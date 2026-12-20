const { test, expect } = require('@playwright/test');

// เทสต์ฟอร์มสมัครสมาชิก (รอบสำรวจใหม่): combobox คณะ/สาขา, ฟอร์มผู้จ้าง, ข้อจำกัดช่องกรอก
// ไม่กดส่งฟอร์มที่ถูกต้อง เพื่อไม่สร้างบัญชีจริง
test.describe('สมัครสมาชิก: คณะ/สาขา และฟอร์มผู้จ้าง', () => {
  let form;

  test.beforeEach(async ({ page }) => {
    await page.goto('/#login');
    await page.getByRole('button', { name: 'สร้างบัญชีใหม่' }).click();
    form = page.locator('form[data-form="unified-register"]');
    await expect(form).toBeVisible();
  });

  const facultyList = (page) => page.getByRole('listbox', { name: 'รายชื่อคณะ' });
  const majorOptions = (page) => page.locator('[data-nu-list="major"] [role="option"]');

  test('รายชื่อคณะมี 18 รายการ และแสดงจำนวนสาขา', async ({ page }) => {
    await form.getByRole('button', { name: 'เปิดรายชื่อคณะทั้งหมด' }).click();
    const options = facultyList(page).getByRole('option');
    await expect(options).toHaveCount(18);
    await expect(options.first()).toContainText('คณะวิทยาศาสตร์');
    await expect(options.first()).toContainText('10 สาขาวิชา');
  });

  test('พิมพ์ค้นหาคณะแล้วรายการถูกกรอง', async ({ page }) => {
    await form.locator('input[name="faculty"]').fill('วิทย');
    const options = facultyList(page).getByRole('option');
    await expect(options.first()).toContainText('วิทย');
    expect(await options.count()).toBeLessThan(18);
    expect(await options.count()).toBeGreaterThan(0);
  });

  test('เลือกคณะแล้วรายการสาขาแสดงเฉพาะสาขาของคณะนั้น', async ({ page }) => {
    await form.getByRole('button', { name: 'เปิดรายชื่อคณะทั้งหมด' }).click();
    await facultyList(page).getByRole('option').first().click();
    await expect(form.locator('input[name="faculty"]')).toHaveValue('คณะวิทยาศาสตร์');

    await form.locator('input[name="major"]').click();
    await expect(majorOptions(page)).toHaveCount(10);
    await expect(majorOptions(page).first()).toContainText('วิทยาการคอมพิวเตอร์');
    for (const text of await majorOptions(page).allInnerTexts()) {
      expect(text).toContain('คณะวิทยาศาสตร์');
    }
  });

  test('พิมพ์ค้นหาสาขา แล้วเลือกจากรายการได้', async ({ page }) => {
    await form.locator('input[name="major"]').fill('ฟิสิกส์');
    await expect(majorOptions(page).first()).toContainText('ฟิสิกส์');
    await majorOptions(page).first().click();
    await expect(form.locator('input[name="major"]')).toHaveValue(/ฟิสิกส์/);
  });

  test('ช่องกรอกมีข้อจำกัดความยาวตามที่กำหนด', async () => {
    await expect(form.locator('input[name="email"]')).toHaveAttribute('maxlength', '120');
    await expect(form.locator('input[name="name"]')).toHaveAttribute('maxlength', '80');
    await expect(form.locator('input[name="password"]')).toHaveAttribute('minlength', '8');
    await expect(form.locator('input[name="password"]')).toHaveAttribute('maxlength', '72');
  });

  test('ผู้จ้าง: ฟอร์มเปลี่ยนเป็นอีเมลติดต่อ/ชื่อร้าน/ประเภทสถานที่', async ({ page }) => {
    await page.getByText('ฉันเป็นผู้จ้าง').first().click();
    await expect(form.getByText('อีเมลติดต่อ')).toBeVisible();
    await expect(form.getByText('ชื่อร้าน / หน่วยงาน')).toBeVisible();
    await expect(form.locator('select[name="type"] option')).toHaveText([
      'รอบมหาวิทยาลัย',
      'ในมหาวิทยาลัย',
      'ออนไลน์',
    ]);
    // ช่องของนิสิตต้องไม่อยู่ในฟอร์มผู้จ้าง
    await expect(form.locator('input[name="faculty"]')).toHaveCount(0);
    await expect(form.locator('input[name="major"]')).toHaveCount(0);
    await expect(form.locator('select[name="year"]')).toHaveCount(0);
  });

  test('ผู้จ้าง: อีเมล @nu.ac.th ผ่าน และต้องกรอกชื่อร้าน', async ({ page }) => {
    await page.getByText('ฉันเป็นผู้จ้าง').first().click();
    const email = form.locator('input[name="email"]');
    await email.fill('shop.test@nu.ac.th');
    expect(await email.evaluate((e) => e.validity.valid)).toBe(true);

    const name = form.locator('input[name="name"]');
    expect(await name.evaluate((e) => e.validity.valueMissing)).toBe(true);
    await name.fill('ร้านกาแฟทดสอบ');
    expect(await name.evaluate((e) => e.validity.valid)).toBe(true);
  });

  test('สลับนิสิต ↔ ผู้จ้าง กลับไปกลับมา ฟอร์มกลับสู่สภาพที่ถูกต้อง', async ({ page }) => {
    await page.getByText('ฉันเป็นผู้จ้าง').first().click();
    await expect(form.locator('select[name="type"]')).toBeVisible();
    await page.getByText('ฉันเป็นนิสิต มน.').first().click();
    await expect(form.locator('input[name="faculty"]')).toBeVisible();
    await expect(form.locator('select[name="type"]')).toHaveCount(0);
    await expect(form.locator('input[name="email"]')).toHaveAttribute('pattern', /nu/);
  });

  test('ข้อความอันตรายในช่องชื่อไม่ถูกรันเป็นสคริปต์', async ({ page }) => {
    let dialog = false;
    page.on('dialog', async (d) => { dialog = true; await d.dismiss(); });
    await form.locator('input[name="name"]').fill('<img src=x onerror=alert(1)>');
    await form.locator('input[name="email"]').fill('xss@nu.ac.th');
    await page.waitForTimeout(500);
    expect(dialog).toBe(false);
  });

  test('กด Tab เดินผ่านช่องกรอกตามลำดับ', async ({ page }) => {
    await form.locator('input[name="email"]').focus();
    await page.keyboard.press('Tab');
    await expect(form.locator('input[name="name"]')).toBeFocused();
    await page.keyboard.press('Tab');
    await expect(form.locator('input[name="faculty"]')).toBeFocused();
  });
});
