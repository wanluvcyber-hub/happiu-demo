"use strict";
/*
 * ml-ranker.js — จัดอันดับงานแนะนำด้วยโมเดล LightGBM LambdaRank ที่เทรนใน tools/ml/
 *
 * - ประเมินต้นไม้จาก models/ranker_lgbm.json ด้วย JS ล้วน (ไม่ต้องมี Python ตอนรัน)
 * - ใช้ฟีเจอร์ชุดเดียวกับตอนเทรน (tools/ml/05_build_features.js) → ไม่มี train/serve skew
 * - โหลดแบบ lazy; ถ้าไฟล์โมเดลหาย ระบบกลับไปใช้สูตร m1 เดิม (available() === false)
 */
const fs = require("fs");
const path = require("path");

const ML_DIR = path.join(__dirname, "../../tools/ml");
const MODEL_VERSION = "lgbm-lambdarank-v1";

let loaded = null; // { trees, featureNames, pairFeatures, studentContext, catAvgPay } | { error }

function load() {
  if (loaded) return loaded;
  try {
    const dump = JSON.parse(fs.readFileSync(path.join(ML_DIR, "models/ranker_lgbm.json"), "utf8"));
    const { pairFeatures, studentContext } = require(path.join(ML_DIR, "05_build_features.js"));
    const catAvgPay = JSON.parse(fs.readFileSync(path.join(ML_DIR, "models/cat_avg_pay.json"), "utf8"));
    const calPath = path.join(ML_DIR, "models/ranker_calibration.json");
    const calibration = fs.existsSync(calPath) ? JSON.parse(fs.readFileSync(calPath, "utf8")) : null;
    loaded = {
      calibration,
      trees: dump.tree_info.map(t => t.tree_structure),
      featureNames: dump.feature_names,
      pairFeatures, studentContext, catAvgPay
    };
  } catch (err) {
    loaded = { error: err.message };
    console.warn("[ml-ranker] disabled, falling back to m1:", err.message);
  }
  return loaded;
}

function evalTree(node, x) {
  while (node.leaf_value === undefined) {
    const v = x[node.split_feature];
    let goLeft;
    if (v === undefined || v === null || Number.isNaN(v)) goLeft = Boolean(node.default_left);
    else goLeft = node.decision_type === "<=" ? v <= node.threshold : v === node.threshold;
    node = goLeft ? node.left_child : node.right_child;
  }
  return node.leaf_value;
}

function predictVector(x) {
  const m = load();
  let s = 0;
  for (const t of m.trees) s += evalTree(t, x);
  return s;
}

// คะแนนดิบ → % โอกาสที่งานเหมาะ (isotonic จาก 07_calibrate.py, interpolate เส้นตรง)
function toPercent(raw) {
  const cal = load().calibration;
  if (!cal || !cal.x.length) return null;
  const { x, y } = cal;
  let p;
  if (raw <= x[0]) p = y[0];
  else if (raw >= x[x.length - 1]) p = y[y.length - 1];
  else {
    let i = 1;
    while (x[i] < raw) i++;
    const t = (raw - x[i - 1]) / (x[i] - x[i - 1] || 1);
    p = y[i - 1] + t * (y[i] - y[i - 1]);
  }
  return Math.round(p * 100);
}

function available() {
  return !load().error;
}

/**
 * คะแนน ML ของงานแต่ละงานสำหรับนิสิตคนหนึ่ง (ยิ่งสูงยิ่งเหมาะ; เป็นคะแนนจัดอันดับ ไม่ใช่ %)
 * @returns {{model: string, scores: Record<string, number>, percents: Record<string, number>}}
 * percents = โอกาส (%) ที่งานนี้เหมาะกับนิสิต (calibrated P(relevance>=2))
 */
function scoreJobsForStudent(student, jobs, state) {
  const m = load();
  if (m.error) return { model: null, scores: {}, percents: {} };
  const ctx = m.studentContext(student);
  const scores = {};
  const percents = {};
  for (const job of jobs) {
    const f = m.pairFeatures(student, ctx, job, m.catAvgPay, state);
    const x = m.featureNames.map(name => Number(f[name]));
    const raw = predictVector(x);
    scores[job.id] = Math.round(raw * 10000) / 10000;
    const pct = toPercent(raw);
    if (pct !== null) percents[job.id] = pct;
  }
  return { model: MODEL_VERSION, scores, percents };
}

module.exports = { available, scoreJobsForStudent, predictVector, toPercent, MODEL_VERSION };
