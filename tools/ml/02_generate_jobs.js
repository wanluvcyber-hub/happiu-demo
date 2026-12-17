#!/usr/bin/env node
/*
 * 02_generate_jobs.js — รวมงานจริงจากฐานข้อมูล HappiU + สร้างงานจำลองเพิ่ม
 *
 *   node tools/ml/02_generate_jobs.js               # รวม 120 งาน, seed 43
 *   node tools/ml/02_generate_jobs.js --total 200
 *
 * ผลลัพธ์: tools/ml/data/jobs.json
 *   - ฟิลด์ระดับบนสุดตรงกับ mapJobRow() ใน server/db.js
 *   - `hidden` = คุณสมบัติแฝงของงาน (กลุ่มทักษะจริง, ต้องเจอลูกค้าแค่ไหน) ใช้ติดป้ายเท่านั้น
 * อ่านฐานข้อมูลอย่างเดียว ไม่เขียนอะไรกลับ
 */
"use strict";

const fs = require("fs");
const path = require("path");
const { makeRng, clamp, hhmm, CATEGORIES, SKILL_CLUSTERS } = require("./lib/common");

const ROOT = path.resolve(__dirname, "../..");
const args = process.argv.slice(2);
const argVal = (n, d) => { const i = args.indexOf(`--${n}`); return i >= 0 ? Number(args[i + 1]) : d; };
const TOTAL = argVal("total", 120);
const R = makeRng(argVal("seed", 43));

// หมวดงาน → กลุ่มทักษะหลัก และระดับการเจอลูกค้า (0 = ทำหลังบ้าน, 1 = หน้าร้านเต็มตัว)
const CATEGORY_INFO = {
  "ร้านอาหารและกาแฟ": { clusters: ["service"], cf: 0.85 },
  "งานในมหาวิทยาลัย": { clusters: ["office", "library", "event"], cf: 0.4 },
  "อีเวนต์": { clusters: ["event"], cf: 0.8 },
  "ออนไลน์": { clusters: ["media", "tech", "office", "teach"], cf: 0.1 },
  "บริการลูกค้า": { clusters: ["service"], cf: 0.95 },
  "งานเอกสาร": { clusters: ["office", "library"], cf: 0.2 },
  "เทคโนโลยีและไอที": { clusters: ["tech"], cf: 0.35 },
  "การตลาดและสื่อ": { clusters: ["media"], cf: 0.3 },
  "ดูแลสัตว์เลี้ยง": { clusters: ["pet"], cf: 0.35 },
  "ค้าปลีกและสต็อก": { clusters: ["retail"], cf: 0.45 },
  "สอนและการศึกษา": { clusters: ["teach"], cf: 0.6 }
};

function inferCluster(job) {
  const skills = `${job.skills},${job.requiredSkills}`.split(/[,，]/).map(s => s.trim()).filter(Boolean);
  const allowed = CATEGORY_INFO[job.category]?.clusters || Object.keys(SKILL_CLUSTERS);
  let best = allowed[0], bestScore = -1;
  for (const c of allowed) {
    const vocab = new Set([...SKILL_CLUSTERS[c].exact, ...SKILL_CLUSTERS[c].synonyms]);
    const score = skills.filter(s => vocab.has(s)).length;
    if (score > bestScore) { best = c; bestScore = score; }
  }
  return best;
}

// ---------- real jobs ----------
function loadRealJobs() {
  const { getDb } = require(path.join(ROOT, "server/db"));
  return getDb().prepare("SELECT * FROM jobs").all().map(r => ({
    id: r.id, employer: r.employer_id, title: r.title, kind: r.kind,
    jobType: r.job_type || (r.kind === "online" ? "online" : "part-time"),
    category: r.category || "", location: r.location || "", payType: r.pay_type || "hourly",
    rate: Number(r.rate), distance: Number(r.distance || 0),
    status: "live", // ใช้เนื้อหางานทุกสถานะเป็นข้อมูลเทรน
    original_status: r.status,
    description: r.description || "", skills: r.skills || "", requiredSkills: r.required_skills || "",
    requiredMajor: r.required_major || "", shifts: JSON.parse(r.shifts_json || "[]"), source: "real"
  }));
}

// ---------- synthetic job templates ----------
const TEMPLATES = {
  service: { cats: ["ร้านอาหารและกาแฟ", "บริการลูกค้า"], titles: ["พนักงานร้านชานม", "บาริสต้าพาร์ตไทม์", "พนักงานเสิร์ฟร้านหมูกระทะ", "แคชเชียร์ร้านสะดวกซื้อ", "พนักงานรับออเดอร์ร้านไก่ทอด", "พนักงานต้อนรับร้านบุฟเฟต์"],
             locs: ["หน้ามอ ประตู 1", "ถนนสายหลังมอ", "ตลาดโต้รุ่งหลังมอ", "ร้านในโซนหอพักนอก", "เซ็นทรัลพิษณุโลก", "ท็อปแลนด์พลาซ่า"],
             rate: [55, 75], kinds: [["near", 1]], times: "evening" },
  retail:  { cats: ["ค้าปลีกและสต็อก"], titles: ["ผู้ช่วยแพ็กของร้านออนไลน์", "พนักงานเติมสินค้า", "ผู้ช่วยนับสต็อกร้านเครื่องเขียน", "พนักงานคลังสินค้าพาร์ตไทม์"],
             locs: ["มินิมาร์ตประตู 5", "โกดังร้านออนไลน์ ต.ท่าโพธิ์", "ร้านเครื่องเขียนหน้ามอ", "แม็คโคร พิษณุโลก"], rate: [60, 80], kinds: [["near", 1]], times: "mixed" },
  office:  { cats: ["งานเอกสาร", "งานในมหาวิทยาลัย", "ออนไลน์"], titles: ["ผู้ช่วยคีย์ข้อมูลแบบสอบถาม", "ผู้ช่วยธุรการคณะ", "ผู้ช่วยจัดแฟ้มเอกสารงานทะเบียน", "ผู้ช่วยทำรายงาน Excel", "ผู้ช่วยสแกนเอกสารเป็น PDF"],
             locs: ["อาคารเอกาทศรถ", "สำนักงานคณะ", "กองบริการการศึกษา", "ออนไลน์"], rate: [65, 90], kinds: [["campus", 3], ["online", 2]], times: "day" },
  media:   { cats: ["การตลาดและสื่อ", "ออนไลน์"], titles: ["ผู้ช่วยทำคอนเทนต์เพจร้าน", "ตัดต่อคลิปรีวิวร้านอาหาร", "ผู้ช่วยถ่ายภาพสินค้า", "ออกแบบโปสเตอร์โปรโมชัน", "แอดมินเพจและเขียนแคปชัน"],
             locs: ["ออนไลน์", "สตูดิโอหน้ามอ", "ร้านคาเฟ่หลังมอ"], rate: [80, 130], kinds: [["online", 3], ["near", 1]], times: "flex" },
  tech:    { cats: ["เทคโนโลยีและไอที", "ออนไลน์"], titles: ["ผู้ช่วย IT Support คณะ", "ผู้ช่วยดูแลห้องแล็บคอมพิวเตอร์", "ผู้ช่วยอัปเดตเว็บไซต์ร้าน", "ผู้ช่วยทดสอบระบบสั่งอาหาร"],
             locs: ["ศูนย์คอมพิวเตอร์", "ห้องแล็บคณะวิศวะ", "ออนไลน์"], rate: [85, 140], kinds: [["campus", 2], ["online", 2]], times: "day" },
  teach:   { cats: ["สอนและการศึกษา", "ออนไลน์"], titles: ["ติวเตอร์คณิต ม.ต้น", "ผู้ช่วยสอนภาษาอังกฤษเด็กประถม", "ติวฟิสิกส์ออนไลน์", "พี่เลี้ยงทำการบ้านเด็ก", "ผู้ช่วยทำชีทสรุปติวสอบ"],
             locs: ["บ้านผู้ปกครอง ต.ท่าทอง", "สถาบันกวดวิชาในเมือง", "ออนไลน์", "โรงเรียนใกล้มอ"], rate: [100, 200], kinds: [["near", 2], ["online", 2]], times: "evening" },
  event:   { cats: ["อีเวนต์", "งานในมหาวิทยาลัย"], titles: ["สตาฟงานวิ่งการกุศล", "ทีมลงทะเบียนงานสัมมนา", "ผู้ช่วยจัดบูธงานแฟร์", "สตาฟงานคอนเสิร์ตในมอ", "ผู้ช่วยจัดสถานที่งานรับปริญญา"],
             locs: ["สนามกีฬามหาวิทยาลัย", "หอประชุมมหาวิทยาลัย", "เซ็นทรัลพิษณุโลก", "ศูนย์ประชุมในเมือง"], rate: [70, 110], kinds: [["campus", 2], ["near", 2]], times: "weekend" },
  pet:     { cats: ["ดูแลสัตว์เลี้ยง"], titles: ["ผู้ช่วยร้านอาบน้ำตัดขนสัตว์", "พี่เลี้ยงพาหมาเดินเล่น", "ผู้ช่วยคลินิกสัตว์ช่วงเย็น", "ผู้ช่วยคาเฟ่แมว"],
             locs: ["คลินิกสัตว์หน้ามอ", "คาเฟ่แมวในเมือง", "หมู่บ้านใกล้มอ"], rate: [65, 95], kinds: [["near", 1]], times: "mixed" },
  library: { cats: ["งานในมหาวิทยาลัย", "งานเอกสาร"], titles: ["ผู้ช่วยจัดชั้นหนังสือ", "ผู้ช่วยบริการยืมคืน", "ผู้ช่วยลงรายการหนังสือใหม่"],
             locs: ["หอสมุดมหาวิทยาลัย", "ห้องสมุดคณะ"], rate: [60, 80], kinds: [["campus", 1]], times: "day" }
};
const DAYS_WK = ["จันทร์", "อังคาร", "พุธ", "พฤหัสบดี", "ศุกร์"];
const DAYS_WE = ["เสาร์", "อาทิตย์"];

function makeShifts(timeType, id) {
  const n = R.weighted([[1, 3], [2, 4], [3, 2]]);
  const out = [];
  for (let i = 0; i < n; i++) {
    const t = timeType === "mixed" ? R.pick(["evening", "day", "weekend"]) : timeType === "flex" ? R.pick(["evening", "weekend", "day"]) : timeType;
    let day, start, dur;
    if (t === "evening") { day = R.pick([...DAYS_WK, ...DAYS_WK, ...DAYS_WE]); start = R.pick([16 * 60 + 30, 17 * 60, 18 * 60]); dur = R.pick([120, 180, 240]); }
    else if (t === "day") { day = R.pick(DAYS_WK); start = R.pick([9 * 60, 10 * 60, 13 * 60, 14 * 60]); dur = R.pick([120, 180]); }
    else { day = R.pick(DAYS_WE); start = R.pick([8 * 60, 9 * 60, 13 * 60, 16 * 60]); dur = R.pick([240, 300, 480]); }
    const end = Math.min(start + dur, 22 * 60);
    out.push({ id: `${id}-S${i + 1}`, day, start: hhmm(start), end: hhmm(end), capacity: R.randInt(1, 4) });
  }
  return out;
}

function makeSyntheticJob(i) {
  const cluster = R.weighted([["service", 16], ["retail", 9], ["office", 14], ["media", 12], ["tech", 8], ["teach", 13], ["event", 12], ["pet", 6], ["library", 6]]);
  const T = TEMPLATES[cluster];
  const kind = R.weighted(T.kinds);
  const category = kind === "online" && T.cats.includes("ออนไลน์") && R.chance(0.5) ? "ออนไลน์" : R.pick(T.cats.filter(c => c !== "ออนไลน์")) || T.cats[0];
  const cl = SKILL_CLUSTERS[cluster];
  const skills = R.sample(cl.exact, R.randInt(1, Math.min(3, cl.exact.length)));
  if (R.chance(0.2)) skills.push(R.pick(cl.synonyms)); // ผู้จ้างบางคนเขียนคำไม่มาตรฐาน
  const required = R.chance(0.25) ? skills[0] : "";
  const distance = kind === "online" ? 0 : kind === "campus" ? +R.rand().toFixed(1) * 0.9 + 0.2 : +clamp(Math.abs(R.gauss(2.2, 2.2)), 0.4, 12).toFixed(1);
  const payType = cluster === "media" && R.chance(0.3) ? "fixed" : "hourly";
  const rate = payType === "fixed" ? R.pick([300, 400, 500, 800]) : Math.round(R.randInt(T.rate[0], T.rate[1]) / 5) * 5;
  const id = `SIMJ-${String(i).padStart(3, "0")}`;
  return {
    id, employer: `sim-emp-${R.randInt(1, 40)}`, title: R.pick(T.titles), kind,
    jobType: kind === "online" ? "online" : "part-time", category,
    location: kind === "online" ? "ออนไลน์" : R.pick(T.locs.filter(l => l !== "ออนไลน์")),
    payType, rate, distance: Math.round(distance * 10) / 10, status: "live",
    description: "", skills: skills.join(", "), requiredSkills: required,
    requiredMajor: cluster === "tech" && R.chance(0.15) ? "วิศวกรรมคอมพิวเตอร์" : "",
    shifts: makeShifts(T.times, id), source: "synthetic", _cluster: cluster
  };
}

// ---------- run ----------
const real = loadRealJobs();
const synthetic = Array.from({ length: Math.max(0, TOTAL - real.length) }, (_, i) => makeSyntheticJob(i + 1));
const jobs = [...real, ...synthetic].map(j => {
  const cluster = j._cluster || inferCluster(j);
  delete j._cluster;
  const cf = clamp((CATEGORY_INFO[j.category]?.cf ?? 0.5) + R.gauss(0, 0.1) - (j.kind === "online" ? 0.3 : 0), 0, 1);
  return { ...j, hidden: { cluster, customer_facing: +cf.toFixed(2) } };
});

const out = path.join(__dirname, "data", "jobs.json");
fs.mkdirSync(path.dirname(out), { recursive: true });
fs.writeFileSync(out, JSON.stringify({ meta: { total: jobs.length, real: real.length, synthetic: synthetic.length,
  note: "hidden.* = latent job attributes for labeling only" }, jobs }, null, 1));

const count = f => jobs.reduce((m, j) => { const k = f(j); m[k] = (m[k] || 0) + 1; return m; }, {});
console.log(`wrote ${jobs.length} jobs (${real.length} real + ${synthetic.length} synthetic) → ${path.relative(ROOT, out)}`);
console.log("category:", count(j => j.category));
console.log("kind:", count(j => j.kind), "| cluster:", count(j => j.hidden.cluster));
console.log("distance>3km:", jobs.filter(j => j.distance > 3).length, "| fixed-pay:", jobs.filter(j => j.payType === "fixed").length,
  "| unknown category:", jobs.filter(j => !CATEGORIES.includes(j.category)).length);
