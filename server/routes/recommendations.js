const express = require("express");
const { getDb, getScopedState } = require("../db");
const { requireRole } = require("../middleware/auth");
const mlRanker = require("../services/ml-ranker");

const router = express.Router();

// คะแนนจัดอันดับงานแนะนำจากโมเดล ML สำหรับนิสิตที่ล็อกอินอยู่
// ถ้าโมเดลไม่พร้อม ส่ง model: null → frontend ใช้สูตร m1 เดิม
router.get("/", requireRole("student"), async (req, res) => {
  const db = getDb();
  const state = await getScopedState(db, req.user);
  const student = state.students?.[req.user.entityId];
  if (!student) return res.status(404).json({ error: "ไม่พบข้อมูลนิสิต" });
  const openJobs = (state.jobs || []).filter(job =>
    job.status === "live" && state.employers?.[job.employer]?.status === "verified");
  try {
    res.json(mlRanker.scoreJobsForStudent(student, openJobs, state));
  } catch (err) {
    console.error("[recommendations] ML scoring failed:", err);
    res.json({ model: null, scores: {}, percents: {} });
  }
});

module.exports = router;
