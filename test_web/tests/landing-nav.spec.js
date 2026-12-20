const { test, expect } = require('@playwright/test');
const { signUpAndLogin, MOBILE_VIEWPORT, uniqueNuEmail, PASSWORD } = require('./helpers');

// ข้อ 1 (หน้าแรกผู้เยี่ยมชม) + Cross-cutting: Responsive 390×844, Navigation/hash routing, Role Guard
test.use({ viewport: MOBILE_VIEWPORT });

test.describe('1. หน้าแรกผู้เยี่ยมชม #landing', () => {
  test.beforeEach(async ({ page }) => {
    await page.goto('/#landing');
    await expect(page.getByText('ตัวอย่างประกาศงานใน HappiU')).toBeVisible();
  });

  test('แสดงหัวข้อ ปุ่มดูงาน/หาติวเตอร์ และการ์ดงานตัวอย่าง', async ({ page }) => {
    await expect(page.getByText('งานพาร์ตไทม์').first()).toBeVisible();
    await expect(page.locator('[data-route="jobs"]').first()).toBeVisible();
    await expect(page.locator('[data-route="tutors"]').first()).toBeVisible();
    expect(await page.locator('[data-action="detail"]').count()).toBeGreaterThan(0);
  });

  test('ตัวกรองการ์ดงาน: ทั้งหมด / ในมหาวิทยาลัย / รอบมหาวิทยาลัย / ออนไลน์ กดสลับได้', async ({ page }) => {
    const all = await page.locator('[data-action="detail"]').count();
    for (const kind of ['campus', 'near', 'online']) {
      await page.locator(`[data-action="landing-kind"][data-id="${kind}"]`).click();
      const n = await page.locator('[data-action="detail"]').count();
      expect(n).toBeLessThanOrEqual(all);
    }
    await page.locator('[data-action="landing-kind"][data-id="all"]').click();
    expect(await page.locator('[data-action="detail"]').count()).toBe(all);
  });

  test('กด "ดูงานที่เปิดรับ" ไปหน้าหางาน และ "หาติวเตอร์" ไปหน้าติวเตอร์', async ({ page }) => {
    await page.locator('[data-route="jobs"]').first().click();
    await expect(page).toHaveURL(/#jobs/);
    await page.goto('/#landing');
    await page.locator('[data-route="tutors"]').first().click();
    await expect(page).toHaveURL(/#tutors/);
  });

  test('กดการ์ดงานตัวอย่างเข้าหน้ารายละเอียด', async ({ page }) => {
    await page.locator('[data-action="detail"]').first().click();
    await expect(page).toHaveURL(/#detail\?job=/);
  });
});

test.describe('Navigation / hash routing (ผู้เยี่ยมชม)', () => {
  test('หน้าที่ต้องล็อกอิน (#applications, #work, #chat, #profile) ส่งไปหน้า login', async ({ page }) => {
    for (const route of ['applications', 'work', 'chat', 'profile']) {
      await page.goto(`/#${route}`);
      await expect(page.getByRole('heading', { name: /เข้าสู่ระบบ/ }), route).toBeVisible();
    }
  });

  test('route ที่ไม่มีอยู่ ไม่ทำให้หน้าล่ม และแสดงหน้าหลัก', async ({ page }) => {
    await page.goto('/#route-that-does-not-exist');
    await expect(page.locator('body')).not.toContainText(/undefined|TypeError/);
    await expect(page.locator('main')).toBeVisible();
  });

  test('ปุ่ม Back ของเบราว์เซอร์ย้อนกลับหน้าก่อนหน้าได้', async ({ page }) => {
    await page.goto('/#landing');
    await page.goto('/#tutors');
    await page.goBack();
    await expect(page).toHaveURL(/#landing/);
  });
});

test.describe('Bottom Tab Bar (มือถือ 390×844) — นิสิต', () => {
  test.beforeEach(async ({ page }) => {
    await signUpAndLogin(page, { kind: 'student' });
  });

  test('มีเมนูหลักของนิสิตครบ: หางาน/ตาราง/งานของฉัน/แชท/ฉัน', async ({ page }) => {
    for (const route of ['home', 'schedule', 'applications', 'chat', 'profile']) {
      await expect(page.locator(`nav [data-route="${route}"]`).first(), route).toBeAttached();
    }
  });

  // แถบนำทางมือถือใหม่ 6 แท็บ: หน้าแรก · หางาน · ตารางเรียน/งาน · รายได้ · สุขภาวะ · โปรไฟล์
  // (หน้าแรกของนิสิตบนมือถือซ่อนแถบนำทาง เพราะใช้เมนู 6 ช่องแทน จึงเริ่มทดสอบจากหน้าหางาน)
  test('กดแต่ละแท็บแล้วเปลี่ยน hash ตรงตามหน้า', async ({ page }) => {
    await page.goto('/#jobs');
    await expect(page.locator('#nav .nav-link:visible')).toHaveCount(6);
    for (const route of ['schedule', 'work', 'wellbeing', 'profile', 'jobs', 'home']) {
      await page.locator(`#nav .nav-link[data-route="${route}"]:visible`).click();
      await expect(page).toHaveURL(new RegExp(`#${route}`));
    }
  });

  test('ลำดับแท็บ: หน้าแรก → หางาน → ตารางเรียน/งาน → รายได้ → สุขภาวะ → โปรไฟล์', async ({ page }) => {
    await page.goto('/#jobs');
    const routes = await page.locator('#nav .nav-link:visible').evaluateAll((els) => els.map((e) => e.dataset.route));
    expect(routes).toEqual(['home', 'jobs', 'schedule', 'work', 'wellbeing', 'profile']);
  });

  test('หน้าแรกบนมือถือไม่มีแถบนำทางล่าง (ใช้เมนู 6 ช่องแทน)', async ({ page }) => {
    await page.goto('/#home');
    await expect(page.locator('.hm-grid')).toBeVisible();
    await expect(page.locator('#nav')).toBeHidden();
  });

  test('แชท/ใบสมัครไม่อยู่ในแถบนำทางมือถือ แต่เข้าได้ผ่านปุ่มแชทลอยและแท็บใบสมัคร', async ({ page }) => {
    await page.goto('/#jobs');
    await page.locator('.chat-fab').click();
    await expect(page.locator('.chat-pop.is-open')).toBeVisible();
    await page.locator('.chat-pop-all').click();
    await expect(page).toHaveURL(/#chat/);
    await page.goto('/#work');
    await page.locator('.phone-seg [data-route="applications"]').click();
    await expect(page).toHaveURL(/#applications/);
  });

  test('หน้ารอง (ติวเตอร์/เวลาทำงาน/แจ้งเรื่อง) เปิดผ่าน URL ได้ ไม่มีเมนูของตัวเองบนมือถือ', async ({ page }) => {
    for (const route of ['tutors', 'work', 'reports']) {
      await page.goto(`/#${route}`);
      await expect(page.locator('main')).toBeVisible();
    }
  });

  test('ไม่มีแถบเลื่อนแนวนอนเกินความกว้างจอ 390px ในหน้าหลักของนิสิต', async ({ page }) => {
    for (const route of ['home', 'schedule', 'applications', 'chat', 'profile']) {
      await page.goto(`/#${route}`);
      await page.waitForTimeout(300);
      const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
      expect(overflow, route).toBeLessThanOrEqual(1);
    }
  });
});

test.describe('Bottom Tab Bar — ผู้จ้าง', () => {
  test('เมนูหลักของผู้จ้าง: ประกาศ/ผู้สมัคร/แชท/เวลาทำงาน/โปรไฟล์ เปิดหน้าได้', async ({ page }) => {
    await signUpAndLogin(page, { kind: 'employer' });
    for (const route of ['home', 'applications', 'chat', 'work', 'profile']) {
      await page.goto(`/#${route}`);
      await expect(page.locator('main')).toBeVisible();
      await expect(page).toHaveURL(new RegExp(`#${route}`));
    }
  });
});

test.describe('Authorization / Role Guard ข้ามบทบาท', () => {
  test('ผู้จ้างเรียก API ของนิสิต → 403', async ({ page }) => {
    await signUpAndLogin(page, { kind: 'employer' });
    const calls = [
      page.request.post('/api/applications', { data: { jobId: 'demo-library-data' } }),
      page.request.patch('/api/applications/x/accept'),
      page.request.post('/api/work-sessions/check-in'),
      page.request.patch('/api/student/profile', { data: { skills: ['x'] } }),
      page.request.post('/api/reports', { data: { jobId: 'demo-library-data', detail: 'x' } }),
      page.request.post('/api/schedule/ai-parse', { data: { text: 'จันทร์ 09:00-10:00 ทดสอบ' } }),
    ];
    for (const res of await Promise.all(calls)) expect(res.status()).toBe(403);
  });

  test('นิสิตเรียก API ของผู้จ้าง → 403', async ({ page }) => {
    await signUpAndLogin(page, { kind: 'student' });
    const calls = [
      page.request.patch('/api/employer/profile', { data: { contact: 'x' } }),
      page.request.patch('/api/applications/x/offer'),
      page.request.patch('/api/applications/x/hiring'),
      page.request.patch('/api/work-sessions/x/approve'),
      page.request.patch('/api/work-sessions/x/pay'),
      page.request.patch('/api/reports/x/reply', { data: { reply: 'x' } }),
      page.request.post('/api/jobs', { data: { title: 'x' } }),
    ];
    for (const res of await Promise.all(calls)) expect(res.status()).toBe(403);
  });

  test('เข้าถึงทรัพยากรของคนอื่น (id ที่ไม่ใช่ของตน) ได้ 404/403 ไม่ใช่ข้อมูล', async ({ page }) => {
    await signUpAndLogin(page, { kind: 'employer' });
    for (const res of [
      await page.request.patch('/api/applications/not-mine/hiring', { data: { stage: 'interview' } }),
      await page.request.patch('/api/reports/not-mine/reply', { data: { reply: 'x' } }),
      await page.request.patch('/api/work-sessions/not-mine/approve'),
    ]) {
      expect([403, 404]).toContain(res.status());
    }
  });

  test('คุกกี้ session ของผู้ใช้หนึ่งใช้เข้าบัญชีอื่นไม่ได้: ล็อกเอาต์แล้ว API ที่ต้องล็อกอินได้ 401', async ({ page }) => {
    await signUpAndLogin(page, { kind: 'student' });
    await page.context().clearCookies();
    const res = await page.request.post('/api/applications', { data: { jobId: 'demo-library-data' } });
    expect(res.status()).toBe(401);
  });

  test('token ปลอม/เสียหายใน cookie → 401', async ({ browser, baseURL }) => {
    const ctx = await browser.newContext({ baseURL });
    await ctx.addCookies([{ name: 'happiu_session', value: 'forged.token.value', url: baseURL }]);
    const res = await (await ctx.newPage()).request.post('/api/applications', { data: { jobId: 'x' } });
    expect(res.status()).toBe(401);
    await ctx.close();
  });
});
