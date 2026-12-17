#!/usr/bin/env node
/*
 * 05_build_features.js — สร้างตารางฟีเจอร์สำหรับเทรน จาก "ข้อมูลที่ระบบเห็นจริง" เท่านั้น
 *
 *   node tools/ml/05_build_features.js
 *
 * อ่าน data/{students,jobs}.json, data/pairs.csv, models/skill_embeddings.json
 * เขียน data/features.csv
 *
 * กฎสำคัญ: ห้ามแตะ student.hidden / job.hidden / utility / reason
 * ฟังก์ชัน pairFeatures() ตั้งใจให้ย้ายไปใช้ใน server ได้ตรงๆ (ใช้แค่ m1 + embeddings)
 */
"use strict";

const fs = require("fs");
const path = require("path");
const { toMin, CATEGORIES } = require("./lib/common");

const ROOT = path.resolve(__dirname, "../..");
const M1 = require(path.join(ROOT, "js/modules/m1-matching.js"));
const DATA = path.join(__dirname, "data");

const EMB = JSON.parse(fs.readFileSync(path.join(__dirname, "models/skill_embeddings.json"), "utf8")).vectors;
const splitSkills = t => String(t || "").split(/[,，]/).map(s => s.trim()).filter(Boolean);
const dot = (a, b) => { let s = 0; for (let i = 0; i < a.length; i++) s += a[i] * b[i]; return s; };
function sim(a, b) {
  if (a === b) return 1;
  const va = EMB[a], vb = EMB[b];
  return va && vb ? dot(va, vb) : 0;
}
const maxSim = (term, list) => list.reduce((m, x) => Math.max(m, sim(term, x)), 0);

const FRONTLINE_ANCHORS = ["บริการลูกค้า", "สื่อสาร"];
const SHORT_DAYS = new Set(["เสาร์", "อาทิตย์"]);

function hourlyEquivalent(job) {
  if (job.payType !== "fixed") return job.rate;
  const hrs = job.shifts.reduce((s, sh) => s + (toMin(sh.end) - toMin(sh.start)) / 60, 0) || 4;
  return job.rate / hrs;
}

// ค่าที่ขึ้นกับนิสิตอย่างเดียว คำนวณครั้งเดียวต่อคน
function studentContext(st) {
  const skills = splitSkills(st.skills);
  const clauses = M1.parseAvailabilityClauses(st.availability);
  let availHours = 0, weekdayClauses = 0;
  for (const c of clauses) {
    const hrs = Math.max(0, ((c.time?.before ?? 0) - (c.time?.after ?? 0)) / 60);
    availHours += hrs * c.days.length;
    weekdayClauses += c.days.filter(d => !SHORT_DAYS.has(d)).length;
  }
  return {
    skills,
    n_skills: skills.length,
    n_interests: st.interests.length,
    year: st.year,
    n_classes: st.schedule.length,
    avail_hours_week: availHours,
    avail_weekend_only: clauses.length && weekdayClauses === 0 ? 1 : 0,
    frontline_affinity: skills.length ? Math.max(...FRONTLINE_ANCHORS.map(a => maxSim(a, skills))) : 0,
    interested_online: st.interests.includes("ออนไลน์") ? 1 : 0
  };
}

function pairFeatures(st, sc, job, catAvgPay, state) {
  const m = M1.computeJobMatch(st, job, state);
  const jobSkills = splitSkills(job.skills);
  const req = splitSkills(job.requiredSkills);
  const sims = sc.skills.length ? jobSkills.map(js => maxSim(js, sc.skills)) : [];
  const exact = m.skillMatches.filter(x => x.status === "exact").length;
  const pay = hourlyEquivalent(job);
  const catSim = sc.skills.length ? maxSim(job.category, sc.skills) : 0;
  const interestCatSim = st.interests.length ? maxSim(job.category, st.interests) : 0;
  const f = {
    // เวลา
    n_shifts: job.shifts.length,
    n_school_free: job.shifts.length - m.conflictingShifts.length,
    n_fit_shifts: m.nonConflictingShifts.length,
    fit_ratio: job.shifts.length ? m.nonConflictingShifts.length / job.shifts.length : 0,
    conflict_only: m.conflictOnly ? 1 : 0,
    // ทักษะ
    n_job_skills: jobSkills.length,
    exact_ratio: jobSkills.length ? exact / jobSkills.length : 0,
    sem_mean: sims.length ? sims.reduce((a, b) => a + b, 0) / sims.length : 0,
    sem_max: sims.length ? Math.max(...sims) : 0,
    sem_min: sims.length ? Math.min(...sims) : 0,
    skill_cat_sim: catSim,
    missing_required_sem: req.filter(r => (sc.skills.length ? maxSim(r, sc.skills) : 0) < 0.5).length, // bge-m3: คู่พ้อง ~0.57, คู่มั่ว ~0.42
    major_mismatch: job.requiredMajor && job.requiredMajor !== st.major ? 1 : 0,
    // ความสนใจ
    interest_score: m.breakdown.interests / 20,
    interest_cat_sim: interestCatSim,
    // ที่ตั้ง / ค่าจ้าง
    is_online: job.kind === "online" ? 1 : 0,
    is_campus: job.kind === "campus" ? 1 : 0,
    distance_km: job.distance,
    hourly_pay: pay,
    pay_vs_cat: pay / (catAvgPay[job.category] || 75),
    online_x_interest: (job.kind === "online" ? 1 : 0) * sc.interested_online,
    // นิสิต (ช่วยให้โมเดลปรับน้ำหนักตามคน)
    year: sc.year,
    n_skills: sc.n_skills,
    n_interests: sc.n_interests,
    n_classes: sc.n_classes,
    avail_hours_week: sc.avail_hours_week,
    avail_weekend_only: sc.avail_weekend_only,
    frontline_affinity: sc.frontline_affinity,
    // สูตรเดิมเป็นฟีเจอร์หนึ่งด้วย (โมเดลต้องเก่งกว่า ไม่ใช่ทิ้งของเดิม)
    m1_hypothetical: m.hypotheticalScore
  };
  CATEGORIES.forEach((c, i) => (f[`cat_${i}`] = job.category === c ? 1 : 0));
  return f;
}

module.exports = { pairFeatures, studentContext };

if (require.main === module) {
  const students = JSON.parse(fs.readFileSync(path.join(DATA, "students.json"), "utf8")).students;
  const jobs = JSON.parse(fs.readFileSync(path.join(DATA, "jobs.json"), "utf8")).jobs;
  const state = { employers: Object.fromEntries(jobs.map(j => [j.employer, { status: "verified" }])), applications: [] };
  const catAvgPay = {};
  for (const c of CATEGORIES) {
    const ps = jobs.filter(j => j.category === c).map(hourlyEquivalent);
    catAvgPay[c] = ps.length ? ps.reduce((a, b) => a + b, 0) / ps.length : 75;
  }
  const stById = new Map(students.map(s => [s.id, s]));
  const jobById = new Map(jobs.map(j => [j.id, j]));
  const ctx = new Map(students.map(s => [s.id, studentContext(s)]));

  const pairs = fs.readFileSync(path.join(DATA, "pairs.csv"), "utf8").trim().split("\n");
  const ph = pairs[0].split(",");
  const iS = ph.indexOf("student_id"), iJ = ph.indexOf("job_id"), iR = ph.indexOf("relevance"), iA = ph.indexOf("applied"), iM = ph.indexOf("m1_score");

  let header = null;
  const out = [];
  for (let k = 1; k < pairs.length; k++) {
    const p = pairs[k].split(",");
    const st = stById.get(p[iS]), job = jobById.get(p[iJ]);
    const f = pairFeatures(st, ctx.get(st.id), job, catAvgPay, state);
    if (!header) { header = ["student_id", "job_id", "relevance", "applied", "m1_score", ...Object.keys(f)]; out.push(header.join(",")); }
    out.push([p[iS], p[iJ], p[iR], p[iA], p[iM] === "" ? -1 : p[iM], ...Object.values(f).map(v => (Number.isInteger(v) ? v : (+v).toFixed(4)))].join(","));
  }
  fs.writeFileSync(path.join(DATA, "features.csv"), out.join("\n") + "\n");
  fs.writeFileSync(path.join(__dirname, "models/cat_avg_pay.json"), JSON.stringify(catAvgPay, null, 1));
  console.log(`wrote ${out.length - 1} rows × ${header.length - 5} features → tools/ml/data/features.csv`);
}
