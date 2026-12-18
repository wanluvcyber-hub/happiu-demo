"use strict";
/*
 * reg-lookup.js — ค้นวันเวลาเรียนจริงของรายวิชาจากหน้าค้นหาสาธารณะของ REG มน.
 * (https://reg4.nu.ac.th/registrar/class_info.asp — ไม่ต้องล็อกอิน)
 *
 * - ค้นทีละรหัสวิชาเท่าที่ต้องใช้ + cache ในหน่วยความจำและไฟล์ data/reg-cache.json
 *   เพื่อไม่โหลดหนักกับเว็บมหาวิทยาลัย และยังเดโมได้ถ้าเน็ตล่ม (ใช้ผลที่ค้นไว้ก่อน)
 * - ปีการศึกษา/ภาคเรียนตั้งได้ด้วย REG_ACADYEAR / REG_SEMESTER
 */
const fs = require("fs");
const path = require("path");

const REG_URL = "https://reg4.nu.ac.th/registrar/class_info_1.asp?backto=home";
const CACHE_PATH = path.join(__dirname, "../../data/reg-cache.json");
const CACHE_TTL_MS = 24 * 60 * 60 * 1000;
const DAY_CODES = { MO: "จันทร์", TU: "อังคาร", WE: "พุธ", TH: "พฤหัสบดี", FR: "ศุกร์", SA: "เสาร์", SU: "อาทิตย์" };

let cache = null;
function loadCache() {
  if (cache) return cache;
  try { cache = JSON.parse(fs.readFileSync(CACHE_PATH, "utf8")); } catch { cache = {}; }
  return cache;
}
function saveCache() {
  try { fs.mkdirSync(path.dirname(CACHE_PATH), { recursive: true }); fs.writeFileSync(CACHE_PATH, JSON.stringify(cache)); } catch {}
}

function currentTerm() {
  const now = new Date();
  const beYear = now.getFullYear() + 543;
  const m = now.getMonth() + 1; // ภาค 1 ≈ มิ.ย.–ต.ค., ภาค 2 ≈ พ.ย.–มี.ค., ภาคฤดูร้อน ≈ เม.ย.–พ.ค.
  const acadyear = Number(process.env.REG_ACADYEAR) || (m >= 6 ? beYear : beYear - 1);
  const semester = Number(process.env.REG_SEMESTER) || (m >= 6 && m <= 10 ? 1 : m >= 4 && m <= 5 ? 3 : 2);
  return { acadyear, semester };
}

const stripTags = s => String(s).replace(/<[^>]*>/g, " ").replace(/&nbsp;/g, " ").replace(/\s+/g, " ").trim();

/** แยกผลค้นหา HTML → [{ code, version, name, section, meetings: [{day,start,end,room}] }] */
function parseClassInfoHtml(html) {
  const rows = String(html).split(/<TR VALIGN=TOP>/i).slice(1);
  const out = [];
  for (const row of rows) {
    const codeM = row.match(/>\s*(\d{6})\s*-\s*(\d+)\s*<\/A>/i);
    if (!codeM) continue;
    // คอลัมน์คงที่: [0] ว่าง, [1] รหัสวิชา, [2] ชื่อวิชา(+ผู้สอน), [3] หน่วยกิต, [4] เวลา/ห้อง, [5] กลุ่ม
    const cells = row.split(/<\/TD>/i);
    const codeIdx = cells.findIndex(c => /\d{6}\s*-\s*\d+\s*<\/A>/i.test(c));
    const nameCell = cells[codeIdx + 1] || "";
    const name = stripTags(nameCell.replace(/<FONT SIZE=1>/i, "").split(/<br>|<FONT|<LI>/i)[0]);
    const meetings = [];
    const re = />\s*(MO|TU|WE|TH|FR|SA|SU)\s*<\/FONT><\/B><FONT[^>]*>\s*(\d{1,2}:\d{2})-(\d{1,2}:\d{2})\s*(?:<U>([^<]*)<\/U>)?/gi;
    let m;
    while ((m = re.exec(row))) {
      meetings.push({ day: DAY_CODES[m[1].toUpperCase()], start: m[2].padStart(5, "0"), end: m[3].padStart(5, "0"), room: (m[4] || "").trim() });
    }
    const secM = stripTags(cells[codeIdx + 4] || "").match(/^(\d+)/);
    out.push({ code: codeM[1], version: codeM[2], name, section: secM ? secM[1] : "", meetings });
  }
  return out;
}

async function fetchCourse(code, term) {
  const body = new URLSearchParams({
    coursestatus: "O00", facultyid: "all", maxrow: "50", acadyear: String(term.acadyear), semester: String(term.semester),
    CAMPUSID: "", LEVELID: "", coursecode: code, coursename: "", cmd: "2"
  });
  const res = await fetch(REG_URL, {
    method: "POST", body, signal: AbortSignal.timeout(10000),
    headers: { "Content-Type": "application/x-www-form-urlencoded", "User-Agent": "HappiU-student-project/1.0" }
  });
  if (!res.ok) throw new Error("REG HTTP " + res.status);
  const html = new TextDecoder("windows-874").decode(await res.arrayBuffer());
  return parseClassInfoHtml(html).filter(c => c.code === code);
}

// รายวิชาทั้งภาคที่ดึงไว้ล่วงหน้าด้วย tools/reg-crawl.js → data/reg/<ปี>-<ภาค>.json (ค้นได้ทันที ไม่ต้องต่อเน็ต)
const catalogs = new Map();
function catalogFor(term) {
  const key = `${term.acadyear}-${term.semester}`;
  if (!catalogs.has(key)) {
    try {
      catalogs.set(key, JSON.parse(fs.readFileSync(path.join(__dirname, "../../data/reg", key + ".json"), "utf8")));
    } catch {
      catalogs.set(key, null);
    }
  }
  return catalogs.get(key);
}

/** ทุกกลุ่มเรียนของรหัสวิชานี้ในภาคปัจจุบัน: dataset ในเครื่อง → cache → REG ออนไลน์ (ถ้าเน็ตล่มใช้ cache เก่า) */
async function lookupCourse(code, term = currentTerm()) {
  const catalog = catalogFor(term);
  const hit = catalog?.courses?.[code];
  if (hit) {
    return Object.entries(hit.sections).map(([section, meetings]) => ({ code, version: "", name: hit.name, section, meetings }));
  }
  const key = `${term.acadyear}/${term.semester}/${code}`;
  const c = loadCache();
  if (c[key] && Date.now() - c[key].at < CACHE_TTL_MS) return c[key].sections;
  try {
    const sections = await fetchCourse(code, term);
    c[key] = { at: Date.now(), sections };
    saveCache();
    return sections;
  } catch (err) {
    if (c[key]) return c[key].sections;
    throw err;
  }
}

module.exports = { lookupCourse, parseClassInfoHtml, currentTerm, catalogFor, DAY_CODES };
