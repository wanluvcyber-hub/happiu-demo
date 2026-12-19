// Export every table of data/happiu.db to data/export/<table>.json
// password_hash is dropped; email_otps is skipped (short-lived secrets).
const { execFileSync } = require('child_process');
const fs = require('fs');
const path = require('path');
const db = path.join(__dirname, '..', 'data', 'happiu.db');
const out = path.join(__dirname, '..', 'data', 'export');
const q = (sql) => JSON.parse(execFileSync('sqlite3', ['-json', db, sql], { maxBuffer: 1 << 28 }).toString() || '[]');
const tables = q("select name from sqlite_master where type='table' and name not like 'sqlite_%' order by name").map(r => r.name);
fs.mkdirSync(out, { recursive: true });
for (const t of tables) {
  if (t === 'email_otps') continue;
  let rows = q(`select * from ${t}`);
  if (t === 'users') rows = rows.map(({ password_hash, ...r }) => r);
  fs.writeFileSync(path.join(out, `${t}.json`), JSON.stringify(rows, null, 2) + '\n');
  console.log(t.padEnd(18), rows.length);
}
