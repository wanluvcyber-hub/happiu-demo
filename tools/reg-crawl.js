#!/usr/bin/env node
/*
 * reg-crawl.js — ดึงรายวิชาที่เปิดสอนทั้งหมดของภาคเรียนจากหน้าค้นหาสาธารณะของ REG มน.
 * แล้วเก็บเป็น data/reg/<ปี>-<ภาค>.json ให้ server/services/reg-lookup.js ใช้แบบไม่ต้องต่อเน็ต
 *
 *   node tools/reg-crawl.js                 # ภาคปัจจุบัน (ตาม currentTerm())
 *   node tools/reg-crawl.js --year 2569 --sem 2
 *
 * ดึงแบบสุภาพ: ทีละหน้า (250 แถว) เว้น 1.5 วินาทีระหว่างคำขอ — ทำครั้งเดียวต่อภาคเรียน
 */
"use strict";
const fs = require("fs");
const path = require("path");
const { parseClassInfoHtml, currentTerm } = require("../server/services/reg-lookup");

const BASE = "https://reg4.nu.ac.th/registrar/";
const DELAY_MS = 1500;
const args = process.argv.slice(2);
const arg = n => { const i = args.indexOf(`--${n}`); return i >= 0 ? Number(args[i + 1]) : null; };
const term = { acadyear: arg("year") || currentTerm().acadyear, semester: arg("sem") || currentTerm().semester };
const sleep = ms => new Promise(r => setTimeout(r, ms));
const HEADERS = { "User-Agent": "HappiU-student-project/1.0 (one-off term catalog snapshot)" };

async function get(url, init = {}) {
  for (let attempt = 1; ; attempt++) {
    try {
      const res = await fetch(url, { ...init, headers: { ...HEADERS, ...(init.headers || {}) }, signal: AbortSignal.timeout(60000) });
      if (!res.ok) throw new Error("HTTP " + res.status);
      return new TextDecoder("windows-874").decode(await res.arrayBuffer());
    } catch (err) {
      if (attempt >= 3) throw err;
      await sleep(5000 * attempt);
    }
  }
}

function nextLink(html) {
  const m = html.match(/<A HREF=(class_info_1\.asp\?[^>]*?)\s*>\[หน้าต่อไป\]<\/A>/i);
  return m ? BASE + m[1].replace(/;$/, "").replace(/&amp;/g, "&") : null;
}

async function crawlPrefix(prefix) {
  const body = new URLSearchParams({ coursestatus: "O00", facultyid: "all", maxrow: "250", acadyear: String(term.acadyear),
    semester: String(term.semester), CAMPUSID: "", LEVELID: "", coursecode: `${prefix}*`, coursename: "", cmd: "2" });
  let html = await get(BASE + "class_info_1.asp?backto=home", { method: "POST", body });
  const rows = [];
  let pages = 1;
  for (;;) {
    rows.push(...parseClassInfoHtml(html));
    const next = nextLink(html);
    if (!next) break;
    await sleep(DELAY_MS);
    html = await get(next);
    pages++;
  }
  return { rows, pages };
}

(async () => {
  const courses = {};
  let requests = 0;
  for (let d = 0; d <= 9; d++) {
    const { rows, pages } = await crawlPrefix(String(d));
    requests += pages;
    for (const r of rows) {
      const c = courses[r.code] || (courses[r.code] = { name: r.name, sections: {} });
      if (r.section && !c.sections[r.section]) c.sections[r.section] = r.meetings;
    }
    console.log(`prefix ${d}*: ${rows.length} rows in ${pages} page(s) — total courses ${Object.keys(courses).length}`);
    await sleep(DELAY_MS);
  }
  const out = path.join(__dirname, "../data/reg", `${term.acadyear}-${term.semester}.json`);
  fs.mkdirSync(path.dirname(out), { recursive: true });
  const sectionCount = Object.values(courses).reduce((s, c) => s + Object.keys(c.sections).length, 0);
  fs.writeFileSync(out, JSON.stringify({ acadyear: term.acadyear, semester: term.semester, fetchedAt: new Date().toISOString(),
    source: BASE + "class_info.asp", courseCount: Object.keys(courses).length, sectionCount, courses }));
  console.log(`saved ${Object.keys(courses).length} courses / ${sectionCount} sections (${requests} requests) → ${path.relative(process.cwd(), out)}`);
})().catch(err => { console.error(err); process.exit(1); });
