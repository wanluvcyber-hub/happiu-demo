// Export every table of the MySQL database (DB_NAME, default "happiu") to data/export/<table>.json
// password_hash is dropped; email_otps is skipped (short-lived secrets).
require('dotenv').config({ path: require('path').join(__dirname, '..', '.env') });
const fs = require('fs');
const path = require('path');
const { initDb, getDb, closeDb } = require('../server/db');

const out = path.join(__dirname, '..', 'data', 'export');

(async () => {
  await initDb();
  const db = getDb();
  const tables = (await db.prepare(
    "SELECT table_name AS name FROM information_schema.tables WHERE table_schema = DATABASE() AND table_type = 'BASE TABLE' ORDER BY table_name"
  ).all()).map(r => r.name);
  fs.mkdirSync(out, { recursive: true });
  for (const t of tables) {
    if (t === 'email_otps') continue;
    let rows = await db.prepare(`SELECT * FROM \`${t}\``).all();
    if (t === 'users') rows = rows.map(({ password_hash, ...r }) => r);
    fs.writeFileSync(path.join(out, `${t}.json`), JSON.stringify(rows, null, 2) + '\n');
    console.log(t.padEnd(18), rows.length);
  }
  await closeDb();
})().catch(err => {
  console.error('[export-db-json] failed:', err.message);
  process.exit(1);
});
