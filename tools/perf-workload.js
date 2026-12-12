// Representative server workload for profiling (fast-anything scan).
// Spins up the app on a temp copy of the seeded DB, logs in once per role,
// then replays the requests a browsing session makes: state, me, index, assets.
const os = require("os");
const path = require("path");
process.env.NODE_ENV = process.env.NODE_ENV || "test";
const { createApp } = require("../server/index");
const { closeDb } = require("../server/db");

const ROUNDS = Number(process.env.ROUNDS || 400);
const PASSWORD = process.env.HAPPIU_SEED_PASSWORD || "happiu123";

(async () => {
  const dbPath = path.join(os.tmpdir(), `happiu-perf-${Date.now()}.db`);
  const app = createApp({ dbPath });
  const server = await new Promise(r => { const s = app.listen(0, "127.0.0.1", () => r(s)); });
  const base = `http://127.0.0.1:${server.address().port}`;

  async function login(identifier) {
    const res = await fetch(`${base}/api/auth/login`, {
      method: "POST", headers: { "content-type": "application/json" },
      body: JSON.stringify({ identifier, password: PASSWORD })
    });
    return (res.headers.get("set-cookie") || "").split(";")[0];
  }
  const cookies = [await login("66310001"), ""]; // student + guest
  const paths = ["/api/state", "/api/auth/me", "/", "/css/06-v2-upgrades.css", "/js/app.js"];

  const t0 = performance.now();
  for (let i = 0; i < ROUNDS; i++) {
    const cookie = cookies[i % cookies.length];
    await Promise.all(paths.map(p => fetch(base + p, { headers: { cookie, "accept-encoding": "gzip" } }).then(r => r.arrayBuffer())));
  }
  const ms = performance.now() - t0;
  console.log(`${ROUNDS} rounds × ${paths.length} requests in ${ms.toFixed(0)} ms (${(ms / ROUNDS).toFixed(2)} ms/round)`);
  await new Promise(r => server.close(r));
  closeDb();
})();
