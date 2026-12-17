#!/usr/bin/env node
/*
 * 03_build_pairs.js — จับคู่นิสิต × งาน แล้วติดป้าย "เหมาะแค่ไหน" (0–3)
 *
 *   node tools/ml/03_build_pairs.js
 *
 * อ่าน data/students.json + data/jobs.json → เขียน data/pairs.csv
 *
 * ป้ายคำตอบมาจาก "นิสิตจำลองตัดสินใจเอง" ด้วยความชอบซ่อน (hidden.*) ของนิสิตและงาน
 * ซึ่งโมเดลมองไม่เห็น เช่น มีรถไหม เกลียดงานหน้าร้านไหม ค่าจ้างขั้นต่ำที่รับได้
 * ส่วนสิ่งที่โมเดลจะเห็น (ทักษะเป็นข้อความ, ความสนใจ, เวลาว่าง, ระยะทาง, ค่าจ้าง)
 * ต้องเอาไปสร้างฟีเจอร์เองในขั้นถัดไป → โมเดลต้อง "เรียนรู้" จริง ไม่ใช่ถอดสูตรกลับ
 *
 * คอลัมน์ utility / reason มีไว้ตรวจสอบเท่านั้น ห้ามใช้เป็นฟีเจอร์
 * m1_* = ผลของสูตรเดิมใน js/modules/m1-matching.js ไว้เป็น baseline
 */
"use strict";

const fs = require("fs");
const path = require("path");
const { makeRng, clamp, toMin } = require("./lib/common");

const ROOT = path.resolve(__dirname, "../..");
const DATA = path.join(__dirname, "data");
const M1 = require(path.join(ROOT, "js/modules/m1-matching.js"));
const R = makeRng(44);

const students = JSON.parse(fs.readFileSync(path.join(DATA, "students.json"), "utf8")).students;
const jobs = JSON.parse(fs.readFileSync(path.join(DATA, "jobs.json"), "utf8")).jobs;

// ทุกผู้จ้างถือว่ารับรองแล้ว และยังไม่มีใครถูกรับเข้ากะ → ทดสอบแค่ความเหมาะของคู่
const state = { employers: Object.fromEntries(jobs.map(j => [j.employer, { id: j.employer, status: "verified" }])), applications: [] };

function hourlyEquivalent(job) {
  if (job.payType !== "fixed") return job.rate;
  const hrs = job.shifts.reduce((s, sh) => s + (toMin(sh.end) - toMin(sh.start)) / 60, 0) || 4;
  return job.rate / hrs;
}
const sigmoid = x => 1 / (1 + Math.exp(-x));

function judge(st, job) {
  const h = st.hidden, jh = job.hidden;
  const m1 = M1.computeJobMatch(st, job, state);

  // 1) ข้อจำกัดแข็ง: ทุกกะชนเวลาเรียน → ไปไม่ได้แน่นอน
  if (m1.conflictOnly) return { utility: 0, relevance: 0, reason: "class_conflict", m1 };
  if (job.requiredMajor && job.requiredMajor !== st.major) return { utility: 0, relevance: 0, reason: "major", m1 };

  let u = 0;
  const why = [];
  // 2) ทักษะตามความถนัดจริง (กลุ่มทักษะ) — โมเดลเห็นแค่ข้อความทักษะ ต้องเข้าใจคำพ้องเอง
  const fit = jh.cluster === h.archetype ? 1 : h.clusters.includes(jh.cluster) ? 0.6 : 0.1;
  u += 0.32 * fit;
  // 3) ความสนใจที่กรอก (สะท้อนความชอบจริงบางส่วน)
  if (st.interests.includes(job.category)) u += 0.10;
  // 4) เวลา: กะต้องอยู่ในเวลาที่สะดวก ถ้าไม่มีกะไหนเข้า ยอมยืดเวลาได้น้อยมาก
  const fitShifts = m1.nonConflictingShifts.length;
  if (fitShifts === 0) { u -= 0.30; why.push("outside_availability"); } else u += 0.04 * Math.min(fitShifts, 2);
  // 5) ค่าจ้างเทียบค่าจ้างขั้นต่ำที่ตัวเองรับได้ (ซ่อน) คูณความต้องการเงิน
  const pay = hourlyEquivalent(job);
  u += 0.18 * (sigmoid((pay - h.min_hourly) / 8) - 0.5) * (0.6 + h.money_need);
  if (pay < h.min_hourly - 10) why.push("low_pay");
  // 6) งานหน้าร้าน vs นิสัย (ซ่อนทั้งสองฝั่ง)
  u += 0.12 * h.likes_customer_facing * (jh.customer_facing - 0.5) * 2;
  if (h.likes_customer_facing < -0.4 && jh.customer_facing > 0.7) why.push("hates_frontline");
  // 7) ระยะทาง vs มีรถไหม (ซ่อน)
  if (job.kind !== "online" && job.distance > h.max_distance_km) {
    u -= 0.28 * Math.min(1, (job.distance - h.max_distance_km) / 2);
    why.push("too_far");
  }
  // 8) อยากทำออนไลน์ / อยากได้งานตรงสายเพื่อพอร์ต
  if (h.prefers_online) u += job.kind === "online" ? 0.12 : -0.04;
  if (h.wants_career_related && jh.cluster === h.archetype) u += 0.08;
  // 9) ความไม่แน่นอนของคนจริง (คนจุกจิกตัดสินใจแกว่งน้อยกว่า)
  u += R.gauss(0, 0.06 * (1.2 - h.picky));

  const utility = clamp(u + 0.12, 0, 1);
  const relevance = utility < 0.30 ? 0 : utility < 0.45 ? 1 : utility < 0.58 ? 2 : 3;
  return { utility, relevance, reason: why.join("|") || "ok", m1 };
}

// ---------- build ----------
const header = ["student_id", "job_id", "relevance", "applied", "utility", "reason", "m1_eligible", "m1_score", "m1_hypothetical", "m1_reason"];
const lines = [header.join(",")];
const relHist = [0, 0, 0, 0];
const reasonHist = {};
const perStudent = new Map();
for (const st of students) {
  const rows = [];
  for (const job of jobs) {
    const r = judge(st, job);
    const applied = r.relevance > 0 && R.chance(sigmoid((r.utility - 0.5) * 9)) ? 1 : 0;
    relHist[r.relevance]++;
    r.reason.split("|").forEach(k => (reasonHist[k] = (reasonHist[k] || 0) + 1));
    const m1Score = r.m1.totalScore ?? "";
    lines.push([st.id, job.id, r.relevance, applied, r.utility.toFixed(4), r.reason, r.m1.eligible ? 1 : 0, m1Score,
      r.m1.hypotheticalScore, JSON.stringify(r.m1.reasonIfIneligible || "")].join(","));
    rows.push({ rel: r.relevance, m1: r.m1.totalScore ?? -1, util: r.utility });
  }
  perStudent.set(st.id, rows);
}
const outPath = path.join(DATA, "pairs.csv");
fs.writeFileSync(outPath, lines.join("\n") + "\n");

// ---------- quick headroom check: m1 เดิมเรียงงานได้ดีแค่ไหน ----------
function ndcgAt(rows, key, k) {
  const gain = r => (2 ** r.rel - 1);
  const dcg = list => list.slice(0, k).reduce((s, r, i) => s + gain(r) / Math.log2(i + 2), 0);
  const ideal = dcg([...rows].sort((a, b) => b.rel - a.rel));
  if (!ideal) return null;
  const ranked = [...rows].sort((a, b) => (typeof key === "function" ? key(b) - key(a) : b[key] - a[key]));
  return dcg(ranked) / ideal;
}
const mean = xs => { const v = xs.filter(x => x !== null); return (v.reduce((s, x) => s + x, 0) / v.length).toFixed(3); };
const all = [...perStudent.values()];
const n = students.length * jobs.length;
console.log(`wrote ${n} pairs (${students.length} students × ${jobs.length} jobs) → ${path.relative(ROOT, outPath)}`);
console.log("relevance 0/1/2/3:", relHist.map(x => `${x} (${(100 * x / n).toFixed(1)}%)`).join("  "));
console.log("reasons:", reasonHist);
console.log("students with ≥1 job rel≥2:", all.filter(rows => rows.some(r => r.rel >= 2)).length, "/", students.length);
console.log("NDCG@5  random:", mean(all.map(rows => ndcgAt(rows, () => R.rand(), 5))),
  "| m1 (สูตรเดิม):", mean(all.map(rows => ndcgAt(rows, "m1", 5))),
  "| ceiling:", mean(all.map(rows => ndcgAt(rows, "util", 5))));
