const { initDb, getDb, closeDb } = require("./db");

async function inspect() {
  await initDb();
  const db = getDb();
  const tables = (await db.prepare(
    "SELECT table_name AS name FROM information_schema.tables WHERE table_schema = DATABASE() ORDER BY table_name"
  ).all()).map(r => r.name);

  console.log("=== HappiU MySQL Tables ===");
  const counts = [];
  for (const name of tables) {
    const row = await db.prepare(`SELECT COUNT(*) AS n FROM \`${name}\``).get();
    counts.push({ table: name, rows: Number(row.n) });
  }
  console.table(counts);

  console.log("\n=== Login Accounts (v_login_accounts) ===");
  console.table(await db.prepare("SELECT * FROM v_login_accounts ORDER BY role, identifier").all());

  console.log("\n=== Student Work Summary (v_student_work_summary) ===");
  console.table(await db.prepare("SELECT * FROM v_student_work_summary").all());

  await closeDb();
}

inspect().catch(err => {
  console.error("[HappiU db:inspect] failed:", err.message);
  process.exit(1);
});
