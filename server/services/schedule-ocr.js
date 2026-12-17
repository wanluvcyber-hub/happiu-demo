"use strict";
/*
 * schedule-ocr.js — รูป/ข้อความตารางเรียน → รายการคาบเรียนจริงจาก REG มน.
 *
 * 1) อ่านรูปด้วย Typhoon OCR (โมเดลภาษาไทย รันในเครื่องผ่าน Ollama; ไม่ส่งรูปออกนอกเครื่อง)
 * 2) ดึง "รหัสวิชา" (+ กลุ่ม/ห้องถ้าอ่านได้) จากข้อความ — ส่วนนี้ OCR อ่านได้แม่น
 * 3) ค้นวันเวลาจริงจาก REG แล้วเลือกกลุ่มเรียนที่ตรงกับรูปมากที่สุด
 *    ถ้าเลือกไม่ได้ชัด → ใส่กลุ่มที่น่าจะใช่ และแจ้งให้นิสิตตรวจ (needsReview)
 */
const { lookupCourse } = require("./reg-lookup");

const OLLAMA_URL = process.env.OLLAMA_URL || "http://127.0.0.1:11434";
const OCR_MODEL = process.env.OCR_MODEL || "scb10x/typhoon-ocr1.5-3b";
const OCR_PROMPT = "Extract all text from this document image. Render any table as an HTML <table>. Return only the content.";

async function ocrImage(imageDataUrl) {
  const m = String(imageDataUrl || "").match(/^data:image\/(?:jpeg|png|webp);base64,([A-Za-z0-9+/=]+)$/);
  if (!m) throw new Error("รูปแบบรูปภาพไม่รองรับ");
  const res = await fetch(`${OLLAMA_URL}/api/generate`, {
    method: "POST",
    signal: AbortSignal.timeout(Number(process.env.OCR_TIMEOUT_MS) || 90000),
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ model: OCR_MODEL, prompt: OCR_PROMPT, images: [m[1]], stream: false,
      options: { temperature: 0, num_ctx: 8192 } })
  });
  if (!res.ok) throw new Error("OCR HTTP " + res.status);
  const data = await res.json();
  return String(data.response || "");
}

const toPlain = s => String(s).replace(/<[^>]*>/g, " ").replace(/&nbsp;/g, " ").replace(/\s+/g, " ");
// เทียบห้องด้วยส่วนท้าย "อาคาร-เลขห้อง" (เช่น SC2-414 → 2-414) เพราะ OCR อ่านตัวอักษรหน้าเพี้ยนได้ (SCC2-414)
const normRoom = s => {
  const t = String(s).toUpperCase().replace(/\s+/g, "");
  const m = t.match(/(\d?-\d{2,4})$/);
  return m ? m[1] : t;
};

/**
 * หา reference รายวิชาในข้อความ (จาก OCR หรือที่นิสิตพิมพ์)
 * รองรับ "254351-3", "254351", "254351 กลุ่ม 2", "254351 sec 2"
 * @returns {{ codes: Map<string, string|null>, pairs: Array<{section:string, room:string}>, rooms: Set<string> }}
 */
function extractCourseRefs(text) {
  const plain = toPlain(text);
  const codes = new Map();
  const codeRe = /(?<!\d)(\d{6})(?:\s*-\s*\d)?(?:\s*(?:กลุ่ม|ก\.|sec(?:tion)?\.?)\s*(\d{1,3}))?(?!\d)/gi;
  let m;
  while ((m = codeRe.exec(plain))) {
    if (/^25[5-7]\d$/.test(m[1].slice(0, 4)) && /ม\.ค\.|มี\.ค\.|พ\.ศ/.test(plain.slice(m.index - 10, m.index))) continue; // ปี พ.ศ. ไม่ใช่รหัสวิชา
    if (!codes.has(m[1]) || (m[2] && !codes.get(m[1]))) codes.set(m[1], m[2] || null);
  }
  // REG grid: "(หน่วยกิต) กลุ่ม, ห้อง" เช่น "(3) 1, SC2-414"
  const pairs = [];
  const pairRe = /\(\s*\d\s*\)\s*(\d{1,3})\s*,\s*([A-Z]{1,4}\d?\s*-\s*\d{2,4})/gi;
  while ((m = pairRe.exec(plain))) pairs.push({ section: m[1], room: normRoom(m[2]) });
  const rooms = new Set((plain.match(/[A-Z]{1,4}\d?\s*-\s*\d{2,4}/gi) || []).map(normRoom));
  return { codes, pairs, rooms };
}

function scoreSection(sec, refs) {
  let s = 0;
  for (const mt of sec.meetings) {
    const room = normRoom(mt.room);
    if (room && refs.rooms.has(room)) s += 2;
    if (refs.pairs.some(p => p.section === sec.section && p.room === room)) s += 3;
  }
  return s;
}

/**
 * แปลง reference → คาบเรียน (รูปแบบเดียวกับ students.schedule_json)
 * @returns {Promise<{ entries: object[], courses: object[], notFound: string[] }>}
 */
async function resolveSchedule(refs, makeId) {
  const entries = [];
  const courses = [];
  const notFound = [];
  for (const [code, wantSection] of refs.codes) {
    let sections;
    try { sections = await lookupCourse(code); } catch { notFound.push(code); continue; }
    sections = sections.filter(s => s.meetings.length);
    if (!sections.length) { notFound.push(code); continue; }
    let chosen, needsReview = false;
    if (wantSection) chosen = sections.find(s => s.section === String(Number(wantSection)));
    if (!chosen) {
      const ranked = sections.map(s => ({ s, score: scoreSection(s, refs) })).sort((a, b) => b.score - a.score || Number(a.s.section) - Number(b.s.section));
      chosen = ranked[0].s;
      needsReview = sections.length > 1 && (ranked[0].score === 0 || ranked[0].score === ranked[1].score);
    }
    courses.push({ code, name: chosen.name, section: chosen.section, sections: sections.map(s => s.section), needsReview });
    chosen.meetings.forEach(mt => entries.push({
      id: makeId("cls"), day: mt.day, start: mt.start, end: mt.end,
      course: chosen.name, code, room: mt.room, section: chosen.section
    }));
  }
  return { entries, courses, notFound };
}

async function ocrAvailable() {
  try {
    const res = await fetch(`${OLLAMA_URL}/api/tags`, { signal: AbortSignal.timeout(1500) });
    const data = await res.json();
    return (data.models || []).some(m => m.name === OCR_MODEL || m.name === OCR_MODEL + ":latest");
  } catch { return false; }
}

module.exports = { ocrImage, extractCourseRefs, resolveSchedule, ocrAvailable, OCR_MODEL };
