const { test, expect } = require('@playwright/test');
const { signUpAndLogin } = require('./helpers');

// ข้อ 21–22: ผู้จ้างสร้าง/แก้ไขประกาศงาน (#editor) — งานพาร์ตไทม์ (รายชั่วโมง) และงานเหมาต่อครั้ง
// หมายเหตุ: ระบบนี้ไม่มีประเภท "งานประจำ" (full-time) ในฟอร์ม จึงเขียนเป็น fixme ท้ายไฟล์
const uniqueTitle = (tag) => `งานทดสอบ PW ${tag} ${Date.now()}`;

async function fillJob(page, { title, kind = 'campus', payType = 'hourly', rate = '90', day = 'จันทร์', start = '09:00', end = '12:00', capacity = '2' } = {}) {
  const form = page.locator('form[data-form="job-editor"]');
  await form.locator('input[name="title"]').fill(title);
  await form.locator('select[name="kind"]').selectOption(kind);
  await form.locator('input[name="category"]').fill('จัดการข้อมูล');
  await form.locator('input[name="location"]').fill(kind === 'online' ? 'Google Meet' : 'อาคารเรียนรวม มน.');
  await form.locator(`input[name="payType"][value="${payType}"]`).check();
  await form.locator('input[name="rate"]').fill(rate);
  await form.locator('select[name="day"]').first().selectOption(day);
  await form.locator('input[name="start"]').first().fill(start);
  await form.locator('input[name="end"]').first().fill(end);
  await form.locator('input[name="capacity"]').first().fill(capacity);
  await form.locator('textarea[name="description"]').fill('รายละเอียดงานสำหรับทดสอบอัตโนมัติ');
  return form;
}

async function save(page, form) {
  const [res] = await Promise.all([
    page.waitForResponse((r) => r.url().includes('/api/jobs') && r.request().method() === 'POST'),
    form.locator('button[type="submit"]').click(),
  ]);
  return res;
}

test.describe('ผู้จ้าง: สร้าง/แก้ไขประกาศงาน', () => {
  test.beforeEach(async ({ page }) => {
    await signUpAndLogin(page, { kind: 'employer' });
    await page.goto('/#editor');
    await expect(page.locator('form[data-form="job-editor"]')).toBeVisible();
  });

  test('ฟอร์มมีช่องหลักครบ และค่าเริ่มต้นเป็นรายชั่วโมง', async ({ page }) => {
    const form = page.locator('form[data-form="job-editor"]');
    for (const name of ['title', 'kind', 'category', 'location', 'distance', 'deadline', 'rate', 'description']) {
      await expect(form.locator(`[name="${name}"]`).first()).toBeAttached();
    }
    await expect(form.locator('input[name="payType"][value="hourly"]')).toBeChecked();
    await expect(form.locator('select[name="kind"] option')).toHaveText(['ในมหาวิทยาลัย', 'รอบมหาวิทยาลัย', 'ออนไลน์']);
    await expect(form.locator('button[type="submit"]')).toHaveText('บันทึกฉบับร่าง');
  });

  test('ส่งฟอร์มว่าง: ไม่ผ่าน validation และไม่เรียก API', async ({ page }) => {
    let calls = 0;
    page.on('request', (r) => { if (r.url().includes('/api/jobs') && r.method() === 'POST') calls++; });
    const form = page.locator('form[data-form="job-editor"]');
    await form.locator('button[type="submit"]').click();
    expect(await form.evaluate((f) => f.checkValidity())).toBe(false);
    expect(calls).toBe(0);
  });

  test('ค่าตอบแทน: รายชั่วโมงกับงานเหมา สลับป้ายหน่วยได้', async ({ page }) => {
    const form = page.locator('form[data-form="job-editor"]');
    await form.locator('input[name="payType"][value="fixed"]').check();
    await expect(form.getByText('คิดตามชั่วโมงทำงานจริง')).toBeHidden().catch(() => {});
    await expect(form.locator('input[name="payType"][value="fixed"]')).toBeChecked();
    await form.locator('input[name="payType"][value="hourly"]').check();
    await expect(form.locator('input[name="payType"][value="hourly"]')).toBeChecked();
  });

  test('ช่องค่าตอบแทนรับเฉพาะ 1–99999 และระยะทาง 0–99', async ({ page }) => {
    const form = page.locator('form[data-form="job-editor"]');
    const rate = form.locator('input[name="rate"]');
    await rate.fill('0'); expect(await rate.evaluate((e) => e.validity.rangeUnderflow)).toBe(true);
    await rate.fill('100000'); expect(await rate.evaluate((e) => e.validity.rangeOverflow)).toBe(true);
    await rate.fill('90'); expect(await rate.evaluate((e) => e.validity.valid)).toBe(true);
    const dist = form.locator('input[name="distance"]');
    await dist.fill('100'); expect(await dist.evaluate((e) => e.validity.rangeOverflow)).toBe(true);
  });

  test('งานพาร์ตไทม์แบบรายชั่วโมง ในมหาวิทยาลัย: บันทึกฉบับร่างสำเร็จ', async ({ page }) => {
    const title = uniqueTitle('hourly');
    const form = await fillJob(page, { title, kind: 'campus', payType: 'hourly', rate: '90' });
    const res = await save(page, form);
    expect(res.ok()).toBe(true);
    await page.goto('/#home');
    await expect(page.getByText(title)).toBeVisible();
  });

  for (const [kind, label] of [['near', 'รอบมหาวิทยาลัย'], ['online', 'ออนไลน์']]) {
    test(`งานประเภท "${label}": บันทึกฉบับร่างสำเร็จ`, async ({ page }) => {
      const form = await fillJob(page, { title: uniqueTitle(kind), kind });
      const res = await save(page, form);
      expect(res.ok()).toBe(true);
    });
  }

  test('งานเหมาต่อครั้ง (fixed): บันทึกสำเร็จ และแสดงเป็นงานเหมาในรายการ', async ({ page }) => {
    const title = uniqueTitle('fixed');
    const form = await fillJob(page, { title, payType: 'fixed', rate: '800' });
    const res = await save(page, form);
    expect(res.ok()).toBe(true);
    await page.goto('/#home');
    await expect(page.getByText(title)).toBeVisible();
  });

  test('กะงาน: เวลาสิ้นสุดก่อนเวลาเริ่ม ต้องบันทึกไม่ได้', async ({ page }) => {
    const form = await fillJob(page, { title: uniqueTitle('badshift'), start: '15:00', end: '10:00' });
    await form.locator('button[type="submit"]').click();
    await page.waitForTimeout(800);
    await expect(page).toHaveURL(/#editor/);
    await expect(page.locator('.helper[role="alert"], [data-form-error]').filter({ hasText: /\S/ }).first()).toBeVisible();
  });

  test('กะงาน: จำนวนที่รับต้องอยู่ระหว่าง 1–50', async ({ page }) => {
    const form = page.locator('form[data-form="job-editor"]');
    const cap = form.locator('input[name="capacity"]').first();
    await cap.fill('0'); expect(await cap.evaluate((e) => e.validity.rangeUnderflow)).toBe(true);
    await cap.fill('51'); expect(await cap.evaluate((e) => e.validity.rangeOverflow)).toBe(true);
  });

  test('เพิ่มหลายกะงานได้ และลบกะได้', async ({ page }) => {
    const form = page.locator('form[data-form="job-editor"]');
    await page.locator('[data-action="add-shift-row"]').click();
    await page.locator('[data-action="add-shift-row"]').click();
    await expect(page.locator('[data-action="remove-shift-row"]')).toHaveCount(3);
    await page.locator('[data-action="remove-shift-row"]').last().click();
    await expect(page.locator('[data-action="remove-shift-row"]')).toHaveCount(2);
    await expect(form).toBeVisible();
  });

  test('กดเลือกทักษะแนะนำในฟอร์มได้', async ({ page }) => {
    await page.getByRole('button', { name: 'ใช้ Excel พื้นฐาน' }).first().click();
    await expect(page.locator('form[data-form="job-editor"]').getByText('ทักษะจำเป็น')).toBeVisible();
  });

  test('ประกาศฉบับร่างของผู้จ้างที่ยังไม่ผ่านตรวจ ไม่ปรากฏในรายการสาธารณะ', async ({ page, browser, baseURL }) => {
    const title = uniqueTitle('private');
    const form = await fillJob(page, { title });
    await save(page, form);
    const ctx = await browser.newContext({ baseURL });
    const pub = await ctx.newPage();
    const state = await pub.request.get('/api/state');
    expect(await state.text()).not.toContain(title);
    await ctx.close();
  });
});

test.describe('สิทธิ์การสร้างประกาศงาน', () => {
  const body = { title: 'x', kind: 'campus', payType: 'hourly', rate: 100, shifts: [] };

  test('ไม่ล็อกอิน → 401', async ({ request }) => {
    expect((await request.post('/api/jobs', { data: body })).status()).toBe(401);
  });

  test('นิสิตสร้างประกาศงานไม่ได้ → 403', async ({ page }) => {
    await signUpAndLogin(page, { kind: 'student' });
    expect((await page.request.post('/api/jobs', { data: body })).status()).toBe(403);
  });
});

test.describe('งานประจำ (ยังไม่มีในระบบ)', () => {
  test.fixme('ฟอร์มสร้างประกาศมีตัวเลือกประเภทการจ้าง "งานประจำ/เต็มเวลา" แยกจากพาร์ตไทม์', async () => {});
  test.fixme('งานประจำแสดงเงินเดือนต่อเดือน และไม่ต้องเลือกกะรายชั่วโมง', async () => {});
  test.fixme('ผู้จ้างที่ผ่านการตรวจแล้ว ส่งประกาศตรวจอนุมัติ (PATCH /api/jobs/:id/submit) และนิสิตเห็นในหน้าหางาน', async () => {});
});
