// PDPA data minimisation: check-in/out photos and payment slips are only needed
// until a shift is paid. Delete them RETENTION_DAYS (default 90) after payment.
const fs = require("fs");
const path = require("path");
const { UPLOADS_DIR } = require("../db");

const DAY_MS = 24 * 60 * 60 * 1000;

function removeUpload(url) {
  if (typeof url !== "string" || !url.startsWith("/uploads/")) return;
  const file = path.resolve(UPLOADS_DIR, url.slice("/uploads/".length));
  if (!file.startsWith(path.resolve(UPLOADS_DIR) + path.sep)) return; // never leave the uploads dir
  fs.rm(file, { force: true }, () => {});
}

async function purgePaidWorkPhotos(db, days = Number(process.env.RETENTION_DAYS || 90)) {
  const cutoff = new Date(Date.now() - days * DAY_MS).toISOString();
  const rows = await db.prepare(`
    SELECT id, check_in_photo_url, check_out_photo_url, payment_proof FROM work_sessions
    WHERE status = 'paid' AND updated_at < ?
      AND (check_in_photo_url != '' OR IFNULL(check_out_photo_url, '') != '' OR IFNULL(payment_proof, '') != '')
  `).all(cutoff);
  const clear = db.prepare("UPDATE work_sessions SET check_in_photo_url = '', check_out_photo_url = '', payment_proof = '' WHERE id = ?");
  for (const r of rows) {
    [r.check_in_photo_url, r.check_out_photo_url, r.payment_proof].forEach(removeUpload);
    await clear.run(r.id);
  }
  return rows.length;
}

function startRetentionJob(db) {
  if (process.env.NODE_ENV === "test") return;
  const run = async () => {
    try {
      const n = await purgePaidWorkPhotos(db);
      if (n) console.log(`[retention] cleared photos/slips of ${n} paid work session(s)`);
    } catch (err) {
      console.warn("[retention] failed:", err.message);
    }
  };
  run();
  setInterval(run, DAY_MS).unref();
}

module.exports = { purgePaidWorkPhotos, startRetentionJob, removeUpload };
