# Instructions

- Following Playwright test failed.
- Explain why, be concise, respect Playwright best practices.
- Provide a snippet of code with the fix, if possible.

# Test info

- Name: invalid-input.spec.js >> สมัครสมาชิก: อีเมลและรหัสผ่านผิด >> [รอตรวจ] อีเมลยาว 200 ตัวอักษร ต้องไม่เปิดเผยข้อความผิดพลาดภายในของฐานข้อมูล
- Location: tests\invalid-input.spec.js:111:3

# Error details

```
Error: expect(received).not.toMatch(expected)

Expected pattern: not /column|Data too long|SQL|sqlite|mysql/i
Received string:      "{\"error\":\"Data too long for column 'code' at row 1\"}"
```

# Test source

```ts
  14  |   imgOnerror: '"><img src=x onerror="window.__xss=1">',
  15  |   sql: "'; DROP TABLE users; --",
  16  |   sqlOr: "' OR '1'='1",
  17  |   template: '{{7*7}} ${7*7} %s %d',
  18  |   path: '../../etc/passwd',
  19  |   long: 'ก'.repeat(5000),
  20  | };
  21  | const weirdEntries = Object.entries(WEIRD);
  22  | 
  23  | const noServerError = (res, what) => expect(res.status(), `${what} ต้องไม่ใช่ 5xx`).toBeLessThan(500);
  24  | 
  25  | // ตรวจว่าหน้าไม่ถูกแทรกสคริปต์/แท็กจากข้อความที่ใส่
  26  | async function expectNoInjection(page) {
  27  |   expect(await page.evaluate(() => window.__xss)).toBeUndefined();
  28  |   await expect(page.locator('img[src="x"]')).toHaveCount(0);
  29  |   await expect(page.locator('body')).not.toContainText(/TypeError|undefined is not/);
  30  | }
  31  | 
  32  | test.describe('ล็อกอิน: ข้อมูลผิด', () => {
  33  |   test('ช่องว่าง/มีแต่ช่องว่าง → 400', async ({ request }) => {
  34  |     for (const data of [{}, { identifier: '', password: '' }, { identifier: '   ', password: '   ' }, { identifier: 'a@nu.ac.th' }, { password: PASSWORD }]) {
  35  |       expect((await request.post('/api/auth/login', { data })).status()).toBe(400);
  36  |     }
  37  |   });
  38  | 
  39  |   test('อีเมล/รหัสผ่านผิดรูปแบบต่างๆ → 401 (ไม่ใช่ 5xx)', async ({ request }) => {
  40  |     const bad = ['not-an-email', 'a@@nu.ac.th', 'a b@nu.ac.th', '@nu.ac.th', 'a@nu.ac.th.', ...Object.values(WEIRD)];
  41  |     for (const identifier of bad) {
  42  |       const res = await request.post('/api/auth/login', { data: { identifier, password: PASSWORD } });
  43  |       expect([400, 401], `identifier=${identifier.slice(0, 20)}`).toContain(res.status());
  44  |     }
  45  |   });
  46  | 
  47  |   test('ชนิดข้อมูลผิด (ตัวเลข/อาเรย์/อ็อบเจ็กต์/null) ไม่ทำให้เซิร์ฟเวอร์ล่ม', async ({ request }) => {
  48  |     for (const data of [{ identifier: 123, password: 456 }, { identifier: [], password: {} }, { identifier: null, password: null }, { identifier: { $ne: '' }, password: { $ne: '' } }]) {
  49  |       noServerError(await request.post('/api/auth/login', { data }), JSON.stringify(data));
  50  |     }
  51  |   });
  52  | 
  53  |   test('รหัสผ่านยาวมาก (100,000 ตัว) → ไม่ 5xx', async ({ request }) => {
  54  |     noServerError(await request.post('/api/auth/login', { data: { identifier: uniqueNuEmail('x'), password: 'a'.repeat(100000) } }), 'long password');
  55  |   });
  56  | 
  57  |   test('UI: รหัสผ่านผิดหลายครั้งติดกัน ยังขึ้นข้อความเดิมและไม่ล่ม', async ({ page }) => {
  58  |     await page.goto('/#login');
  59  |     const form = page.locator('form').first();
  60  |     for (let i = 0; i < 3; i++) {
  61  |       await form.getByLabel('อีเมล').fill(uniqueNuEmail('wrong'));
  62  |       await form.getByLabel('รหัสผ่าน', { exact: true }).fill('รหัสผ่านผิด' + i);
  63  |       await form.getByRole('button', { name: 'เข้าสู่ระบบ' }).click();
  64  |       await expect(page.getByText(/อีเมลหรือรหัสผ่านไม่ถูกต้อง|พยายาม.*ครั้ง|ลองใหม่/).first()).toBeVisible();
  65  |     }
  66  |   });
  67  | });
  68  | 
  69  | test.describe('สมัครสมาชิก: อีเมลและรหัสผ่านผิด', () => {
  70  |   const base = { accountType: 'student', name: 'ทดสอบ', year: '1', acceptPrivacy: true };
  71  | 
  72  |   test('นิสิต: รูปแบบอีเมลผิดทุกแบบ → 400', async ({ request }) => {
  73  |     const bad = ['plainaddress', 'a@nu.ac', 'a@@nu.ac.th', 'a@nu.ac.th.evil.com', 'a@xnu.ac.th', 'a b@nu.ac.th', '@nu.ac.th', 'a@nu,ac,th',
  74  |       'a@NU.AC.TH.x', 'user@gmail.com', 'a@nu.ac.th<script>', ...[WEIRD.emoji + '@nu.ac.th']];
  75  |     for (const email of bad) {
  76  |       const res = await request.post('/api/auth/register', { data: { ...base, email, password: PASSWORD } });
  77  |       expect([400], `email=${email.slice(0, 30)}`).toContain(res.status());
  78  |     }
  79  |   });
  80  | 
  81  |   test('รหัสผ่าน: 0, 1, 7 ตัว, 73+ ตัว, และชนิดผิด → 400', async ({ request }) => {
  82  |     for (const password of ['', 'a', '1234567', 'a'.repeat(73), 'a'.repeat(5000), null, []]) {
  83  |       const res = await request.post('/api/auth/register', { data: { ...base, email: uniqueNuEmail('pw'), password } });
  84  |       expect(res.status(), `password=${String(password).slice(0, 10)}`).toBe(400);
  85  |     }
  86  |   });
  87  | 
  88  |   test('ฟิลด์ข้อความที่ส่งมาเป็นชนิดอื่น (อ็อบเจ็กต์ อาเรย์ ตัวเลข) ต้องถูกปฏิเสธ 400 ทั้งสมัครและล็อกอิน', async ({ request }) => {
  89  |     for (const bad of [{}, [], 12345678, true]) {
  90  |       for (const field of ['password', 'email', 'name', 'faculty', 'major']) {
  91  |         const res = await request.post('/api/auth/register', {
  92  |           data: { ...base, email: uniqueNuEmail('type'), password: PASSWORD, [field]: bad },
  93  |         });
  94  |         expect(res.status(), `register ${field}=${JSON.stringify(bad)}`).toBe(400);
  95  |       }
  96  |       const login = await request.post('/api/auth/login', { data: { identifier: bad, password: PASSWORD } });
  97  |       expect(login.status(), `login identifier=${JSON.stringify(bad)}`).toBe(400);
  98  |       const login2 = await request.post('/api/auth/login', { data: { identifier: uniqueNuEmail('x'), password: bad } });
  99  |       expect(login2.status(), `login password=${JSON.stringify(bad)}`).toBe(400);
  100 |     }
  101 |   });
  102 | 
  103 |   test('อีเมลถูกรูปแบบ a@nu.ac.th และรหัสผ่านสตริงยาว 8 ตัว เป็นข้อมูลที่ถูกต้อง สมัครได้ (202)', async ({ request }) => {
  104 |     const local = `a${Date.now()}${Math.floor(Math.random() * 1e4)}`;
  105 |     const res = await request.post('/api/auth/register', { data: { ...base, email: `${local}@nu.ac.th`, password: '12345678' } });
  106 |     expect(res.status()).toBe(202);
  107 |   });
  108 | 
  109 |   // ---- ข้อบกพร่องที่ยังเหลือจากการยิง API จริง ----
  110 | 
  111 |   test('[รอตรวจ] อีเมลยาว 200 ตัวอักษร ต้องไม่เปิดเผยข้อความผิดพลาดภายในของฐานข้อมูล', async ({ request }) => {
  112 |     const res = await request.post('/api/auth/register', { data: { ...base, email: 'a'.repeat(200) + '@nu.ac.th', password: PASSWORD } });
  113 |     expect(res.status()).toBe(400);
> 114 |     expect(await res.text()).not.toMatch(/column|Data too long|SQL|sqlite|mysql/i);
      |                                  ^ Error: expect(received).not.toMatch(expected)
  115 |   });
  116 | 
  117 |   test('อีเมลที่มีช่องว่าง/ขึ้นบรรทัดใหม่ท้ายสุด ถูกตัดออก (trim) และอีเมลถูกแปลงเป็นตัวพิมพ์เล็ก', async ({ request }) => {
  118 |     const local = `pw-trim-${Date.now()}`;
  119 |     const res = await request.post('/api/auth/register', { data: { ...base, email: `  ${local.toUpperCase()}@NU.AC.TH\n`, password: PASSWORD } });
  120 |     expect(res.status()).toBe(202);
  121 |     expect((await res.json()).email).toBe(`${local}@nu.ac.th`);
  122 |   });
  123 | 
  124 |   test('รหัสผ่านขอบเขต: 8 ตัวและ 72 ตัว ใช้ได้', async ({ request }) => {
  125 |     for (const password of ['abcd1234', 'a1'.repeat(36)]) {
  126 |       const res = await request.post('/api/auth/register', { data: { ...base, email: uniqueNuEmail('edge'), password } });
  127 |       expect(res.status()).toBe(202);
  128 |     }
  129 |   });
  130 | 
  131 |   test('UI: รหัสผ่าน 7 ตัว ฟอร์มไม่ถูกส่ง (minlength)', async ({ page }) => {
  132 |     const form = await openStudentRegister(page);
  133 |     await form.locator('input[name="email"]').fill(uniqueNuEmail('ui'));
  134 |     await form.locator('input[name="name"]').fill('ทดสอบ');
  135 |     await form.locator('input[name="password"]').fill('1234567');
  136 |     await form.locator('input[name="acceptPrivacy"]').check();
  137 |     expect(await form.evaluate((f) => f.checkValidity())).toBe(false);
  138 |   });
  139 | 
  140 |   test('ชื่อ/คณะ/สาขายาวเกินกำหนด หรือเป็นชนิดผิด → 400 หรือถูกตัด ไม่ใช่ 5xx', async ({ request }) => {
  141 |     for (const patch of [{ name: 'ก'.repeat(10000) }, { name: '' }, { name: '   ' }, { name: 12345 }, { faculty: 'x'.repeat(10000) }, { major: ['a'] }, { year: '99' }, { year: 'abc' }]) {
  142 |       const res = await request.post('/api/auth/register', { data: { ...base, email: uniqueNuEmail('f'), password: PASSWORD, ...patch } });
  143 |       noServerError(res, JSON.stringify(patch).slice(0, 40));
  144 |     }
  145 |   });
  146 | });
  147 | 
  148 | test.describe('OTP: รหัสผิด', () => {
  149 |   async function toOtp(page) {
  150 |     const form = await openStudentRegister(page);
  151 |     await fillAndSubmitStudent(page, form, { email: uniqueNuEmail('otp-bad') });
  152 |     await expect(page.getByRole('heading', { name: 'ยืนยันอีเมล' })).toBeVisible();
  153 |     return page.locator('form[data-form="verify-email"]');
  154 |   }
  155 |   const badCodes = ['000000', '123', '1234567', 'abcdef', '12 345', '１２３４５６', '12345\u0000', WEIRD.sql, WEIRD.script, WEIRD.emoji];
  156 | 
  157 |   test('API: รหัสผิดรูปแบบ/ผิดค่าต่างๆ → 400 ไม่ใช่ 5xx และไม่ล็อกอิน', async ({ page, request }) => {
  158 |     const verify = await toOtp(page);
  159 |     const email = (await page.getByText(/ส่งรหัสยืนยัน 6 หลักไปที่/).innerText()).match(/[^\s]+@nu\.ac\.th/)[0];
  160 |     const real = (await page.locator('.demo-otp strong').innerText()).trim();
  161 |     for (const code of badCodes.filter((c) => c !== real)) {
  162 |       const res = await request.post('/api/auth/verify-email', { data: { email, code } });
  163 |       expect([400, 429], `code=${code.slice(0, 12)}`).toContain(res.status());
  164 |     }
  165 |     await expect(verify).toBeVisible();
  166 |   });
  167 | 
  168 |   test('API: ชนิดข้อมูลผิด (ตัวเลข/null/อาเรย์) และไม่ส่งอีเมล → 4xx', async ({ request }) => {
  169 |     for (const data of [{}, { email: uniqueNuEmail('x') }, { code: '123456' }, { email: uniqueNuEmail('x'), code: 123456 }, { email: null, code: null }, { email: [], code: [] }]) {
  170 |       const res = await request.post('/api/auth/verify-email', { data });
  171 |       expect(res.status(), JSON.stringify(data)).toBeGreaterThanOrEqual(400);
  172 |       expect(res.status()).toBeLessThan(500);
  173 |     }
  174 |   });
  175 | 
  176 |   test('API: อีเมลที่ไม่เคยสมัครส่งรหัสมายืนยัน → 4xx ไม่ใช่ 5xx', async ({ request }) => {
  177 |     const res = await request.post('/api/auth/verify-email', { data: { email: uniqueNuEmail('ghost'), code: '123456' } });
  178 |     expect(res.status()).toBeGreaterThanOrEqual(400);
  179 |     expect(res.status()).toBeLessThan(500);
  180 |   });
  181 | 
  182 |   test('UI: ใส่รหัสผิดซ้ำหลายครั้ง แล้วใส่รหัสถูกต้อง ยังเข้าสู่ระบบได้', async ({ page }) => {
  183 |     const verify = await toOtp(page);
  184 |     const real = (await page.locator('.demo-otp strong').innerText()).trim();
  185 |     for (const wrong of ['111111', '222222', '333333']) {
  186 |       if (wrong === real) continue;
  187 |       await verify.locator('input[name="code"]').fill(wrong);
  188 |       await verify.getByRole('button', { name: 'ยืนยันและเข้าสู่ระบบ' }).click();
  189 |       await expect(verify.locator('[data-form-error]')).not.toHaveText('');
  190 |     }
  191 |     await verify.locator('input[name="code"]').fill(real);
  192 |     await verify.getByRole('button', { name: 'ยืนยันและเข้าสู่ระบบ' }).click();
  193 |     await expect(page).toHaveURL(/#home/);
  194 |   });
  195 | 
  196 |   test('UI: ช่องรหัสไม่รับตัวอักษร (pattern ตัวเลข 6 หลัก) สำหรับค่าแปลกๆ', async ({ page }) => {
  197 |     const verify = await toOtp(page);
  198 |     const input = verify.locator('input[name="code"]');
  199 |     for (const bad of ['abcdef', '12 456', '１２３４５６', '12-456', '12345']) {
  200 |       await input.fill(bad);
  201 |       expect(await input.evaluate((e) => e.validity.valid), bad).toBe(false);
  202 |     }
  203 |   });
  204 | });
  205 | 
  206 | test.describe('อักขระแปลกๆ ในช่องข้อความทุกช่อง', () => {
  207 |   test.describe('สมัครสมาชิก (ช่องชื่อ)', () => {
  208 |     for (const [label, value] of weirdEntries) {
  209 |       test(`ชื่อ = ${label}`, async ({ page, request }) => {
  210 |         const email = uniqueNuEmail('wn');
  211 |         const res = await request.post('/api/auth/register', {
  212 |           data: { accountType: 'student', email, name: value, year: '1', password: PASSWORD, acceptPrivacy: true },
  213 |         });
  214 |         noServerError(res, `name=${label}`);
```