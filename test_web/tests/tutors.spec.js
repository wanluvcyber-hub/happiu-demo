const { test, expect } = require('@playwright/test');
const { signUpAndLogin } = require('./helpers');

// เทสต์ "หาติวเตอร์" และ "จ้างติวเตอร์" (ส่งคำขอติดต่อ/รีวิว/ลงประกาศรับสอน)
// ข้อมูลที่สร้างมีคำว่า PW ในชื่อวิชา เพื่อแยกออกจากข้อมูลตัวอย่าง
const uniqueSubject = (tag) => `วิชาทดสอบ PW ${tag} ${Date.now()}`;

// สร้างประกาศรับสอนผ่านหน้าเว็บ (ต้องล็อกอินเป็นนิสิตก่อน) คืนค่า tutor id
async function createTutorViaUi(page, { subject, rate = '250', day = 1, start = '18:00', end = '20:00' } = {}) {
  await page.goto('/#tutor-editor');
  const form = page.locator('form[data-form="tutor-editor"]');
  await form.locator('input[name="subject"]').fill(subject);
  await form.locator('select[name="category"]').selectOption({ index: 1 });
  await form.locator('input[name="rate"]').fill(rate);
  await form.locator('textarea[name="experience"]').fill('ติวมา 2 ปี สอนเข้าใจง่าย');
  await form.locator('select[name="availableDay"]').selectOption({ index: day });
  await form.locator('select[name="availableStart"]').selectOption(start);
  await form.locator('select[name="availableEnd"]').selectOption(end);
  await form.locator('[data-action="add-availability"]').click();
  await form.locator('button[type="submit"]').click();
  await expect(page).toHaveURL(/#tutor-detail\?tutor=/);
  return page.url().split('tutor=')[1];
}

test.describe('หาติวเตอร์ (ผู้เรียน/บุคคลทั่วไป)', () => {
  test.beforeEach(async ({ page }) => {
    await page.goto('/#tutors');
    await expect(page.getByText('ประกาศรับสอนทั้งหมด')).toBeVisible();
  });

  test('หน้ารวมแสดงรายการติวเตอร์ และตัวเลขจำนวนตรงกับการ์ดที่เห็น', async ({ page }) => {
    const cards = page.locator('[data-action="tutor-detail"]');
    const count = await cards.count();
    expect(count).toBeGreaterThan(0);
    await expect(page.getByText(new RegExp(`${count} รายการ`))).toBeVisible();
  });

  test('การ์ดติวเตอร์แสดงวิชา ราคา รูปแบบ เวลาว่าง และคะแนน', async ({ page }) => {
    const card = page.locator('article, li, .card').filter({ has: page.locator('[data-action="tutor-detail"]') }).first();
    await expect(card).toContainText(/บาท\s*\/\s*ชม\./);
    await expect(card).toContainText(/ออนไลน์|พบตัว|ในมอ/);
    await expect(card).toContainText(/\d{2}:\d{2}/);
  });

  test('ค้นหาด้วยชื่อวิชา: ผลที่ได้มีคำค้น และจำนวนลดลง', async ({ page }) => {
    const before = await page.locator('[data-action="tutor-detail"]').count();
    await page.locator('input[name="q"]').fill('Canva');
    await page.getByRole('button', { name: 'ค้นหาติวเตอร์' }).click();
    const cards = page.locator('[data-action="tutor-detail"]');
    await expect(cards.first()).toBeVisible();
    const after = await cards.count();
    expect(after).toBeGreaterThan(0);
    expect(after).toBeLessThan(before);
    await expect(page.getByText('ออกแบบสไลด์ด้วย Canva').first()).toBeVisible();
  });

  test('ค้นหาด้วยคำที่ไม่มีอยู่จริง: ไม่พบรายการ', async ({ page }) => {
    await page.locator('input[name="q"]').fill('zzzz-ไม่มีวิชานี้-9999');
    await page.getByRole('button', { name: 'ค้นหาติวเตอร์' }).click();
    await expect(page.locator('[data-action="tutor-detail"]')).toHaveCount(0);
  });

  test('กรองด้วยราคาสูงสุด: ทุกการ์ดต้องไม่เกินราคาที่ตั้ง', async ({ page }) => {
    await page.locator('summary', { hasText: 'ตัวกรองเพิ่มเติม' }).click();
    await page.locator('input[name="max"]').fill('150');
    await page.getByRole('button', { name: 'ค้นหาติวเตอร์' }).click();
    const prices = await page.locator('main').evaluate((m) =>
      [...m.innerText.matchAll(/(\d+)\s*บาท\s*\/\s*ชม\./g)].map((x) => Number(x[1])));
    for (const p of prices) expect(p).toBeLessThanOrEqual(150);
  });

  test('กรองตามหมวดวิชา: ได้เฉพาะหมวดที่เลือก', async ({ page }) => {
    await page.locator('summary', { hasText: 'ตัวกรองเพิ่มเติม' }).click();
    await page.locator('select[name="category"]').selectOption({ label: 'ศิลปะและการออกแบบ' });
    await page.getByRole('button', { name: 'ค้นหาติวเตอร์' }).click();
    const cards = page.locator('[data-action="tutor-detail"]');
    await expect(cards.first()).toBeVisible();
    await expect(page.getByText('ออกแบบสไลด์ด้วย Canva').first()).toBeVisible();
  });

  test('กรองตามรูปแบบการสอน "ออนไลน์"', async ({ page }) => {
    await page.locator('summary', { hasText: 'ตัวกรองเพิ่มเติม' }).click();
    await page.locator('select[name="format"]').selectOption({ label: 'ออนไลน์' });
    await page.getByRole('button', { name: 'ค้นหาติวเตอร์' }).click();
    await expect(page.locator('[data-action="tutor-detail"]').first()).toBeVisible();
  });

  test('กด "ดูโปรไฟล์" เข้าหน้ารายละเอียด: มีรายละเอียดการสอน ฟอร์มติดต่อ และฟอร์มรีวิว', async ({ page }) => {
    await page.locator('[data-action="tutor-detail"]').first().click();
    await expect(page).toHaveURL(/#tutor-detail\?tutor=/);
    for (const label of ['รายละเอียดการสอน', 'หมวดวิชา', 'ระดับผู้เรียน', 'ราคา', 'วันและเวลาว่าง', 'ขอติดต่อติวเตอร์']) {
      await expect(page.getByText(label).first()).toBeVisible();
    }
    await expect(page.locator('form[data-form="tutor-contact"]')).toBeVisible();
    await expect(page.locator('form[data-form="tutor-review"]')).toBeAttached();
  });

  test('เปิดรายละเอียดติวเตอร์ที่ไม่มีอยู่ ต้องไม่ล่ม', async ({ page }) => {
    await page.goto('/#tutor-detail?tutor=not-exist');
    await expect(page.locator('body')).not.toContainText(/undefined|TypeError/);
  });
});

test.describe('จ้างติวเตอร์: ส่งคำขอติดต่อและรีวิว', () => {
  let tutorId;

  // นิสิตคนหนึ่งลงประกาศรับสอน แล้วทดสอบฝั่งผู้เรียนด้วยเบราว์เซอร์/คำขอแบบไม่ล็อกอิน
  test.beforeAll(async ({ browser, baseURL }) => {
    const ctx = await browser.newContext({ baseURL });
    const page = await ctx.newPage();
    await signUpAndLogin(page, { kind: 'student', name: 'ติวเตอร์ทดสอบ' });
    tutorId = await createTutorViaUi(page, { subject: uniqueSubject('hire') });
    await ctx.close();
  });

  test('ฟอร์มติดต่อ: ไม่กรอกอะไรแล้วกดส่ง ฟอร์มไม่ผ่าน validation', async ({ page }) => {
    await page.goto(`/#tutor-detail?tutor=${tutorId}`);
    const form = page.locator('form[data-form="tutor-contact"]');
    await form.locator('button[type="submit"]').click();
    expect(await form.evaluate((f) => f.checkValidity())).toBe(false);
  });

  test('ฟอร์มติดต่อ: กรอกครบพร้อมเลือกช่วงเวลา แล้วส่งสำเร็จ (ได้ 2xx)', async ({ page }) => {
    await page.goto(`/#tutor-detail?tutor=${tutorId}`);
    const form = page.locator('form[data-form="tutor-contact"]');
    await form.locator('input[name="name"]').fill('ผู้เรียนทดสอบ');
    await form.locator('input[name="contact"]').fill('line:pw-learner');
    await form.locator('select[name="availableDay"]').selectOption({ index: 1 });
    await form.locator('select[name="availableStart"]').selectOption('18:00');
    await form.locator('select[name="availableEnd"]').selectOption('19:00');
    await form.locator('[data-action="add-availability"]').click();
    await form.locator('textarea[name="message"]').fill('อยากเรียนปูพื้นฐาน สัปดาห์ละ 1 ครั้ง');
    const [res] = await Promise.all([
      page.waitForResponse((r) => r.url().includes(`/api/tutors/${tutorId}/requests`)),
      form.locator('button[type="submit"]').click(),
    ]);
    expect(res.ok()).toBe(true);
  });

  test('API ส่งคำขอติดต่อ: ข้อมูลครบ ส่งได้โดยไม่ต้องล็อกอิน', async ({ request }) => {
    const res = await request.post(`/api/tutors/${tutorId}/requests`, {
      data: { name: 'ผู้เรียน API', contact: 'api@nu.ac.th', message: 'สนใจเรียนครับ' },
    });
    expect(res.ok()).toBe(true);
  });

  test('API ส่งคำขอติดต่อ: ขาดชื่อ/ช่องทางติดต่อ/ข้อความ → 400', async ({ request }) => {
    for (const data of [
      { contact: 'x', message: 'y' },
      { name: 'x', message: 'y' },
      { name: 'x', contact: 'y' },
    ]) {
      const res = await request.post(`/api/tutors/${tutorId}/requests`, { data });
      expect(res.status()).toBe(400);
    }
  });

  test('API ส่งคำขอไปยังติวเตอร์ที่ไม่มีอยู่ → 404', async ({ request }) => {
    const res = await request.post('/api/tutors/not-exist/requests', { data: { name: 'x', contact: 'y', message: 'z' } });
    expect(res.status()).toBe(404);
  });

  test('API รีวิว: ให้ 5 ดาวพร้อมความเห็น แล้วคะแนนปรากฏในหน้ารายละเอียด', async ({ request, page }) => {
    const res = await request.post(`/api/tutors/${tutorId}/reviews`, {
      data: { reviewerName: 'ผู้รีวิวทดสอบ', rating: 5, comment: 'สอนเข้าใจง่ายมาก' },
    });
    expect(res.ok()).toBe(true);
    await page.goto(`/#tutor-detail?tutor=${tutorId}`);
    await expect(page.getByText('สอนเข้าใจง่ายมาก')).toBeVisible();
    await expect(page.getByText(/5\.0/).first()).toBeVisible();
  });

  test('API รีวิว: คะแนนนอกช่วง 1–5 (0, 6) ต้องถูกปฏิเสธ 400', async ({ request }) => {
    for (const rating of [0, 6, -1]) {
      const res = await request.post(`/api/tutors/${tutorId}/reviews`, {
        data: { reviewerName: 'ทดสอบ', rating, comment: 'ทดสอบ' },
      });
      expect(res.status()).toBe(400);
    }
  });

  test('ติวเตอร์ที่ลงใหม่ ค้นหาเจอจากหน้ารวมด้วยชื่อวิชา', async ({ page }) => {
    await page.goto('/#tutors');
    await page.locator('input[name="q"]').fill('วิชาทดสอบ PW hire');
    await page.getByRole('button', { name: 'ค้นหาติวเตอร์' }).click();
    await expect(page.locator('[data-action="tutor-detail"]').first()).toBeVisible();
  });
});

test.describe('ลงประกาศรับสอน (ฝั่งติวเตอร์)', () => {
  test('ผู้ไม่ได้ล็อกอินเข้า #tutor-editor ไม่ได้ (ถูกส่งไปหน้า login)', async ({ page }) => {
    await page.goto('/#tutor-editor');
    await expect(page.getByRole('heading', { name: /เข้าสู่ระบบ/ })).toBeVisible();
  });

  test('POST /api/tutors โดยไม่ล็อกอิน → 401', async ({ request }) => {
    const res = await request.post('/api/tutors', { data: { subject: 'x', availability: 'จันทร์ 18:00–20:00' } });
    expect(res.status()).toBe(401);
  });

  test.describe('เมื่อล็อกอินเป็นนิสิต', () => {
    test.beforeEach(async ({ page }) => {
      await signUpAndLogin(page, { kind: 'student', name: 'ติวเตอร์ใหม่' });
    });

    test('ไม่เลือกช่วงเวลาว่าง บันทึกไม่ได้ และแจ้งให้เลือกอย่างน้อย 1 ช่วง', async ({ page }) => {
      await page.goto('/#tutor-editor');
      const form = page.locator('form[data-form="tutor-editor"]');
      await form.locator('input[name="subject"]').fill(uniqueSubject('noslot'));
      await form.locator('select[name="category"]').selectOption({ index: 1 });
      await form.locator('input[name="rate"]').fill('200');
      await form.locator('textarea[name="experience"]').fill('ประสบการณ์ทดสอบ');
      await form.locator('button[type="submit"]').click();
      await expect(page.getByText('กรุณาเลือกวันและช่วงเวลาว่างอย่างน้อย 1 ช่วงเวลา')).toBeVisible();
      await expect(page).toHaveURL(/#tutor-editor/);
    });

    test('กรอกครบแล้วบันทึก: ไปหน้ารายละเอียด เห็นป้าย "ประกาศรับสอนของคุณ"', async ({ page }) => {
      const subject = uniqueSubject('own');
      await createTutorViaUi(page, { subject, rate: '320' });
      await expect(page.getByText('ประกาศรับสอนของคุณ')).toBeVisible();
      await expect(page.getByText(subject)).toBeVisible();
      await expect(page.getByText(/320\s*บาท/).first()).toBeVisible();
    });

    test('แก้ไขราคาประกาศของตัวเองได้ (POST พร้อม id เดิม)', async ({ page }) => {
      const id = await createTutorViaUi(page, { subject: uniqueSubject('edit'), rate: '200' });
      const res = await page.request.post('/api/tutors', {
        data: { id, subject: uniqueSubject('edit2'), level: 'มัธยมศึกษา', rate: 450, format: 'online',
          experience: 'แก้ไขแล้ว', availability: 'อังคาร 17:00–19:00', category: 'math' },
      });
      expect(res.ok()).toBe(true);
      await page.goto(`/#tutor-detail?tutor=${id}`);
      await page.reload(); // ให้หน้าดึงข้อมูลล่าสุดจากเซิร์ฟเวอร์
      await expect(page.getByText(/450\s*บาท/).first()).toBeVisible();
    });

    test('นิสิตคนอื่นแก้ประกาศของเราไม่ได้', async ({ page, browser, baseURL }) => {
      const id = await createTutorViaUi(page, { subject: uniqueSubject('owner'), rate: '200' });
      const ctx = await browser.newContext({ baseURL });
      const other = await ctx.newPage();
      await signUpAndLogin(other, { kind: 'student', name: 'นิสิตคนอื่น' });
      const res = await other.request.post('/api/tutors', {
        data: { id, subject: 'ยึดประกาศ', level: 'มัธยมศึกษา', rate: 1, format: 'online',
          experience: 'x', availability: 'จันทร์ 18:00–20:00', category: 'math' },
      });
      expect([403, 404]).toContain(res.status());
      await ctx.close();
    });

    test('ผู้จ้าง (employer) ลงประกาศรับสอนไม่ได้ (เฉพาะนิสิต)', async ({ browser, baseURL }) => {
      const ctx = await browser.newContext({ baseURL });
      const emp = await ctx.newPage();
      await signUpAndLogin(emp, { kind: 'employer' });
      const res = await emp.request.post('/api/tutors', {
        data: { subject: 'x', level: 'มัธยมศึกษา', rate: 100, format: 'online', experience: 'x',
          availability: 'จันทร์ 18:00–20:00', category: 'math' },
      });
      expect(res.status()).toBe(403);
      await ctx.close();
    });
  });
});
