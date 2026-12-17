#!/usr/bin/env node
/*
 * 01_generate_students.js — สร้างนิสิต มน. จำลองสำหรับเทรน AI แนะนำงาน
 *
 *   node tools/ml/01_generate_students.js            # 1000 คน, seed 42
 *   node tools/ml/01_generate_students.js --n 2000 --seed 7
 *
 * ผลลัพธ์: tools/ml/data/students.json
 *   - ฟิลด์ระดับบนสุดตรงกับตาราง `students` ใน server/schema.sql
 *     (code, name, nick, year, faculty, major, intro, skills, experience,
 *      interests, availability, schedule) → ใช้กับ m1-matching.js ได้ทันที
 *   - `hidden` = ความชอบซ่อน ที่ "ห้าม" ใช้เป็นฟีเจอร์ของโมเดล
 *     ใช้ตอนสร้างป้ายคำตอบเท่านั้น เพื่อไม่ให้ป้ายวนกลับเป็นสูตรของฟีเจอร์เอง
 *
 * ไม่เขียนอะไรลงฐานข้อมูลของแอป
 */
"use strict";

const fs = require("fs");
const path = require("path");
const vm = require("vm");

const ROOT = path.resolve(__dirname, "../..");
const OUT_DIR = path.join(__dirname, "data");

// ---------- args + seeded RNG ----------
const args = process.argv.slice(2);
const argVal = (name, def) => {
  const i = args.indexOf(`--${name}`);
  return i >= 0 ? Number(args[i + 1]) : def;
};
const N = argVal("n", 1000);
const SEED = argVal("seed", 42);

function mulberry32(a) {
  return function () {
    a |= 0; a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const rand = mulberry32(SEED);
const pick = arr => arr[Math.floor(rand() * arr.length)];
const chance = p => rand() < p;
const randInt = (lo, hi) => lo + Math.floor(rand() * (hi - lo + 1));
function gauss(mu = 0, sd = 1) {
  const u = 1 - rand(), v = rand();
  return mu + sd * Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v);
}
const clamp = (x, lo, hi) => Math.max(lo, Math.min(hi, x));
function weighted(entries) { // [[value, weight], ...]
  const total = entries.reduce((s, [, w]) => s + w, 0);
  let r = rand() * total;
  for (const [v, w] of entries) { if ((r -= w) <= 0) return v; }
  return entries[entries.length - 1][0];
}
function sample(arr, k) {
  const a = arr.slice();
  for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(rand() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; }
  return a.slice(0, k);
}

// ---------- real taxonomy from the app ----------
function loadNuFaculties() {
  const code = fs.readFileSync(path.join(ROOT, "js/data/nu-faculties.js"), "utf8");
  const sandbox = {}; sandbox.globalThis = sandbox;
  vm.createContext(sandbox); vm.runInContext(code, sandbox);
  return sandbox.HappiUFaculties.NU_FACULTIES;
}
const FACULTIES = loadNuFaculties();

const { CATEGORIES, SKILL_CLUSTERS } = require("./lib/common");

// คณะ → กลุ่มทักษะที่ถนัด (น้ำหนัก) + สัดส่วนนิสิต
const FACULTY_PROFILE = {
  "คณะวิทยาศาสตร์":                                  { w: 10, clusters: { tech: 3, office: 2, teach: 2, library: 1 } },
  "คณะวิศวกรรมศาสตร์":                                { w: 10, clusters: { tech: 4, teach: 2, event: 1, office: 1 } },
  "คณะบริหารธุรกิจ เศรษฐศาสตร์และการสื่อสาร":            { w: 12, clusters: { media: 3, service: 3, office: 2, retail: 1 } },
  "คณะมนุษยศาสตร์":                                  { w: 8,  clusters: { teach: 3, media: 2, office: 2, library: 2 } },
  "คณะสังคมศาสตร์":                                  { w: 7,  clusters: { office: 2, event: 2, service: 2, media: 1 } },
  "คณะนิติศาสตร์":                                    { w: 4,  clusters: { office: 3, library: 2, teach: 1 } },
  "คณะศึกษาศาสตร์":                                  { w: 8,  clusters: { teach: 4, event: 2, library: 1 } },
  "คณะเกษตรศาสตร์ ทรัพยากรธรรมชาติและสิ่งแวดล้อม":      { w: 5,  clusters: { pet: 3, retail: 2, service: 1 } },
  "คณะสถาปัตยกรรมศาสตร์ ศิลปะและการออกแบบ":            { w: 5,  clusters: { media: 4, event: 1 } },
  "คณะโลจิสติกส์และดิจิทัลซัพพลายเชน":                 { w: 4,  clusters: { retail: 3, office: 2, tech: 1 } },
  "คณะแพทยศาสตร์":                                   { w: 3,  clusters: { teach: 3, office: 1 } },
  "คณะทันตแพทยศาสตร์":                                { w: 2,  clusters: { teach: 2, office: 1 } },
  "คณะเภสัชศาสตร์":                                  { w: 3,  clusters: { teach: 2, service: 1, retail: 1 } },
  "คณะพยาบาลศาสตร์":                                 { w: 4,  clusters: { service: 2, teach: 1, pet: 1 } },
  "คณะสหเวชศาสตร์":                                  { w: 4,  clusters: { service: 2, teach: 1, event: 1 } },
  "คณะสาธารณสุขศาสตร์":                               { w: 4,  clusters: { office: 2, event: 2, service: 1 } },
  "คณะวิทยาศาสตร์การแพทย์":                            { w: 4,  clusters: { teach: 2, office: 1, library: 1 } },
  "วิทยาลัยนานาชาติ (NUIC)":                          { w: 3,  clusters: { teach: 3, media: 2, service: 2 } }
};
// สายที่เรียนหนัก → มีคาบมากและเวลาว่างน้อย
const HEAVY_FACULTIES = new Set(["คณะแพทยศาสตร์", "คณะทันตแพทยศาสตร์", "คณะเภสัชศาสตร์", "คณะพยาบาลศาสตร์", "คณะวิศวกรรมศาสตร์", "คณะสถาปัตยกรรมศาสตร์ ศิลปะและการออกแบบ"]);

// ---------- names ----------
const FIRST_NAMES = [
  ["กิตติพงศ์","กิต"],["ณัฐธิดา","ณัฐ"],["ภูริณัฐ","ภู"],["ชญานิษฐ์","นิษฐ์"],["ธนกฤต","กฤต"],["พิชญาภา","พาย"],
  ["วรเมธ","เมธ"],["กมลชนก","กมล"],["ศุภวิชญ์","วิชญ์"],["อภิชญา","แพร"],["จิรภัทร","ภัทร"],["ปวีณ์ธิดา","ปอ"],
  ["รัชชานนท์","นนท์"],["สุพิชฌาย์","พิชญ์"],["ณภัทร","ภัท"],["ภัทรานิษฐ์","ฟ้า"],["พีรพัฒน์","พี"],["ชนกนันท์","นันท์"],
  ["ธีรภัทร","ธีร์"],["ณิชาภัทร","ณิชา"],["ก้องภพ","ก้อง"],["มณีรัตน์","มณี"],["ปฐมพงศ์","พงศ์"],["ศศิประภา","ศศิ"],
  ["อานนท์","อาร์ม"],["นภัสสร","นัท"],["ชยุตม์","ยุต"],["กรกนก","กนก"],["พชรพล","พชร"],["ลลิตา","ลิลลี่"],
  ["สัณหณัฐ","ซัน"],["พิมพ์ชนก","ชนก"],["วิศรุต","รุต"],["ฐิติมา","ติม"],["นวพล","พล"],["กัญญารัตน์","กัญ"],
  ["สรวิชญ์","สร"],["ปิยธิดา","ปิย"],["อัครวินท์","วิน"],["ชลธิชา","ชล"],["ธนวัฒน์","ต้น"],["สุภัสสรา","มายด์"],
  ["ปัณณวัฒน์","ปัณ"],["เบญจมาศ","เบญ"],["ศิวกร","ศิว"],["รินรดา","ริน"],["ภาณุพงศ์","ภาณุ"],["ธัญชนก","แตงโม"],
  ["กฤษดา","ดา"],["วรัญญา","ปิ่น"],["ชินวัตร","ชิน"],["อรนิชา","ออม"],["ณัฐวุฒิ","บอส"],["พรรณนิภา","แพรวา"],
  ["ธนากร","เบียร์"],["สุธาสินี","ใบเตย"],["จักรพันธ์","แจ็ค"],["ปาริชาต","ปา"],["ศุภกร","กร"],["มัทนา","มุก"]
];
const LAST_NAMES = [
  "วงศ์สุวรรณ","เจริญสุข","แสงทอง","ศรีสวัสดิ์","มั่นคง","อินทร์แก้ว","รุ่งเรือง","สุขสวัสดิ์","จันทรัตน์","พงษ์ไพบูลย์",
  "คำดี","นาคประเสริฐ","ธรรมรักษ์","ไชยวัฒน์","บุญมี","สุวรรณภูมิ","เพชรรัตน์","ทวีทรัพย์","กิตติคุณ","รัตนโชติ",
  "สมบูรณ์","อัครเดช","เลิศล้ำ","ประเสริฐศรี","โชคชัย","ทองดี","ปัญญาวงศ์","ศรีพิษณุ","นาคสวัสดิ์","แก้วมณี",
  "บุญเรือง","พรหมมา","ชัยมงคล","อุดมสุข","จันทร์หอม","สิทธิโชค","มีสุข","วัฒนกุล","ศักดิ์ดี","ปานทอง"
];

// ---------- time helpers ----------
const WEEKDAYS = ["จันทร์", "อังคาร", "พุธ", "พฤหัสบดี", "ศุกร์"];
const WEEKEND = ["เสาร์", "อาทิตย์"];
const hhmm = m => `${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`;
const COURSE_POOL = [
  ["การสื่อสารภาษาอังกฤษ","ENG101"],["คณิตศาสตร์ทั่วไป","MTH102"],["การคิดเชิงวิเคราะห์","GEN111"],["เทคโนโลยีดิจิทัล","COM105"],
  ["สถิติเบื้องต้น","STA101"],["จิตวิทยาทั่วไป","PSY101"],["ภาษาไทยเพื่อการสื่อสาร","THA101"],["วิชาเอกบังคับ 1","MAJ201"],
  ["วิชาเอกบังคับ 2","MAJ202"],["ปฏิบัติการวิชาเอก","MAJ210"],["สัมมนา","MAJ401"],["โครงงาน","MAJ491"],["วิชาเลือกเสรี","FRE301"]
];
const ROOMS = ["QS 2101","SC 1204","EN 4102","CIT 201","HU 3302","BEC 1105","AG 1102","PH 2201","LAW 1101","ED 2203"];

function makeSchedule(year, heavy, idx) {
  // ปี 1–2 เรียนเยอะ ปี 4 น้อย, สายหนักเพิ่มคาบ
  const base = { 1: 8, 2: 8, 3: 6, 4: 4 }[year] + (heavy ? 3 : 0);
  const nBlocks = clamp(Math.round(gauss(base, 1.5)), 2, 13);
  const occupied = {}; WEEKDAYS.forEach(d => (occupied[d] = []));
  const schedule = [];
  let tries = 0;
  while (schedule.length < nBlocks && tries++ < 200) {
    const day = pick(WEEKDAYS);
    const start = pick([8 * 60, 9 * 60, 10 * 60, 13 * 60, 14 * 60, 15 * 60, heavy ? 16 * 60 : 13 * 60]);
    const dur = pick([120, 120, 180]);
    const end = Math.min(start + dur, 18 * 60);
    if (occupied[day].some(([s, e]) => start < e && end > s)) continue;
    occupied[day].push([start, end]);
    const [course, code] = pick(COURSE_POOL);
    schedule.push({ id: `cls-sim-${idx}-${schedule.length + 1}`, day, start: hhmm(start), end: hhmm(end),
      course, code, room: pick(ROOMS), section: String(randInt(1, 3)) });
  }
  schedule.sort((a, b) => WEEKDAYS.indexOf(a.day) - WEEKDAYS.indexOf(b.day) || a.start.localeCompare(b.start));
  return { schedule, occupied };
}

function makeAvailability(occupied, hidden) {
  // เวลาว่างต้องไม่ทับตารางเรียน; ความชอบซ่อน (weekend_only / night_ok) กำหนดรูปแบบ
  const slots = [];
  if (!hidden.weekend_only) {
    for (const d of WEEKDAYS) {
      if (!chance(0.6)) continue;
      const lastClass = Math.max(0, ...occupied[d].map(([, e]) => e));
      // ช่องว่างกลางวันระหว่างคาบ (บางคน)
      if (chance(0.25)) {
        const busy = occupied[d].slice().sort((a, b) => a[0] - b[0]);
        for (let i = 0; i + 1 < busy.length; i++) {
          if (busy[i + 1][0] - busy[i][1] >= 120) { slots.push([d, busy[i][1], busy[i + 1][0]]); break; }
        }
      }
      const start = Math.max(lastClass + 30, pick([16 * 60 + 30, 17 * 60, 17 * 60]));
      const end = hidden.night_ok ? pick([21 * 60, 22 * 60]) : pick([19 * 60 + 30, 20 * 60]);
      if (end - start >= 90) slots.push([d, start, end]);
    }
  }
  for (const d of WEEKEND) {
    if (hidden.weekend_only ? chance(0.95) : chance(0.55)) {
      const start = pick([8 * 60, 9 * 60, 10 * 60, 13 * 60]);
      slots.push([d, start, Math.min(start + pick([4, 6, 8, 9]) * 60, 21 * 60)]);
    }
  }
  if (!slots.length) slots.push(["เสาร์", 9 * 60, 17 * 60]);
  const order = [...WEEKDAYS, ...WEEKEND];
  slots.sort((a, b) => order.indexOf(a[0]) - order.indexOf(b[0]) || a[1] - b[1]);
  return slots.map(([d, s, e]) => `${d} ${hhmm(s)}–${hhmm(e)}`).join(", ");
}

// ---------- hidden preferences (NOT model features) ----------
function makeHidden(year, heavy) {
  const money_need = clamp(gauss(0.5, 0.25), 0, 1);           // ต้องการเงินมากแค่ไหน
  return {
    archetype: null,                                            // เติมทีหลัง
    likes_customer_facing: +clamp(gauss(0, 0.55), -1, 1).toFixed(2), // -1 = เกลียดหน้าร้าน, +1 = ชอบคุยคน
    has_vehicle: chance(year >= 3 ? 0.7 : 0.45),                // ไม่มีรถ → งานไกลแทบไม่ไป
    max_distance_km: 0,                                         // เติมด้านล่าง
    money_need: +money_need.toFixed(2),
    min_hourly: Math.round(clamp(gauss(60 + 30 * money_need, 10), 45, 130) / 5) * 5,
    prefers_online: chance(heavy ? 0.45 : 0.25),
    weekend_only: chance(heavy ? 0.35 : 0.12),
    night_ok: chance(0.4),
    wants_career_related: chance(year >= 3 ? 0.55 : 0.25),      // อยากได้งานตรงสายเพื่อพอร์ต
    picky: +clamp(gauss(0.5, 0.2), 0, 1).toFixed(2),            // เลือกงานจุกจิกแค่ไหน (ใช้ตอนติดป้าย)
    noise_seed: Math.floor(rand() * 1e9)
  };
}

// ---------- intro / experience templates ----------
const EXP_BY_CLUSTER = {
  office: ["เคยช่วยงานธุรการที่สำนักงานคณะช่วงปิดเทอม", "เคยคีย์ข้อมูลแบบสอบถามให้อาจารย์"],
  media: ["ดูแลเพจชมรมของคณะ", "เคยรับถ่ายรูปรับปริญญาให้รุ่นพี่", "ทำคลิปลง TikTok ยอดวิวหลักหมื่น"],
  service: ["เคยทำร้านกาแฟหน้ามอช่วงปิดเทอม", "ช่วยที่บ้านขายของหน้าร้าน", "เคยเป็นพนักงานเสิร์ฟร้านชาบู"],
  retail: ["เคยแพ็กของให้ร้านออนไลน์ของญาติ", "เคยทำพาร์ตไทม์ร้านสะดวกซื้อ"],
  tech: ["ทำโปรเจกต์เว็บไซต์ในรายวิชา", "เคยช่วยลงโปรแกรมและซ่อมคอมให้เพื่อนในหอ", "ฝึกงานฝ่าย IT ช่วงซัมเมอร์"],
  teach: ["รับติวน้อง ม.ปลาย ที่บ้าน", "เป็นพี่เลี้ยงค่ายวิชาการของคณะ"],
  event: ["เป็นสตาฟงานรับน้องและงานกีฬามหาวิทยาลัย", "เคยช่วยจัดบูธงานแฟร์ที่เซ็นทรัลพิษณุโลก"],
  pet: ["เลี้ยงหมาแมวที่บ้าน 3 ตัว", "เคยช่วยงานคลินิกสัตว์ช่วงปิดเทอม"],
  library: ["เคยช่วยงานห้องสมุดคณะ", "เป็นกรรมการชมรมรักการอ่าน"]
};

function buildStudent(i) {
  const faculty = weighted(FACULTIES.filter(f => FACULTY_PROFILE[f.faculty]).map(f => [f, FACULTY_PROFILE[f.faculty].w]));
  const prof = FACULTY_PROFILE[faculty.faculty];
  const heavy = HEAVY_FACULTIES.has(faculty.faculty);
  const year = weighted([[1, 30], [2, 28], [3, 25], [4, 17]]);
  const major = pick(faculty.majors);
  const [first, nick] = pick(FIRST_NAMES);
  const last = pick(LAST_NAMES);
  const hidden = makeHidden(year, heavy);
  hidden.max_distance_km = hidden.has_vehicle ? randInt(5, 15) : +(clamp(gauss(1.8, 0.8), 0.5, 4)).toFixed(1);

  // กลุ่มทักษะหลัก 1–2 กลุ่มตามคณะ + บางคนมีงานอดิเรกนอกสาย
  const clusterW = Object.entries(prof.clusters);
  const main = weighted(clusterW);
  const clusters = [main];
  if (chance(0.6)) { const c2 = weighted(clusterW.filter(([c]) => c !== main)); if (c2) clusters.push(c2); }
  if (chance(0.25)) clusters.push(pick(Object.keys(SKILL_CLUSTERS)));
  const uniq = [...new Set(clusters)];
  hidden.archetype = main;
  hidden.clusters = uniq; // กลุ่มทักษะจริง (ใช้ติดป้ายเท่านั้น)

  const skills = new Set();
  for (const c of uniq) {
    const cl = SKILL_CLUSTERS[c];
    const k = c === main ? randInt(2, 4) : randInt(1, 2);
    // ~45% ใช้คำพ้องที่ไม่ตรงกับคำในประกาศ → สูตรเดิมแบบ exact match จะพลาด
    for (let j = 0; j < k; j++) skills.add(chance(0.45) ? pick(cl.synonyms) : pick(cl.exact));
  }
  if (chance(0.15)) skills.clear(); // นิสิตบางคนยังไม่กรอกทักษะ (cold-start profile)

  // ความสนใจ = หมวดงานจริง; ส่วนใหญ่ตามสาย แต่มีคนสนใจนอกสาย และบางคนไม่กรอก
  const interests = new Set();
  if (!chance(0.1)) {
    uniq.forEach(c => interests.add(pick(SKILL_CLUSTERS[c].cats)));
    if (hidden.prefers_online) interests.add("ออนไลน์");
    if (chance(0.3)) interests.add(pick(CATEGORIES));
  }

  const { schedule, occupied } = makeSchedule(year, heavy, i);
  const availability = makeAvailability(occupied, hidden);
  const exp = uniq.flatMap(c => chance(0.6) ? [pick(EXP_BY_CLUSTER[c])] : []);
  const code = `${70 - year}${String(randInt(0, 9))}9${String(i).padStart(4, "0")}`; // 8 หลัก, ไม่ชนกับ seed 6631xxxx

  return {
    id: `sim-${String(i).padStart(4, "0")}`,
    code,
    name: `${first} ${last}`,
    nick,
    year,
    faculty: faculty.faculty,
    major,
    intro: `นิสิตปี ${year} ${major} ${skills.size ? "ถนัด" + [...skills].slice(0, 2).join(" และ ") : "พร้อมเรียนรู้งานใหม่"}`,
    skills: [...skills].join(", "),
    experience: exp.join(" · "),
    interests: [...interests],
    availability,
    schedule,
    hidden
  };
}

// ---------- run ----------
const students = Array.from({ length: N }, (_, i) => buildStudent(i + 1));
fs.mkdirSync(OUT_DIR, { recursive: true });
const outPath = path.join(OUT_DIR, "students.json");
fs.writeFileSync(outPath, JSON.stringify({ meta: { n: N, seed: SEED, generated_by: "01_generate_students.js",
  note: "hidden.* = latent preferences for labeling only; never use as model features" }, students }, null, 1));

// ---------- summary ----------
const count = (f) => students.reduce((m, s) => { const k = f(s); m[k] = (m[k] || 0) + 1; return m; }, {});
const avg = (f) => (students.reduce((s, x) => s + f(x), 0) / N).toFixed(2);
console.log(`wrote ${N} students → ${path.relative(ROOT, outPath)}`);
console.log("year:", count(s => s.year));
console.log("archetype:", count(s => s.hidden.archetype));
console.log("top faculties:", Object.entries(count(s => s.faculty)).sort((a, b) => b[1] - a[1]).slice(0, 6));
console.log("avg classes/week:", avg(s => s.schedule.length), "| avg skills:", avg(s => s.skills ? s.skills.split(", ").length : 0));
console.log("empty skills:", students.filter(s => !s.skills).length, "| empty interests:", students.filter(s => !s.interests.length).length);
console.log("no vehicle:", students.filter(s => !s.hidden.has_vehicle).length, "| weekend_only:", students.filter(s => s.hidden.weekend_only).length,
  "| prefers_online:", students.filter(s => s.hidden.prefers_online).length);
console.log("unique codes:", new Set(students.map(s => s.code)).size);
