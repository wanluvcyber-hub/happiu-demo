const { test, expect } = require('@playwright/test');
const { PASSWORD, uniqueNuEmail } = require('./helpers');

// เทสต์ราคาในประกาศ 2 แบบ
//   1) ประกาศงานของผู้จ้าง (#editor, POST /api/jobs)         หน้าเว็บกำหนด 1–99,999 บาท ทศนิยมไม่เกิน 2 ตำแหน่ง
//   2) ประกาศรับสอนของนิสิต (#tutor-editor, POST /api/tutors) ต้องเป็น 0–10,000 บาท จำนวนเต็ม
// กติกา: ประกาศรับสอนราคา 0 = รับติวฟรี ต้องลงได้ / ประกาศงานราคา 0 ใช้ไม่ได้ / ราคาติดลบใช้ไม่ได้ทั้งสองแบบ
// เทสต์ที่ขึ้นต้นด้วย [บั๊ก] ใช้ test.fail(): เขียนตามผลที่ควรเป็น ตอนนี้ระบบยังทำไม่ได้
// เมื่อแก้ระบบแล้วเทสต์จะแจ้ง "Expected to fail, but passed" ให้ลบ test.fail() ออก
// ทุกเทสต์สร้างบัญชีใหม่และลบทิ้งตอนจบ (ประกาศถูกลบไปด้วย)

async function signUp(page, accountType) {
  const email = uniqueNuEmail('price');
  const reg = await page.request.post('/api/auth/register', {
    data: { accountType, email, name: 'ทดสอบราคา PW', password: PASSWORD, acceptPrivacy: true },
  });
  expect(reg.status()).toBe(202);
  const ver = await page.request.post('/api/auth/verify-email', { data: { email, code: (await reg.json()).devMail.code } });
  expect(ver.status()).toBe(200);
}

async function deleteAccount(page) {
  const res = await page.request.delete('/api/auth/account', { data: { password: PASSWORD } });
  expect(res.ok(), 'ลบบัญชีทดสอบ').toBe(true);
}

const validity = (input) => input.evaluate((e) => e.validity.valid);
const show = (v) => (v === undefined ? 'ไม่ส่งฟิลด์' : JSON.stringify(v));

test.describe('ราคาประกาศงาน (ผู้จ้าง)', () => {
  test.beforeEach(({ page }) => signUp(page, 'employer'));
  test.afterEach(({ page }) => deleteAccount(page));

  const postJob = (page, rate, extra = {}) => page.request.post('/api/jobs', {
    data: {
      title: 'งานทดสอบราคา PW', kind: 'campus', category: 'ทั่วไป', location: 'มน.', payType: 'hourly', deadline: '31 ธ.ค. 2569',
      description: 'ทดสอบราคา', shifts: [{ id: 'S1', day: 'จันทร์', start: '09:00', end: '12:00', capacity: 1 }], rate, ...extra,
    },
  });
  const savedJob = async (res) => {
    const { jobId, state } = await res.json();
    return state.jobs.find((j) => j.id === jobId);
  };

  async function openEditor(page) {
    await page.goto('/#editor');
    const form = page.locator('form[data-form="job-editor"]');
    await expect(form).toBeVisible();
    return form;
  }

  // [รูปแบบจ่าย, ราคาที่กรอก, ข้อความที่ต้องแสดง]
  for (const [payType, rate, text] of [
    ['hourly', '1', '1 บาท / ชม.'],
    ['hourly', '90', '90 บาท / ชม.'],
    ['hourly', '62.5', '62.5 บาท / ชม.'],
    ['hourly', '99.99', '99.99 บาท / ชม.'],
    ['fixed', '1500', '1,500 บาท / งาน (เหมา)'],
    ['fixed', '99999', '99,999 บาท / งาน (เหมา)'],
  ]) {
    test(`UI: ${payType} ราคา ${rate} → บันทึกและแสดง "${text}"`, async ({ page }) => {
      const form = await openEditor(page);
      await form.locator('input[name="title"]').fill('งานทดสอบราคา PW');
      await form.locator('input[name="category"]').fill('ทั่วไป');
      await form.locator('input[name="location"]').fill('อาคารเรียนรวม มน.');
      await form.locator(`input[name="payType"][value="${payType}"]`).check();
      await form.locator('input[name="rate"]').fill(rate);
      await form.locator('select[name="day"]').first().selectOption('จันทร์');
      await form.locator('input[name="start"]').first().fill('09:00');
      await form.locator('input[name="end"]').first().fill('12:00');
      await form.locator('input[name="capacity"]').first().fill('1');
      await form.locator('textarea[name="description"]').fill('ทดสอบราคา');
      const [res] = await Promise.all([
        page.waitForResponse((r) => r.url().endsWith('/api/jobs') && r.request().method() === 'POST'),
        form.locator('button[type="submit"]').click(),
      ]);
      expect(res.status()).toBe(201);
      const job = await savedJob(res);
      expect(job.rate).toBe(Number(rate));
      expect(job.payType).toBe(payType);

      await page.goto('/#home');
      await expect(page.getByText(`· ${text}`)).toBeVisible();
    });
  }

  test('UI: ช่องราคาไม่ยอมรับค่าว่าง 0 ติดลบ ต่ำกว่า 1 เกิน 99,999 และทศนิยม 3 ตำแหน่ง', async ({ page }) => {
    const input = (await openEditor(page)).locator('input[name="rate"]');
    for (const bad of ['', '0', '-1', '0.99', '99999.01', '100000', '90.125']) {
      await input.fill(bad);
      expect.soft(await validity(input), `ราคา "${bad}"`).toBe(false);
    }
    for (const ok of ['1', '1.01', '99998.99', '99999']) {
      await input.fill(ok);
      expect.soft(await validity(input), `ราคา "${ok}"`).toBe(true);
    }
  });

  test('UI: พิมพ์ตัวอักษรหรือเลขไทยในช่องราคา ไม่ถือเป็นราคาที่ใช้ได้', async ({ page }) => {
    const input = (await openEditor(page)).locator('input[name="rate"]');
    for (const text of ['abc', '๙๐']) {
      await input.fill('');
      await input.pressSequentially(text);
      expect.soft(await validity(input), text).toBe(false);
    }
  });

  test('API: ราคาที่ใช้ไม่ได้ → 400 และไม่สร้างประกาศ', async ({ page }) => {
    for (const bad of [0, -1, -0.01, '', null, undefined, 'abc', '1,500', '90 บาท', '๙๐', {}, [], false]) {
      expect.soft((await postJob(page, bad)).status(), `rate=${show(bad)}`).toBe(400);
    }
    const { jobs } = (await (await page.request.get('/api/state')).json()).state;
    expect(jobs.filter((j) => j.title === 'งานทดสอบราคา PW')).toHaveLength(0);
  });

  test('API: แก้ราคาฉบับร่างได้ และแก้เป็นราคาผิดแล้วราคาเดิมไม่เปลี่ยน', async ({ page }) => {
    const { jobId } = await (await postJob(page, 90)).json();
    const edited = await postJob(page, 120.5, { id: jobId, payType: 'fixed' });
    expect(edited.status()).toBe(200);
    expect(await savedJob(edited)).toMatchObject({ rate: 120.5, payType: 'fixed' });

    expect((await postJob(page, -5, { id: jobId })).status()).toBe(400);
    const { jobs } = (await (await page.request.get('/api/state')).json()).state;
    expect(jobs.find((j) => j.id === jobId).rate).toBe(120.5);
  });

  for (const [label, rate] of [
    ['เกินเพดาน 100,000', 100000],
    ['ต่ำกว่าขั้นต่ำ 0.5', 0.5],
    ['ทศนิยม 3 ตำแหน่ง 90.125', 90.125],
    ['ชนิดผิด true', true],
    ['ชนิดผิด [100]', [100]],
  ]) {
    test(`[บั๊ก] API: ราคา${label} ต้องถูกปฏิเสธ 400 เหมือนหน้าเว็บ`, async ({ page }) => {
      test.fail();
      expect((await postJob(page, rate)).status()).toBe(400);
    });
  }
});

test.describe('ราคาประกาศรับสอน (นิสิต)', () => {
  test.beforeEach(({ page }) => signUp(page, 'student'));
  test.afterEach(({ page }) => deleteAccount(page));

  const postTutor = (page, rate, extra = {}) => page.request.post('/api/tutors', {
    data: {
      subject: 'วิชาทดสอบราคา PW', category: 'math', level: 'มัธยมศึกษา', format: 'online',
      availability: 'จันทร์ 18:00–20:00', experience: 'ทดสอบราคา', rate, ...extra,
    },
  });
  const savedTutor = async (res) => {
    const { tutorId, state } = await res.json();
    return state.tutors.find((t) => t.id === tutorId);
  };

  // กรอกฟอร์มลงประกาศรับสอนแล้วกดบันทึก คืนค่า response ของ POST /api/tutors
  async function publishViaUi(page, rate) {
    await page.goto('/#tutor-editor');
    const form = page.locator('form[data-form="tutor-editor"]');
    await form.locator('input[name="subject"]').fill('วิชาทดสอบราคา PW');
    await form.locator('input[name="rate"]').fill(rate);
    // เช็กก่อนกดบันทึก ไม่อย่างนั้นเบราว์เซอร์จะบล็อกฟอร์มเงียบๆ แล้วเทสต์รอจนหมดเวลา
    expect(await validity(form.locator('input[name="rate"]')), `ช่องราคาต้องรับ ${rate}`).toBe(true);
    await form.locator('textarea[name="experience"]').fill('ทดสอบราคา');
    await form.locator('select[name="availableDay"]').selectOption({ index: 1 });
    await form.locator('select[name="availableStart"]').selectOption('18:00');
    await form.locator('select[name="availableEnd"]').selectOption('20:00');
    await form.locator('[data-action="add-availability"]').click();
    const [res] = await Promise.all([
      page.waitForResponse((r) => r.url().endsWith('/api/tutors') && r.request().method() === 'POST'),
      form.locator('button[type="submit"]').click(),
    ]);
    return res;
  }

  for (const [rate, text] of [['1', '1 บาท'], ['250', '250 บาท'], ['10000', '10,000 บาท']]) {
    test(`UI: ราคา ${rate} → เผยแพร่และแสดง "${text} / ชม."`, async ({ page }) => {
      const res = await publishViaUi(page, rate);
      expect(res.status()).toBe(201);
      expect((await savedTutor(res)).rate).toBe(Number(rate));
      await expect(page).toHaveURL(/#tutor-detail\?tutor=/);
      await expect(page.getByText(`${text} / ชม.`, { exact: true }).first()).toBeVisible();
    });
  }

  test.describe('รับติวฟรี (ราคา 0 บาท)', () => {
    const createFree = async (page, extra) => {
      const res = await postTutor(page, 0, extra);
      expect(res.status(), 'ลงประกาศราคา 0').toBe(201);
      return res;
    };

    test('UI: กรอก 0 แล้วเผยแพร่ได้ และบันทึกเป็น 0', async ({ page }) => {
      const res = await publishViaUi(page, '0');
      expect(res.status()).toBe(201);
      expect((await savedTutor(res)).rate).toBe(0);
      await expect(page).toHaveURL(/#tutor-detail\?tutor=/);
    });

    test('API: ลงประกาศราคา 0 ได้ และบันทึกเป็น 0', async ({ page }) => {
      expect((await savedTutor(await createFree(page))).rate).toBe(0);
    });

    test('API: เปลี่ยนจากคิดเงินเป็นฟรี และจากฟรีเป็นคิดเงินได้', async ({ page }) => {
      const { tutorId } = await (await postTutor(page, 250)).json();
      for (const rate of [0, 300]) {
        const res = await postTutor(page, rate, { id: tutorId });
        expect(res.status(), `แก้เป็น ${rate}`).toBe(200);
        expect((await savedTutor(res)).rate).toBe(rate);
      }
    });

    test('UI: หน้ารายละเอียดแสดงคำว่า "ฟรี"', async ({ page }) => {
      const { tutorId } = await (await createFree(page)).json();
      await page.goto(`/#tutor-detail?tutor=${tutorId}`);
      await expect(page.locator('main').getByText('วิชาทดสอบราคา PW').first()).toBeVisible();
      await expect(page.locator('main')).toContainText('ฟรี');
    });

    test('UI: การ์ดในหน้าหาติวเตอร์แสดงราคาเป็น "ฟรี"', async ({ page }) => {
      const subject = `วิชาทดสอบราคา PW ${Date.now()}-${Math.floor(Math.random() * 1e5)}`;
      await createFree(page, { subject });
      await page.goto('/#tutors');
      const card = page.locator('.tutor-card').filter({ hasText: subject }).first();
      await expect(card).toBeVisible();
      await expect(card.locator('.pay')).toContainText('ฟรี');
    });

    test('UI: เปิดแก้ไขประกาศฟรี ช่องราคาต้องแสดง 0 ไม่ใช่ราคาอื่น', async ({ page }) => {
      const { tutorId } = await (await createFree(page)).json();
      await page.goto(`/#tutor-detail?tutor=${tutorId}`);
      await page.locator('[data-action="edit-tutor"]').first().click();
      await expect(page.locator('form[data-form="tutor-editor"] input[name="rate"]')).toHaveValue('0');
    });
  });

  test('UI: ช่องราคาไม่ยอมรับค่าว่าง ติดลบ เกิน 10,000 และทศนิยม', async ({ page }) => {
    await page.goto('/#tutor-editor');
    const input = page.locator('form[data-form="tutor-editor"] input[name="rate"]');
    for (const bad of ['', '-1', '10001', '99.5']) {
      await input.fill(bad);
      expect.soft(await validity(input), `ราคา "${bad}"`).toBe(false);
    }
    for (const ok of ['1', '250', '10000']) {
      await input.fill(ok);
      expect.soft(await validity(input), `ราคา "${ok}"`).toBe(true);
    }
  });

  test('API: แก้ราคาประกาศเดิมเป็นติดลบ → 400 และราคาเดิมไม่เปลี่ยน', async ({ page }) => {
    const { tutorId } = await (await postTutor(page, 250)).json();
    expect((await postTutor(page, -1, { id: tutorId })).status()).toBe(400);
    const { tutors } = (await (await page.request.get('/api/state')).json()).state;
    expect(tutors.find((t) => t.id === tutorId).rate).toBe(250);
  });

  test('API: ราคาที่ใช้ไม่ได้ → 400', async ({ page }) => {
    for (const bad of [-1, -0.01, 10001, 10000.01, undefined, 'abc', '1,500', '๑๐๐', {}]) {
      expect.soft((await postTutor(page, bad)).status(), `rate=${show(bad)}`).toBe(400);
    }
  });

  for (const [label, rate] of [['null', null], ['ค่าว่าง ""', ''], ['false', false], ['อาเรย์ว่าง []', []]]) {
    test(`API: ราคาเป็น ${label} ต้องถูกปฏิเสธ 400 ไม่ใช่กลายเป็นติวฟรี`, async ({ page }) => {
      expect((await postTutor(page, rate)).status()).toBe(400);
    });
  }

  test('API: ราคาทศนิยม 99.5 ต้องถูกปฏิเสธ 400 เหมือนหน้าเว็บ', async ({ page }) => {
    expect((await postTutor(page, 99.5)).status()).toBe(400);
  });

  test('UI: เปิดแก้ไขประกาศราคา 250 ช่องราคาต้องแสดง 250', async ({ page }) => {
    const { tutorId } = await (await postTutor(page, 250)).json();
    await page.goto(`/#tutor-detail?tutor=${tutorId}`);
    await page.locator('[data-action="edit-tutor"]').first().click();
    await expect(page.locator('form[data-form="tutor-editor"] input[name="rate"]')).toHaveValue('250');
  });
});
