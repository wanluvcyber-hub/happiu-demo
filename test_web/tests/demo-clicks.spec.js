const { test, expect } = require('@playwright/test');

// เทสต์เดโม: รันแบบเห็นหน้าจอ (headed) ช้าๆ พร้อมวงแหวนแสดงตำแหน่งที่คลิก
// และป้ายบอกขั้นตอน ใช้ดูว่า Playwright กดอะไรบ้าง
// รันด้วย: npm run demo
test.use({
  headless: false,
  viewport: { width: 1280, height: 800 },
  launchOptions: { slowMo: 800 },
});

test.beforeEach(async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== 'desktop', 'เดโมรันเฉพาะ desktop');

  // วงแหวนตำแหน่งคลิก + ไฮไลต์ช่องที่พิมพ์ + ป้ายขั้นตอน
  await page.addInitScript(() => {
    const css = `
      .pw-ring{position:fixed;width:36px;height:36px;margin:-18px 0 0 -18px;border:4px solid #ef4444;
        border-radius:50%;pointer-events:none;z-index:2147483647;animation:pw-pop .9s ease-out forwards}
      @keyframes pw-pop{from{transform:scale(.3);opacity:1}to{transform:scale(1.8);opacity:0}}
      .pw-label{position:fixed;left:50%;top:12px;transform:translateX(-50%);background:#111;color:#fff;
        font:600 16px sans-serif;padding:8px 16px;border-radius:999px;z-index:2147483647;pointer-events:none}
      input:focus,select:focus{outline:3px solid #f97316 !important}`;
    const init = () => {
      const s = document.createElement('style'); s.textContent = css; document.documentElement.appendChild(s);
    };
    document.addEventListener('DOMContentLoaded', init);
    window.addEventListener('mousedown', (e) => {
      const r = document.createElement('div');
      r.className = 'pw-ring'; r.style.left = e.clientX + 'px'; r.style.top = e.clientY + 'px';
      document.documentElement.appendChild(r); setTimeout(() => r.remove(), 900);
    }, true);
    window.__pwStep = (text) => {
      document.querySelectorAll('.pw-label').forEach((n) => n.remove());
      const l = document.createElement('div'); l.className = 'pw-label'; l.textContent = text;
      document.documentElement.appendChild(l);
    };
  });
});

const step = (page, text) => page.evaluate((t) => window.__pwStep && window.__pwStep(t), text);

test('เดโม: สลับแท็บเข้าสู่ระบบ ↔ สร้างบัญชีใหม่ และกรอกฟอร์ม', async ({ page }) => {
  await page.goto('/#login');
  await expect(page.getByRole('heading', { name: 'เข้าสู่ระบบ HappiU' })).toBeVisible();

  await step(page, '1) กดแท็บ "สร้างบัญชีใหม่"');
  await page.getByRole('button', { name: 'สร้างบัญชีใหม่' }).click();
  const form = page.locator('form[data-form="unified-register"]');
  await expect(form).toBeVisible();

  await step(page, '2) กดเลือก "ฉันเป็นผู้จ้าง" แล้วกลับมาเป็นนิสิต');
  await page.getByText('ฉันเป็นผู้จ้าง').first().click();
  await page.getByText('ฉันเป็นนิสิต มน.').first().click();

  await step(page, '3) กรอกอีเมลและชื่อ');
  await form.locator('input[name="email"]').click();
  await form.locator('input[name="email"]').pressSequentially('demo.user@nu.ac.th', { delay: 60 });
  await form.locator('input[name="name"]').click();
  await form.locator('input[name="name"]').pressSequentially('ทดสอบ เดโม', { delay: 60 });

  await step(page, '4) กดเปิดรายชื่อคณะ แล้วเลือกรายการแรก');
  await form.getByRole('button', { name: 'เปิดรายชื่อคณะทั้งหมด' }).click();
  await page.getByRole('listbox', { name: 'รายชื่อคณะ' }).getByRole('option').first().click();

  await step(page, '5) เลือกชั้นปี 3');
  await form.locator('select[name="year"]').selectOption('3');

  await step(page, '6) กรอกรหัสผ่านและติ๊กยอมรับนโยบาย');
  await form.locator('input[name="password"]').click();
  await form.locator('input[name="password"]').pressSequentially('Passw0rd!demo', { delay: 60 });
  await form.locator('input[name="acceptPrivacy"]').check();

  await step(page, '✓ ฟอร์มผ่าน validation (ไม่กดส่งจริง)');
  expect(await form.evaluate((f) => f.checkValidity())).toBe(true);

  await step(page, '7) กลับไปแท็บ "เข้าสู่ระบบ"');
  await page.getByRole('button', { name: 'เข้าสู่ระบบ' }).first().click();
  await expect(page.getByRole('heading', { name: 'เข้าสู่ระบบ HappiU' })).toBeVisible();
});

test('เดโม: ล็อกอินผิดแล้วเห็นข้อความแจ้งเตือน', async ({ page }) => {
  await page.goto('/#login');
  const form = page.locator('form');

  await step(page, '1) กดช่องอีเมลแล้วพิมพ์');
  await form.getByLabel('อีเมล').click();
  await form.getByLabel('อีเมล').pressSequentially('wrong@nu.ac.th', { delay: 60 });

  await step(page, '2) กดช่องรหัสผ่านแล้วพิมพ์');
  await form.getByLabel('รหัสผ่าน', { exact: true }).click();
  await form.getByLabel('รหัสผ่าน', { exact: true }).pressSequentially('badpass123', { delay: 60 });

  await step(page, '3) กดปุ่ม "เข้าสู่ระบบ"');
  await form.getByRole('button', { name: 'เข้าสู่ระบบ' }).click();

  await expect(page.getByText('อีเมลหรือรหัสผ่านไม่ถูกต้อง')).toBeVisible();
  await step(page, '✓ ขึ้นข้อความ "อีเมลหรือรหัสผ่านไม่ถูกต้อง"');
  await page.waitForTimeout(1500);
});
