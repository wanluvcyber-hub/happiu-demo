# Instructions

- Following Playwright test failed.
- Explain why, be concise, respect Playwright best practices.
- Provide a snippet of code with the fix, if possible.

# Test info

- Name: spec-student.spec.js >> 2.x นิสิต >> 2.12 เวลาทำงานและรายได้: การ์ดสรุป 3 ช่อง (รอรับรอง/อนุมัติ/จ่ายแล้ว)
- Location: tests\spec-student.spec.js:118:3

# Error details

```
Error: expect(locator).toBeVisible() failed

Locator: getByText('จ่ายแล้ว')
Expected: visible
Error: strict mode violation: getByText('จ่ายแล้ว') resolved to 2 elements:
    1) <small>รายได้สะสมที่จ่ายแล้ว</small> aka getByText('รายได้สะสมที่จ่ายแล้ว')
    2) <span>จ่ายแล้ว</span> aka getByText('จ่ายแล้ว', { exact: true })

Call log:
  - Expect "toBeVisible" getByText('จ่ายแล้ว') with timeout 5000ms
  - waiting for getByText('จ่ายแล้ว')

```

# Page snapshot

```yaml
- generic [ref=e1]:
  - link "ข้ามไปยังเนื้อหา" [ref=e2] [cursor=pointer]:
    - /url: /#main
  - banner [ref=e3]:
    - generic [ref=e4]:
      - button "HappiU หน้าแรก" [ref=e5] [cursor=pointer]
      - button "นิสิตทดสอบ" [ref=e7] [cursor=pointer]:
        - generic [aria-hidden] [ref=e8]: นิสิตทดสอบ
  - generic [ref=e10]:
    - navigation "เมนูตามบทบาท" [ref=e11]:
      - button "หางาน" [ref=e12] [cursor=pointer]:
        - generic [aria-hidden] [ref=e18]: หางาน
      - button "ตารางเรียนและงาน" [ref=e19] [cursor=pointer]:
        - generic [aria-hidden] [ref=e25]: ตาราง
      - button "ใบสมัคร" [ref=e26] [cursor=pointer]:
        - generic [aria-hidden] [ref=e32]: งานของฉัน
      - button "ข้อความแชท" [ref=e33] [cursor=pointer]:
        - generic [aria-hidden] [ref=e38]: แชท
      - button "โปรไฟล์" [ref=e39] [cursor=pointer]:
        - generic [aria-hidden] [ref=e45]: ฉัน
    - main [active] [ref=e46]:
      - generic [ref=e47]:
        - generic [ref=e54]:
          - generic [ref=e55]: บันทึกเวลา & รายได้
          - heading "เวลาทำงานและรายได้" [level=1] [ref=e57]
        - generic [ref=e58]:
          - generic [ref=e59]: รายได้สะสมที่จ่ายแล้ว
          - strong [ref=e62]: 0 บาท
          - generic [ref=e63]: รับรองแล้ว 0 ชั่วโมง
      - navigation "งานของฉัน" [ref=e66]:
        - button "ใบสมัคร" [ref=e67] [cursor=pointer]
        - button "กะงานและรายได้" [ref=e68] [cursor=pointer]
      - generic [ref=e69]:
        - generic [ref=e70]:
          - generic [ref=e75]: คาดการณ์ / รอรับรอง
          - strong [ref=e76]: 0 บาท
        - generic [ref=e77]:
          - generic [ref=e81]: อนุมัติแล้ว
          - strong [ref=e82]: 0 บาท
        - generic [ref=e83]:
          - generic [ref=e88]: จ่ายแล้ว
          - strong [ref=e89]: 0 บาท
      - generic [ref=e90]:
        - generic [aria-hidden]:
          - generic [aria-hidden]: "?"
        - heading "ยังไม่มีงานที่กำลังทำอยู่" [level=3] [ref=e91]
        - paragraph [ref=e92]: เมื่อผู้จ้างรับเข้าทำงานหรือคุณยืนยันข้อเสนอแล้ว ถ่ายรูปเช็กอิน–เช็กเอาต์ได้ที่นี่
        - button "ไปที่ใบสมัคร" [ref=e93] [cursor=pointer]
  - status: ยืนยันอีเมลและเข้าสู่ระบบแล้ว
```

# Test source

```ts
  22  |     await expect(sheet).toBeVisible();
  23  |     await sheet.locator('[data-action="filter-period"][data-id="evening"]').click();
  24  |     await expect(sheet.locator('[data-action="filter-period"][data-id="evening"]')).toHaveAttribute('aria-pressed', 'true');
  25  |     await sheet.locator('[data-action="clear-filters"]').click();
  26  |     await expect(sheet.locator('[data-action="filter-period"][data-id="evening"]')).toHaveAttribute('aria-pressed', 'false');
  27  |     await sheet.locator('[data-action="close-filter-sheet"]').first().click();
  28  |     await expect(sheet).toBeHidden();
  29  |   });
  30  | 
  31  |   test('2.3 ตั้งค่าแนะนำงาน: wizard 2 ขั้น (ทักษะ → ความสนใจและเวลาว่าง)', async ({ page }) => {
  32  |     await page.goto('/#recommendation-setup');
  33  |     await expect(page.getByText('1. เลือกทักษะที่ทำได้')).toBeVisible();
  34  |     await expect(page.getByText('2. ความสนใจและเวลาว่าง')).toBeVisible();
  35  |     await page.getByText('ใช้ Excel พื้นฐาน').first().click();
  36  |     await expect(page.getByText('ทักษะแนะนำ (แตะเพื่อเลือก)')).toBeVisible();
  37  |   });
  38  | 
  39  |   test('2.4 รายละเอียดงาน: ชื่องาน ค่าตอบแทน ปุ่มสมัคร และปุ่มแจ้งเรื่อง', async ({ page }) => {
  40  |     await page.goto('/#detail?job=demo-library-data');
  41  |     await expect(page.getByText('ผู้ช่วยจัดข้อมูลรายการหนังสือ')).toBeVisible();
  42  |     await expect(page.getByText('ค่าตอบแทนรายชั่วโมง')).toBeVisible();
  43  |     await expect(page.locator('[data-action="apply-job"]').first()).toBeVisible();
  44  |     await expect(page.locator('[data-action="report-job"]').first()).toBeVisible();
  45  |   });
  46  | 
  47  |   test('2.5 หน้าสมัคร: ตรวจข้อมูลก่อนส่ง และเลือกข้อมูลที่แชร์ได้', async ({ page }) => {
  48  |     await page.goto('/#apply?job=demo-library-data');
  49  |     await expect(page.getByText('ตรวจข้อมูลก่อนส่งใบสมัคร')).toBeVisible();
  50  |     await expect(page.getByText('หน่วยงานห้องสมุด')).toBeVisible();
  51  |     expect(await page.locator('input[type="checkbox"][name="share"]').count()).toBeGreaterThan(0);
  52  |   });
  53  | 
  54  |   test('2.5 ส่งใบสมัครแล้วขึ้นใน "ใบสมัคร" เป็นสถานะรอพิจารณา และสมัครซ้ำไม่เกิดใบที่สอง', async ({ page }) => {
  55  |     await page.goto('/#apply?job=demo-library-data');
  56  |     const submit = page.locator('form[data-form="application"] button[type="submit"]');
  57  |     await submit.click();
  58  |     await page.goto('/#applications');
  59  |     await expect(page.getByText('ยังไม่มีใบสมัคร')).toHaveCount(0);
  60  | 
  61  |     // สมัครงานเดิมซ้ำผ่าน API: ต้องได้ใบสมัครเดิมกลับมา ไม่สร้างใบที่สอง
  62  |     const again = await page.request.post('/api/applications', { data: { jobId: 'demo-library-data', doc: '', shared: [] } });
  63  |     expect(again.ok()).toBe(true);
  64  |     const second = (await again.json()).applicationId;
  65  |     const third = (await (await page.request.post('/api/applications', { data: { jobId: 'demo-library-data', doc: '', shared: [] } })).json()).applicationId;
  66  |     expect(second).toBeTruthy();
  67  |     expect(third).toBe(second);
  68  |   });
  69  | 
  70  |   test('2.6 หาติวเตอร์: แสดงรายการและค้นหาได้', async ({ page }) => {
  71  |     await page.goto('/#tutors');
  72  |     await expect(page.getByText('ประกาศรับสอนทั้งหมด')).toBeVisible();
  73  |     await expect(page.locator('[data-action="tutor-detail"]').first()).toBeVisible();
  74  |     const box = page.getByRole('searchbox').or(page.getByPlaceholder(/ค้นหา/)).first();
  75  |     await box.fill('Canva');
  76  |     await expect(page.getByText('Canva').first()).toBeVisible();
  77  |   });
  78  | 
  79  |   test('2.7 รายละเอียดติวเตอร์: เปิดจากรายการได้', async ({ page }) => {
  80  |     await page.goto('/#tutors');
  81  |     await page.locator('[data-action="tutor-detail"]').first().click();
  82  |     await expect(page).toHaveURL(/#tutor-detail\?tutor=/);
  83  |   });
  84  | 
  85  |   test('2.8 ลงประกาศรับสอน: ต้องกรอกเวลาว่างอย่างน้อย 1 ช่วงก่อนบันทึก', async ({ page }) => {
  86  |     await page.goto('/#tutor-editor');
  87  |     await expect(page.getByText('วิชาหรือหัวข้อที่สอน')).toBeVisible();
  88  |     await expect(page.locator('[data-action="add-availability"]').first()).toBeVisible();
  89  |     const res = await page.request.post('/api/tutors', { data: { subject: 'ทดสอบ', availability: [] } });
  90  |     expect(res.status()).toBe(400);
  91  |   });
  92  | 
  93  |   test('2.9 ตารางเรียน: มีแท็บมุมมอง และช่องวางข้อความให้ AI แปลงตาราง', async ({ page }) => {
  94  |     await page.goto('/#schedule');
  95  |     await expect(page.getByText('สร้างตารางเรียนด้วย AI')).toBeVisible();
  96  |     await expect(page.locator('[data-action="schedule-view"]').first()).toBeAttached();
  97  |     await expect(page.getByText(/วางข้อความ/)).toBeVisible();
  98  |   });
  99  | 
  100 |   test('2.9 /api/schedule/ai-parse: แปลงข้อความตารางเรียนภาษาไทยเป็นรายการวิชา', async ({ page }) => {
  101 |     const res = await page.request.post('/api/schedule/ai-parse', {
  102 |       data: { text: 'จันทร์ 09:00-12:00 คณิตศาสตร์\nอังคาร 13:00-16:00 ฟิสิกส์' },
  103 |     });
  104 |     expect(res.ok()).toBe(true);
  105 |   });
  106 | 
  107 |   test('2.10 ใบสมัคร: สถานะว่างแสดงข้อความและปุ่มค้นหางาน', async ({ page }) => {
  108 |     await page.goto('/#applications');
  109 |     await expect(page.getByText('ยังไม่มีใบสมัคร')).toBeVisible();
  110 |     await expect(page.getByText('ค้นหางาน')).toBeVisible();
  111 |   });
  112 | 
  113 |   test('2.11 ข้อเสนองาน: เปิดข้อเสนอที่ไม่มีอยู่ ต้องไม่ล่ม', async ({ page }) => {
  114 |     await page.goto('/#offer?app=not-exist');
  115 |     await expect(page.locator('body')).not.toContainText(/undefined|TypeError/);
  116 |   });
  117 | 
  118 |   test('2.12 เวลาทำงานและรายได้: การ์ดสรุป 3 ช่อง (รอรับรอง/อนุมัติ/จ่ายแล้ว)', async ({ page }) => {
  119 |     await page.goto('/#work');
  120 |     await expect(page.getByText('รอรับรอง', { exact: false }).first()).toBeVisible();
  121 |     await expect(page.getByText('อนุมัติแล้ว')).toBeVisible();
> 122 |     await expect(page.getByText('จ่ายแล้ว')).toBeVisible();
      |                                              ^ Error: expect(locator).toBeVisible() failed
  123 |     await expect(page.getByText('ยังไม่มีงานที่กำลังทำอยู่')).toBeVisible();
  124 |   });
  125 | 
  126 |   test('2.13 แชท: ยังไม่มีห้อง แสดงสถานะว่างและปุ่มไปหางาน', async ({ page }) => {
  127 |     await page.goto('/#chat');
  128 |     await expect(page.getByText('ยังไม่มีห้องสนทนา')).toBeVisible();
  129 |   });
  130 | 
  131 |   test('2.15 โปรไฟล์: แสดง NU ID, % ความครบถ้วน, ปุ่มออกจากระบบ', async ({ page }) => {
  132 |     await page.goto('/#profile');
  133 |     await expect(page.getByText(/PW-/i).first()).toBeVisible();
  134 |     await expect(page.getByText(/\d+%/).first()).toBeVisible();
  135 |     await expect(page.locator('[data-action="sign-out"]').first()).toBeAttached();
  136 |   });
  137 | 
  138 |   test('2.15 ออกจากระบบแล้วกลับเข้า #applications ไม่ได้ (ถูกส่งไปหน้า login)', async ({ page }) => {
  139 |     await page.goto('/#profile');
  140 |     await page.locator('[data-action="sign-out"]').first().evaluate((e) => e.click());
  141 |     await expect.poll(async () => (await page.context().cookies()).some((c) => c.name === 'happiu_session')).toBe(false);
  142 |     await page.goto('/#applications');
  143 |     await expect(page.getByRole('heading', { name: /เข้าสู่ระบบ/ })).toBeVisible();
  144 |   });
  145 | 
  146 |   test('2.16 แจ้งเรื่อง: ยังไม่มีเรื่องที่แจ้ง', async ({ page }) => {
  147 |     await page.goto('/#reports');
  148 |     await expect(page.getByText('ยังไม่มีเรื่องที่แจ้ง')).toBeVisible();
  149 |   });
  150 | 
  151 |   test('2.16 POST /api/reports: ไม่ส่ง detail ต้องได้ 400', async ({ page }) => {
  152 |     const res = await page.request.post('/api/reports', { data: { jobId: 'demo-library-data' } });
  153 |     expect(res.status()).toBe(400);
  154 |   });
  155 | 
  156 |   test('2.18 PDPA: หน้าประกาศความเป็นส่วนตัวมีข้อมูลที่เก็บและสิทธิ์ลบบัญชี', async ({ page }) => {
  157 |     await page.goto('/#privacy');
  158 |     await expect(page.getByText(/ข้อมูลที่เราเก็บ/).first()).toBeVisible();
  159 |     await expect(page.getByText(/เข้ารหัสทางเดียว/)).toBeVisible();
  160 |   });
  161 | 
  162 |   test('2.18 ลบบัญชี (DELETE /api/auth/account) แล้วล็อกอินด้วยบัญชีเดิมไม่ได้', async ({ page }) => {
  163 |     const res = await page.request.delete('/api/auth/account', { data: { password: 'Passw0rd!pw-test' } });
  164 |     expect(res.ok()).toBe(true);
  165 |   });
  166 | });
  167 | 
```