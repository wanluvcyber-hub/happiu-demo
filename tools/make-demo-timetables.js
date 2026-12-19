// Draws img/demo-timetables/*.svg from server/services/demo-timetables.js
// Run: node tools/make-demo-timetables.js
const fs = require("fs");
const path = require("path");
const { DEMO_TIMETABLES } = require("../server/services/demo-timetables");

const DAYS = ["จันทร์", "อังคาร", "พุธ", "พฤหัสบดี", "ศุกร์"];
const START = 8, END = 17;
const W = 960, H = 600, LEFT = 70, TOP = 96, ROW = 44;
const COL = (W - LEFT - 24) / DAYS.length;
const COLORS = ["#ffd9b8", "#cfe8d5", "#d7d9f7", "#fde1ef", "#d3ecf5", "#f6efc0"];
const esc = s => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
const mins = hhmm => Number(hhmm.slice(0, 2)) * 60 + Number(hhmm.slice(3, 5));

for (const t of DEMO_TIMETABLES) {
  const out = [];
  out.push(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" width="${W}" height="${H}" font-family="Leelawadee UI, Tahoma, 'Noto Sans Thai', sans-serif">`);
  out.push(`<rect width="${W}" height="${H}" fill="#fffdfa"/>`);
  out.push(`<text x="24" y="40" font-size="24" font-weight="700" fill="#2b2118">ตารางเรียน · ${esc(t.title)}</text>`);
  out.push(`<text x="24" y="66" font-size="14" fill="#7a6a5c">${esc(t.subtitle)} · มหาวิทยาลัยนเรศวร (ตัวอย่างเดโม)</text>`);
  DAYS.forEach((d, i) => {
    const x = LEFT + i * COL;
    out.push(`<rect x="${x}" y="${TOP - 26}" width="${COL - 4}" height="24" rx="6" fill="#f26a1b"/>`);
    out.push(`<text x="${x + (COL - 4) / 2}" y="${TOP - 9}" font-size="14" font-weight="700" fill="#fff" text-anchor="middle">${d}</text>`);
  });
  for (let h = START; h <= END; h++) {
    const y = TOP + (h - START) * ROW;
    out.push(`<line x1="${LEFT - 6}" y1="${y}" x2="${W - 20}" y2="${y}" stroke="#eadfd2" stroke-width="1"/>`);
    out.push(`<text x="${LEFT - 12}" y="${y + 4}" font-size="12" fill="#7a6a5c" text-anchor="end">${String(h).padStart(2, "0")}:00</text>`);
  }
  t.classes.forEach((c, i) => {
    const di = DAYS.indexOf(c.day);
    if (di < 0) throw new Error(`${t.id}: day ${c.day} not drawn`);
    const x = LEFT + di * COL + 2;
    const y = TOP + (mins(c.start) - START * 60) / 60 * ROW + 2;
    const h = (mins(c.end) - mins(c.start)) / 60 * ROW - 4;
    out.push(`<rect x="${x}" y="${y}" width="${COL - 8}" height="${h}" rx="8" fill="${COLORS[i % COLORS.length]}" stroke="#d9c7b3"/>`);
    out.push(`<text x="${x + 8}" y="${y + 18}" font-size="12" font-weight="700" fill="#2b2118">${esc(c.code)} · ${esc(c.start)}–${esc(c.end)}</text>`);
    out.push(`<text x="${x + 8}" y="${y + 36}" font-size="13" fill="#2b2118">${esc(c.course.length > 22 ? c.course.slice(0, 21) + "…" : c.course)}</text>`);
    if (h > 60) out.push(`<text x="${x + 8}" y="${y + 54}" font-size="12" fill="#6b5a4b">ห้อง ${esc(c.room)}</text>`);
  });
  out.push(`</svg>`);
  const file = path.join(__dirname, "..", t.image);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, out.join("\n"), "utf8");
  console.log("wrote", t.image);
}
