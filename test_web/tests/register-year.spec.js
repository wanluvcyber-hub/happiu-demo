const { test, expect } = require('@playwright/test');
const { PASSWORD, uniqueNuEmail, openStudentRegister, fillAndSubmitStudent } = require('./helpers');

// เทสต์ช่อง "ชั้นปี" ตอนสมัครสมาชิกนิสิต
// - หน้าเว็บเป็น dropdown ปี 1–6
// - API (server/routes/auth.js) ไม่ปฏิเสธค่าผิด แต่ปรับให้อยู่ในช่วง 1–8 เงียบๆ และอ่านไม่ออก = ปี 1
// บัญชีที่ยืนยัน OTP แล้วจะถูกลบทิ้งท้ายแต่ละเทสต์

const yearSelect = (form) => form.locator('select[name="year"]');

async function verifyEmail(request, email, code) {
  const res = await request.post('/api/auth/verify-email', { data: { email, code } });
  expect(res.status()).toBe(200);
  const { user, state } = await res.json();
  return state.students[user.entityId];
}

async function deleteAccount(request) {
  const res = await request.delete('/api/auth/account', { data: { password: PASSWORD } });
  expect(res.ok(), 'ลบบัญชีทดสอบ').toBe(true);
}

// สมัครผ่าน API ด้วยค่า year ที่กำหนด (undefined = ไม่ส่งฟิลด์) แล้วคืนค่าชั้นปีที่ถูกบันทึกจริง
async function savedYearFor(request, year) {
  const email = uniqueNuEmail('yr');
  const res = await request.post('/api/auth/register', {
    data: { accountType: 'student', email, name: 'ทดสอบ ชั้นปี', password: PASSWORD, acceptPrivacy: true, year },
  });
  expect(res.status()).toBe(202);
  const student = await verifyEmail(request, email, (await res.json()).devMail.code);
  await deleteAccount(request);
  return student.year;
}

test.describe('ชั้นปี: หน้าเว็บ', () => {
  test('มีตัวเลือกปี 1–6 เรียงลำดับ และค่าเริ่มต้นคือปี 1', async ({ page }) => {
    const form = await openStudentRegister(page);
    await expect(form.getByLabel('ชั้นปี')).toBeVisible();
    await expect(yearSelect(form).locator('option')).toHaveText(['ปี 1', 'ปี 2', 'ปี 3', 'ปี 4', 'ปี 5', 'ปี 6']);
    const values = await yearSelect(form).locator('option').evaluateAll((els) => els.map((e) => e.value));
    expect(values).toEqual(['1', '2', '3', '4', '5', '6']);
    await expect(yearSelect(form)).toHaveValue('1');
  });

  test('เลือกด้วยคีย์บอร์ดได้ และพิมพ์ค่านอกรายการไม่ได้', async ({ page }) => {
    const form = await openStudentRegister(page);
    await yearSelect(form).focus();
    await page.keyboard.press('ArrowDown');
    await expect(yearSelect(form)).toHaveValue('2');
    await page.keyboard.type('9');
    await expect(yearSelect(form)).toHaveValue('2');
  });

  for (const year of ['1', '2', '3', '4', '5', '6']) {
    test(`เลือกปี ${year} แล้วสมัคร → ส่ง บันทึก และแสดงในโปรไฟล์เป็นปี ${year}`, async ({ page }) => {
      const form = await openStudentRegister(page);
      const email = uniqueNuEmail(`y${year}`);
      const res = await fillAndSubmitStudent(page, form, { email, year });
      expect(res.status()).toBe(202);
      expect(res.request().postDataJSON().year).toBe(Number(year));

      const student = await verifyEmail(page.request, email, (await res.json()).devMail.code);
      expect(student.year).toBe(Number(year));

      await page.goto('/#profile');
      await page.reload();
      await expect(page.locator('.nu-id-sub')).toContainText(`ชั้นปีที่ ${year}`);
      await deleteAccount(page.request);
    });
  }
});

test.describe('ชั้นปี: API รับค่าที่หน้าเว็บไม่มีให้เลือก', () => {
  // [คำอธิบาย, ค่าที่ส่ง, ค่าที่ต้องถูกบันทึก]
  const cases = [
    ['ขอบล่าง 1', 1, 1],
    ['ขอบบน 8', 8, 8],
    ['สตริงตัวเลข "3"', '3', 3],
    ['มีช่องว่างรอบตัวเลข', ' 4 ', 4],
    ['0 → 1', 0, 1],
    ['ติดลบ → 1', -1, 1],
    ['9 → 8', 9, 8],
    ['99 → 8', '99', 8],
    ['ตัวเลขมหาศาล → 8', 1e308, 8],
    ['ตัวอักษร → 1', 'abc', 1],
    ['เลขไทย → 1', '๓', 1],
    ['ข้อความ "ปี 3" → 1', 'ปี 3', 1],
    ['ค่าว่าง → 1', '', 1],
    ['null → 1', null, 1],
    ['ไม่ส่งฟิลด์ → 1', undefined, 1],
    ['อ็อบเจ็กต์ → 1', {}, 1],
    ['SQL injection → 1', "3'; DROP TABLE students;--", 1],
  ];
  for (const [label, input, expected] of cases) {
    test(label, async ({ request }) => {
      expect(await savedYearFor(request, input)).toBe(expected);
    });
  }

  test('ทศนิยม 2.5 ต้องถูกบันทึกเป็นจำนวนเต็ม 2 หรือ 3', async ({ request }) => {
    expect([2, 3]).toContain(await savedYearFor(request, 2.5));
  });
});
