"use strict";
/* ตัวช่วยที่ใช้ร่วมกันในสคริปต์ tools/ml/*: RNG แบบกำหนด seed, หมวดงาน, กลุ่มทักษะ */

function makeRng(seed) {
  let a = seed | 0;
  const rand = function () {
    a |= 0; a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  const r = {
    rand,
    pick: arr => arr[Math.floor(rand() * arr.length)],
    chance: p => rand() < p,
    randInt: (lo, hi) => lo + Math.floor(rand() * (hi - lo + 1)),
    gauss(mu = 0, sd = 1) {
      const u = 1 - rand(), v = rand();
      return mu + sd * Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v);
    },
    weighted(entries) {
      const total = entries.reduce((s, [, w]) => s + w, 0);
      let x = rand() * total;
      for (const [v, w] of entries) { if ((x -= w) <= 0) return v; }
      return entries[entries.length - 1][0];
    },
    sample(arr, k) {
      const a = arr.slice();
      for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(rand() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; }
      return a.slice(0, k);
    }
  };
  return r;
}

const clamp = (x, lo, hi) => Math.max(lo, Math.min(hi, x));
const toMin = t => { const [h, m] = String(t).split(":").map(Number); return h * 60 + (m || 0); };
const hhmm = m => `${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`;

// ตรงกับ JOB_CATEGORIES ใน js/modules/m1-matching.js
const CATEGORIES = [
  "ร้านอาหารและกาแฟ", "งานในมหาวิทยาลัย", "อีเวนต์", "ออนไลน์", "บริการลูกค้า", "งานเอกสาร",
  "เทคโนโลยีและไอที", "การตลาดและสื่อ", "ดูแลสัตว์เลี้ยง", "ค้าปลีกและสต็อก", "สอนและการศึกษา"
];

// exact = คำที่ประกาศงานจริงใช้, synonyms = คำที่นิสิตพิมพ์เองแต่ความหมายใกล้กัน
const SKILL_CLUSTERS = {
  office:  { cats: ["งานเอกสาร", "งานในมหาวิทยาลัย"],
             exact: ["คีย์ข้อมูล", "Excel พื้นฐาน", "สเปรดชีต", "จัดเอกสาร", "จัดแฟ้ม", "พิมพ์เอกสาร", "PDF", "จัดการข้อมูล", "งานเอกสาร"],
             synonyms: ["Microsoft Office", "Google Sheets", "พิมพ์สัมผัสไว", "สรุปข้อมูล", "Word"] },
  media:   { cats: ["การตลาดและสื่อ", "ออนไลน์"],
             exact: ["Canva", "ถ่ายภาพ", "ตัดต่อวิดีโอ", "ออกแบบกราฟิก", "เขียนข้อความ", "การตลาด"],
             synonyms: ["ตัดต่อ CapCut", "ทำคลิป TikTok", "ดูแลเพจ", "เขียนแคปชัน", "Photoshop", "ทำคอนเทนต์"] },
  service: { cats: ["ร้านอาหารและกาแฟ", "บริการลูกค้า"],
             exact: ["บริการลูกค้า", "สื่อสาร", "ทำงานเป็นทีม", "เตรียมวัตถุดิบ"],
             synonyms: ["ชงกาแฟ", "บาริสต้า", "แคชเชียร์", "เสิร์ฟอาหาร", "รับออเดอร์", "ยิ้มแย้มแจ่มใส"] },
  retail:  { cats: ["ค้าปลีกและสต็อก"],
             exact: ["จัดสต็อก", "แพ็กสินค้า", "จัดพื้นที่", "ทำงานละเอียด"],
             synonyms: ["ตรวจนับสินค้า", "แพ็กของออนไลน์", "จัดชั้นสินค้า", "ยกของได้"] },
  tech:    { cats: ["เทคโนโลยีและไอที", "ออนไลน์"],
             exact: ["แก้ปัญหาคอมพิวเตอร์", "จัดการข้อมูล"],
             synonyms: ["เขียนโปรแกรม", "Python", "HTML/CSS", "ซ่อมคอมพิวเตอร์", "ดูแลระบบ", "SQL"] },
  teach:   { cats: ["สอนและการศึกษา", "ออนไลน์"],
             exact: ["สอนเด็ก", "สื่อสาร"],
             synonyms: ["ติวคณิต", "ภาษาอังกฤษ", "ทำชีทสรุป", "อธิบายเข้าใจง่าย", "ติวฟิสิกส์", "ภาษาจีน"] },
  event:   { cats: ["อีเวนต์", "งานในมหาวิทยาลัย"],
             exact: ["จัดอุปกรณ์", "ประสานงาน", "จัดพื้นที่", "ทำงานเป็นทีม"],
             synonyms: ["พิธีกร", "ลงทะเบียนผู้ร่วมงาน", "จัดบูธ", "สตาฟกิจกรรม"] },
  pet:     { cats: ["ดูแลสัตว์เลี้ยง"],
             exact: ["ดูแลสัตว์เลี้ยง", "พาสุนัขเดินเล่น", "ทำงานละเอียด"],
             synonyms: ["รักสัตว์", "อาบน้ำหมาแมว", "ให้อาหารสัตว์"] },
  library: { cats: ["งานในมหาวิทยาลัย", "งานเอกสาร"],
             exact: ["จัดหนังสือ", "ทำงานละเอียด", "จัดแฟ้ม"],
             synonyms: ["ชอบอ่านหนังสือ", "ใจเย็น"] }
};

module.exports = { makeRng, clamp, toMin, hhmm, CATEGORIES, SKILL_CLUSTERS };
