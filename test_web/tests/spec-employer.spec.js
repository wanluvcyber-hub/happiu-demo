const { test, expect } = require('@playwright/test');
const { signUpAndLogin, MOBILE_VIEWPORT } = require('./helpers');

// เทสต์ตามเอกสาร ส่วนที่ 3: มุมมองผู้จ้างบนมือถือ (อีเมล @nu.ac.th)
test.use({ viewport: MOBILE_VIEWPORT });

test.describe('3.x ผู้จ้าง', () => {
  test.beforeEach(async ({ page }) => {
    await signUpAndLogin(page, { kind: 'employer' });
  });

  test('3.1 หน้าแรกผู้จ้าง: การ์ดสรุป ผู้สมัครรอพิจารณา/ชั่วโมงรอรับรอง/ยอดรอจ่าย', async ({ page }) => {
    await expect(page.getByRole('heading', { name: 'ประกาศของฉัน' })).toBeVisible();
    await expect(page.getByText('ผู้สมัครรอพิจารณา')).toBeVisible();
    await expect(page.getByText('ชั่วโมงรอรับรอง')).toBeVisible();
    await expect(page.getByText('ยอดรอจ่ายค่าจ้าง')).toBeVisible();
  });

  test('3.1 ผู้จ้างใหม่ มีสถานะ "รอตรวจ" จากเจ้าหน้าที่มหาวิทยาลัย', async ({ page }) => {
    await page.goto('/#profile');
    await expect(page.getByText('รอตรวจ')).toBeVisible();
    await expect(page.getByText(/รอเจ้าหน้าที่มหาวิทยาลัยตรวจสอบ/)).toBeVisible();
  });

  test('3.2 สร้างประกาศ: ฟอร์มมีชื่องาน ประเภท หมวด สถานที่ และเพิ่ม/ลบกะได้', async ({ page }) => {
    await page.goto('/#editor');
    await expect(page.getByText('สร้างประกาศ')).toBeVisible();
    await expect(page.getByText('ชื่องาน')).toBeVisible();
    const rows = page.locator('[data-action="remove-shift-row"]');
    const before = await rows.count();
    await page.locator('[data-action="add-shift-row"]').first().click();
    await expect(rows).toHaveCount(before + 1);
    await rows.last().click();
    await expect(rows).toHaveCount(before);
  });

  test('3.2 POST /api/jobs: ผู้จ้างที่ยังไม่ผ่านตรวจ สร้างประกาศแล้วไม่ปรากฏในรายการสาธารณะ', async ({ page, browser, baseURL }) => {
    const res = await page.request.post('/api/jobs', {
      data: { id: 'job-pw-test', title: 'งานทดสอบอัตโนมัติ', kind: 'campus', payType: 'hourly', rate: 100, shifts: [] },
    });
    expect([200, 201, 400]).toContain(res.status());
    const ctx = await browser.newContext({ baseURL });
    const pub = await (await ctx.newPage()).request.get('/api/state');
    expect(JSON.stringify(await pub.json())).not.toContain('งานทดสอบอัตโนมัติ');
    await ctx.close();
  });

  test('3.3 ผู้สมัคร: ยังไม่มีผู้สมัคร แสดงข้อความว่าง', async ({ page }) => {
    await page.goto('/#applications');
    await expect(page.getByText('ยังไม่มีผู้สมัคร')).toBeVisible();
  });

  test('3.4 แชท: ยังไม่มีห้องสนทนา', async ({ page }) => {
    await page.goto('/#chat');
    await expect(page.getByText('ยังไม่มีห้องสนทนา')).toBeVisible();
  });

  test('3.6 รับรองชั่วโมง: ยังไม่มีนิสิตที่รับเข้าทำงาน', async ({ page }) => {
    await page.goto('/#work');
    await expect(page.getByText('ยังไม่มีนิสิตที่รับเข้าทำงาน')).toBeVisible();
  });

  test('3.7 โปรไฟล์ผู้จ้าง: แก้ผู้ติดต่อแล้วบันทึกได้ (PATCH /api/employer/profile)', async ({ page }) => {
    const res = await page.request.patch('/api/employer/profile', { data: { contact: '081-000-0000', document: '' } });
    expect(res.ok()).toBe(true);
    const state = await (await page.request.get('/api/state')).text();
    expect(state).toContain('081-000-0000');
  });

  test('3.8 ชี้แจงเรื่องร้องเรียน: ยังไม่มีเรื่องที่ต้องชี้แจง', async ({ page }) => {
    await page.goto('/#reports');
    await expect(page.getByText('ยังไม่มีเรื่องที่ต้องชี้แจง')).toBeVisible();
  });

  test('ผู้จ้างเรียก API ของนิสิตไม่ได้ (requireRole student) ได้ 403', async ({ page }) => {
    const res = await page.request.post('/api/applications', { data: { jobId: 'demo-library-data' } });
    expect([401, 403, 404]).toContain(res.status());
  });
});
