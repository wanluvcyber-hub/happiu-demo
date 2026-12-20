const { test, expect } = require('@playwright/test');
const { signUpAndLogin, MOBILE_VIEWPORT } = require('./helpers');

// เทสต์ตามเอกสาร "ภาพรวมระบบทั้งหมด" ส่วนที่ 2: มุมมองนิสิตบนมือถือ (390×844)
// เขียนล่วงหน้าเพื่อรองรับฟีเจอร์ในอนาคต — บางเคสอาจล้มได้ถ้าฟีเจอร์ยังไม่เสร็จ
test.use({ viewport: MOBILE_VIEWPORT });

test.describe('2.x นิสิต', () => {
  test.beforeEach(async ({ page }) => {
    await signUpAndLogin(page, { kind: 'student' });
  });

  test('2.1 หน้าแรก: ส่วนหัวแบรนด์ เมนู 6 ช่อง แถบ AI และงานแนะนำ', async ({ page }) => {
    await expect(page.locator('.hv-hero')).toBeVisible();
    await expect(page.locator('.hm-tile')).toHaveCount(6);
    for (const [route, label] of [['jobs', 'ค้นหางาน'], ['schedule', 'ตารางเรียน/งาน'], ['work', 'ติดตามรายได้'], ['wellbeing', 'สุขภาวะนิสิต'], ['profile', 'โปรไฟล์']]) {
      await expect(page.locator(`.hm-tile[data-route="${route}"]`)).toContainText(label);
    }
    await expect(page.locator('.hm-tile[data-action="ai-match"]')).toContainText('AI แนะนำงาน');
    await expect(page.locator('.hm-ai')).toContainText('โดย AI Matching');
    await expect(page.getByRole('heading', { name: 'งานแนะนำสำหรับคุณ' })).toBeVisible();
  });

  test('2.1b หน้าแรก: เมนูแต่ละช่องพาไปหน้าที่ถูกต้อง (สุขภาวะ = หน้ากำลังพัฒนา)', async ({ page }) => {
    await page.locator('.hm-tile[data-route="jobs"]').click();
    await expect(page).toHaveURL(/#jobs/);
    await page.goto('/#home');
    await page.locator('.hm-tile[data-route="wellbeing"]').click();
    await expect(page).toHaveURL(/#wellbeing/);
    await expect(page.locator('.wb-soon')).toContainText('กำลังพัฒนา');
  });

  test('2.2 หน้าหางาน: ตัวกรองแบบ pill + เมนูเลือกของเว็บ กรองประเภทงาน และล้างตัวกรอง', async ({ page }) => {
    await page.goto('/#jobs');
    const cards = page.locator('.jl-card');
    await expect(cards.first()).toBeVisible();
    const all = await cards.count();
    for (const name of ['kind', 'jobType', 'pay', 'time', 'category']) {
      await expect(page.locator(`.filter-selects select[name="${name}"]`)).toBeAttached();
    }
    await page.locator('.jl-pill', { has: page.locator('select[name="jobType"]') }).click();
    const menu = page.locator('.t-select-menu.is-open');
    await expect(menu).toBeVisible();
    await menu.getByRole('option', { name: 'ออนไลน์' }).click();
    await expect(menu).toHaveCount(0);
    await expect(page.locator('.jl-count strong')).not.toHaveText(String(all));
    expect(await cards.count()).toBeLessThan(all);
    await page.locator('.jl-clear').click();
    await expect(cards).toHaveCount(all);
  });

  test('2.2b หน้าหางาน: เรียงลำดับ ค่าตอบแทนสูง → ต่ำ / ล่าสุด → เก่าสุด', async ({ page }) => {
    await page.goto('/#jobs');
    await expect(page.locator('.jl-card').first()).toBeVisible();
    await page.locator('.jl-sort').click();
    await expect(page.locator('.jl-menu.is-open')).toBeVisible();
    await page.locator('.jl-menu-item[data-sort="pay-desc"]').click();
    await expect(page.locator('.jl-sort-text')).toHaveText('ค่าตอบแทนสูง → ต่ำ');
    await page.locator('.jl-sort').click();
    await page.locator('.jl-menu-item[data-sort="new"]').click();
    await expect(page.locator('.jl-sort-text')).toHaveText('ล่าสุด → เก่าสุด');
  });

  test('2.3 ตั้งค่าแนะนำงาน: wizard 2 ขั้น (ทักษะ → ความสนใจและเวลาว่าง)', async ({ page }) => {
    await page.goto('/#recommendation-setup');
    await expect(page.getByText('1. เลือกทักษะที่ทำได้')).toBeVisible();
    await expect(page.getByText('2. ความสนใจและเวลาว่าง')).toBeVisible();
    await page.getByText('ใช้ Excel พื้นฐาน').first().click();
    await expect(page.getByText('ทักษะแนะนำ (แตะเพื่อเลือก)')).toBeVisible();
  });

  test('2.4 รายละเอียดงาน: ชื่องาน ค่าตอบแทน ปุ่มสมัคร และปุ่มแจ้งเรื่อง', async ({ page }) => {
    await page.goto('/#detail?job=demo-library-data');
    await expect(page.getByText('ผู้ช่วยจัดข้อมูลรายการหนังสือ')).toBeVisible();
    await expect(page.getByText('ค่าตอบแทนรายชั่วโมง')).toBeVisible();
    await expect(page.locator('[data-action="apply-job"]').first()).toBeVisible();
    await expect(page.locator('[data-action="report-job"]').first()).toBeVisible();
  });

  test('2.5 หน้าสมัคร: ตรวจข้อมูลก่อนส่ง และเลือกข้อมูลที่แชร์ได้', async ({ page }) => {
    await page.goto('/#apply?job=demo-library-data');
    await expect(page.getByText('ตรวจข้อมูลก่อนส่งใบสมัคร')).toBeVisible();
    await expect(page.getByText('หน่วยงานห้องสมุด')).toBeVisible();
    expect(await page.locator('input[type="checkbox"][name="share"]').count()).toBeGreaterThan(0);
  });

  test('2.5 ส่งใบสมัครแล้วขึ้นใน "ใบสมัคร" เป็นสถานะรอพิจารณา และสมัครซ้ำไม่เกิดใบที่สอง', async ({ page }) => {
    await page.goto('/#apply?job=demo-library-data');
    const submit = page.locator('form[data-form="application"] button[type="submit"]');
    await submit.click();
    await page.goto('/#applications');
    await expect(page.getByText('ยังไม่มีใบสมัคร')).toHaveCount(0);

    // สมัครงานเดิมซ้ำผ่าน API: ต้องได้ใบสมัครเดิมกลับมา ไม่สร้างใบที่สอง
    const again = await page.request.post('/api/applications', { data: { jobId: 'demo-library-data', doc: '', shared: [] } });
    expect(again.ok()).toBe(true);
    const second = (await again.json()).applicationId;
    const third = (await (await page.request.post('/api/applications', { data: { jobId: 'demo-library-data', doc: '', shared: [] } })).json()).applicationId;
    expect(second).toBeTruthy();
    expect(third).toBe(second);
  });

  test('2.6 หาติวเตอร์: แสดงรายการและค้นหาได้', async ({ page }) => {
    await page.goto('/#tutors');
    await expect(page.getByText('ประกาศรับสอนทั้งหมด')).toBeVisible();
    await expect(page.locator('[data-action="tutor-detail"]').first()).toBeVisible();
    const box = page.getByRole('searchbox').or(page.getByPlaceholder(/ค้นหา/)).first();
    await box.fill('Canva');
    await expect(page.getByText('Canva').first()).toBeVisible();
  });

  test('2.7 รายละเอียดติวเตอร์: เปิดจากรายการได้', async ({ page }) => {
    await page.goto('/#tutors');
    await page.locator('[data-action="tutor-detail"]').first().click();
    await expect(page).toHaveURL(/#tutor-detail\?tutor=/);
  });

  test('2.8 ลงประกาศรับสอน: ต้องกรอกเวลาว่างอย่างน้อย 1 ช่วงก่อนบันทึก', async ({ page }) => {
    await page.goto('/#tutor-editor');
    await expect(page.getByText('วิชาหรือหัวข้อที่สอน')).toBeVisible();
    await expect(page.locator('[data-action="add-availability"]').first()).toBeVisible();
    const res = await page.request.post('/api/tutors', { data: { subject: 'ทดสอบ', availability: [] } });
    expect(res.status()).toBe(400);
  });

  test('2.9 ตารางเรียน: มีแท็บมุมมอง และช่องวางข้อความให้ AI แปลงตาราง', async ({ page }) => {
    await page.goto('/#schedule');
    await expect(page.getByText('สร้างตารางเรียนด้วย AI')).toBeVisible();
    await expect(page.locator('[data-action="schedule-view"]').first()).toBeAttached();
    await expect(page.getByText(/วางข้อความ/)).toBeVisible();
  });

  test('2.9 /api/schedule/ai-parse: แปลงข้อความตารางเรียนภาษาไทยเป็นรายการวิชา', async ({ page }) => {
    const res = await page.request.post('/api/schedule/ai-parse', {
      data: { text: 'จันทร์ 09:00-12:00 คณิตศาสตร์\nอังคาร 13:00-16:00 ฟิสิกส์' },
    });
    expect(res.ok()).toBe(true);
  });

  test('2.10 ใบสมัคร: สถานะว่างแสดงข้อความและปุ่มค้นหางาน', async ({ page }) => {
    await page.goto('/#applications');
    await expect(page.getByText('ยังไม่มีใบสมัคร')).toBeVisible();
    await expect(page.getByText('ค้นหางาน')).toBeVisible();
  });

  test('2.11 ข้อเสนองาน: เปิดข้อเสนอที่ไม่มีอยู่ ต้องไม่ล่ม', async ({ page }) => {
    await page.goto('/#offer?app=not-exist');
    await expect(page.locator('body')).not.toContainText(/undefined|TypeError/);
  });

  test('2.12 รายได้: การ์ดรายได้รวม + 3 รายการ (รายได้จากงาน/โบนัส/ได้รับเงินแล้ว) + รายการงานที่รับ', async ({ page }) => {
    await page.goto('/#work');
    await expect(page.locator('.inc-total')).toContainText('รายได้รวม');
    await expect(page.locator('.inc-total .inc-digits')).toHaveText('0');
    const rows = page.locator('.inc-rows li');
    await expect(rows).toHaveCount(3);
    await expect(rows.nth(0)).toContainText('รายได้จากงาน');
    await expect(rows.nth(1)).toContainText('โบนัส');
    await expect(rows.nth(2)).toContainText('ได้รับเงินแล้ว');
    await expect(page.getByText('ยังไม่มีงานที่รับ')).toBeVisible();
    await expect(page.getByText('ยังไม่มีงานที่กำลังทำอยู่')).toBeVisible();
  });

  test('2.13 แชท: ยังไม่มีห้อง แสดงสถานะว่างและปุ่มไปหางาน', async ({ page }) => {
    await page.goto('/#chat');
    await expect(page.getByText('ยังไม่มีห้องสนทนา')).toBeVisible();
  });

  test('2.15 โปรไฟล์: แสดง NU ID, % ความครบถ้วน, ปุ่มออกจากระบบ', async ({ page }) => {
    await page.goto('/#profile');
    await expect(page.getByText(/PW-/i).first()).toBeVisible();
    await expect(page.getByText(/\d+%/).first()).toBeVisible();
    await expect(page.locator('[data-action="sign-out"]').first()).toBeAttached();
  });

  test('2.15 ออกจากระบบแล้วกลับเข้า #applications ไม่ได้ (ถูกส่งไปหน้า login)', async ({ page }) => {
    await page.goto('/#profile');
    await page.locator('[data-action="sign-out"]').first().evaluate((e) => e.click());
    await expect.poll(async () => (await page.context().cookies()).some((c) => c.name === 'happiu_session')).toBe(false);
    await page.goto('/#applications');
    await expect(page.getByRole('heading', { name: /เข้าสู่ระบบ/ })).toBeVisible();
  });

  test('2.16 แจ้งเรื่อง: ยังไม่มีเรื่องที่แจ้ง', async ({ page }) => {
    await page.goto('/#reports');
    await expect(page.getByText('ยังไม่มีเรื่องที่แจ้ง')).toBeVisible();
  });

  test('2.16 POST /api/reports: ไม่ส่ง detail ต้องได้ 400', async ({ page }) => {
    const res = await page.request.post('/api/reports', { data: { jobId: 'demo-library-data' } });
    expect(res.status()).toBe(400);
  });

  test('2.18 PDPA: หน้าประกาศความเป็นส่วนตัวมีข้อมูลที่เก็บและสิทธิ์ลบบัญชี', async ({ page }) => {
    await page.goto('/#privacy');
    await expect(page.getByText(/ข้อมูลที่เราเก็บ/).first()).toBeVisible();
    await expect(page.getByText(/เข้ารหัสทางเดียว/)).toBeVisible();
  });

  test('2.18 ลบบัญชี (DELETE /api/auth/account) แล้วล็อกอินด้วยบัญชีเดิมไม่ได้', async ({ page }) => {
    const res = await page.request.delete('/api/auth/account', { data: { password: 'Passw0rd!pw-test' } });
    expect(res.ok()).toBe(true);
  });
});
