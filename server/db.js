const fs = require("fs");
const path = require("path");
const crypto = require("crypto");
const { AsyncLocalStorage } = require("async_hooks");
const mysql = require("mysql2/promise");

const ROOT_DIR = path.resolve(__dirname, "..");
// Load .env here too so scripts (seed, db:inspect, tests) see the same DB_* settings as the server.
require("dotenv").config({ path: path.join(ROOT_DIR, ".env") });

const DATA_DIR = path.join(ROOT_DIR, "data");
const UPLOADS_DIR = process.env.HAPPIU_UPLOADS_DIR || path.join(ROOT_DIR, "uploads");
const DB_NAME_RE = /^[A-Za-z0-9_]{1,64}$/;

function ensureDirectories() {
  for (const dir of [
    DATA_DIR,
    UPLOADS_DIR,
    path.join(UPLOADS_DIR, "checkins"),
    path.join(UPLOADS_DIR, "profiles"),
    path.join(UPLOADS_DIR, "banners"),
    path.join(UPLOADS_DIR, "chat"),
    path.join(UPLOADS_DIR, "slips")
  ]) {
    fs.mkdirSync(dir, { recursive: true });
  }
}

function connectionConfig() {
  return {
    host: process.env.DB_HOST || "127.0.0.1",
    port: Number(process.env.DB_PORT || 3306),
    user: process.env.DB_USER || "happiu",
    password: process.env.DB_PASSWORD || "",
    charset: "utf8mb4",
    timezone: "Z",
    // TLS (self-signed local cert) avoids caching_sha2 public-key retrieval over plain TCP
    ssl: process.env.DB_SSL === "true" ? { rejectUnauthorized: process.env.DB_SSL_VERIFY === "true" } : undefined,
    supportBigNumbers: true,
    bigNumberStrings: false
  };
}

// Pool state. Transactions run on a dedicated connection that is stored per async
// context, so code inside db.tx(...) keeps using the same `db` handle unchanged.
const txStore = new AsyncLocalStorage();
let pool = null;
let activeDbName = null;

function requirePool() {
  if (!pool) throw new Error("ยังไม่ได้เชื่อมต่อฐานข้อมูล MySQL (เรียก initDb ก่อน)");
  return pool;
}

function currentConnection() {
  return txStore.getStore() || requirePool();
}

function normalizeParams(params) {
  return params.map(v => {
    if (v === undefined) return null;
    if (typeof v === "boolean") return v ? 1 : 0;
    return v;
  });
}

function prepare(sql) {
  return {
    async get(...params) {
      const [rows] = await currentConnection().query(sql, normalizeParams(params));
      return rows[0];
    },
    async all(...params) {
      const [rows] = await currentConnection().query(sql, normalizeParams(params));
      return rows;
    },
    async run(...params) {
      const [res] = await currentConnection().query(sql, normalizeParams(params));
      return { changes: res.affectedRows, lastInsertRowid: res.insertId };
    }
  };
}

// Runs one or more statements separated by ';' at end of line (used for DDL and seed resets).
async function exec(sql) {
  const statements = sql
    .split("\n")
    .filter(line => !line.trim().startsWith("--"))
    .join("\n")
    .split(/;\s*(?:\r?\n|$)/)
    .map(s => s.trim())
    .filter(Boolean);
  for (const statement of statements) {
    await currentConnection().query(statement);
  }
}

// Runs fn inside a transaction. Nested calls join the outer transaction.
// Throws roll back; the error is re-thrown to the caller.
async function tx(fn) {
  if (txStore.getStore()) return fn();
  const conn = await requirePool().getConnection();
  try {
    await conn.beginTransaction();
    const result = await txStore.run(conn, fn);
    await conn.commit();
    return result;
  } catch (err) {
    try { await conn.rollback(); } catch {}
    throw err;
  } finally {
    conn.release();
  }
}

function isDuplicateError(err) {
  return err?.code === "ER_DUP_ENTRY" || err?.errno === 1062 || /Duplicate entry/i.test(err?.message || "");
}

const dbHandle = { prepare, exec, tx };

async function createDatabaseIfMissing(name) {
  const admin = await mysql.createConnection({ ...connectionConfig() });
  try {
    await admin.query(
      `CREATE DATABASE IF NOT EXISTS \`${name}\` CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci`
    );
  } finally {
    await admin.end();
  }
}

async function initDb(customName) {
  ensureDirectories();
  const name = customName || process.env.DB_NAME || "happiu";
  if (!DB_NAME_RE.test(name)) throw new Error("ชื่อฐานข้อมูลไม่ถูกต้อง (ใช้ได้เฉพาะ a-z, 0-9, _)");

  if (pool && activeDbName === name) return dbHandle;
  if (pool) {
    const old = pool;
    pool = null;
    await old.end().catch(() => {});
  }

  await createDatabaseIfMissing(name);
  pool = mysql.createPool({
    ...connectionConfig(),
    database: name,
    connectionLimit: Number(process.env.DB_POOL_SIZE || 10),
    waitForConnections: true,
    multipleStatements: false
  });
  activeDbName = name;

  const schemaSql = fs.readFileSync(path.join(__dirname, "schema.sql"), "utf8");
  await exec(schemaSql);
  return dbHandle;
}

function getDb() {
  requirePool();
  return dbHandle;
}

async function dropDatabase(name) {
  if (!DB_NAME_RE.test(name)) throw new Error("ชื่อฐานข้อมูลไม่ถูกต้อง");
  const admin = await mysql.createConnection({ ...connectionConfig() });
  try {
    await admin.query(`DROP DATABASE IF EXISTS \`${name}\``);
  } finally {
    await admin.end();
  }
}

async function closeDb() {
  if (pool) {
    const old = pool;
    pool = null;
    activeDbName = null;
    await old.end().catch(() => {});
  }
}

function parseJson(str, fallback) {
  if (!str) return fallback;
  try { return JSON.parse(str); } catch { return fallback; }
}

function makeId(prefix) {
  return `${prefix}-${Date.now().toString(36)}-${crypto.randomBytes(6).toString("hex")}`;
}

function inferJobType(job) {
  if (job.job_type) return job.job_type;
  if (job.jobType) return job.jobType;
  if (job.kind === "online") return "online";
  return "part-time";
}

function isSafeLocalUploadUrl(value) {
  const s = String(value ?? "").trim();
  if (!s) return true;
  if (s.includes("..") || s.includes("\\") || /[\r\n\0]/.test(s)) return false;
  return /^\/(uploads|api\/uploads|img)\/[A-Za-z0-9._\-/]+$/.test(s);
}

function mapStudentRow(row) {
  return {
    id: row.id,
    code: row.code,
    name: row.name,
    nick: row.nick || "",
    year: row.year,
    faculty: row.faculty || "",
    major: row.major || "",
    contact: row.contact || "",
    photo: row.photo || "",
    intro: row.intro || "",
    skills: row.skills || "",
    experience: row.experience || "",
    interests: parseJson(row.interests_json, []),
    availability: row.availability || "",
    schedule: parseJson(row.schedule_json, []),
    hideSkillsBanner: Boolean(row.hide_skills_banner)
  };
}

function employerDisplayName(row) {
  const nick = String(row.nick || "").trim();
  if (nick) return nick;
  return String(row.name || "").trim().split(/\s+/)[0] || "";
}

// Stage-based privacy: before hire only nickname + free-slots; after hire (accepted/hired) add contact only.
function toMinutes(t) {
  const [h, m] = String(t || "").split(":").map(Number);
  return (h || 0) * 60 + (m || 0);
}

// Only shift ids of this employer's jobs that clash with class time: schedule itself is never sent.
function conflictShiftIdsFor(row, jobs) {
  const lessons = parseJson(row.schedule_json, []);
  const ids = [];
  if (!Array.isArray(lessons) || !lessons.length) return ids;
  for (const job of jobs) {
    for (const shift of job.shifts || []) {
      const clash = lessons.some(l => l && l.day === shift.day &&
        toMinutes(shift.start) < toMinutes(l.end) && toMinutes(shift.end) > toMinutes(l.start));
      if (clash && !ids.includes(shift.id)) ids.push(shift.id);
    }
  }
  return ids;
}

function mapEmployerStudentSummary(row, { hired = false, conflictShiftIds = [] } = {}) {
  return {
    id: row.id,
    code: "",
    name: employerDisplayName(row),
    nick: row.nick || "",
    year: row.year,
    faculty: row.faculty || "",
    major: row.major || "",
    contact: hired ? (row.contact || "") : "",
    photo: row.photo || "",
    intro: row.intro || "",
    skills: row.skills || "",
    experience: row.experience || "",
    interests: parseJson(row.interests_json, []),
    availability: row.availability || "",
    schedule: [],
    conflictShiftIds
  };
}

function mapEmployerRow(row) {
  return {
    id: row.id,
    name: row.name,
    type: row.type,
    contact: row.contact,
    status: row.status,
    reason: row.reason || "",
    document: row.document || ""
  };
}

function publicEmployer(emp) {
  return {
    id: emp.id,
    name: emp.name,
    type: emp.type,
    status: emp.status,
    contact: emp.status === "verified" ? emp.contact : "",
    reason: "",
    document: ""
  };
}

function mapJobRow(row) {
  return {
    id: row.id,
    employer: row.employer_id,
    title: row.title,
    kind: row.kind,
    jobType: row.job_type || (row.kind === "online" ? "online" : "part-time"),
    category: row.category || "",
    location: row.location || "",
    payType: row.pay_type || "hourly",
    rate: Number(row.rate),
    distance: Number(row.distance || 0),
    status: row.status,
    deadline: row.deadline || "",
    doc: Boolean(row.doc),
    description: row.description || "",
    skills: row.skills || "",
    requiredSkills: row.required_skills || "",
    requiredMajor: row.required_major || "",
    reason: row.reason || "",
    createdAt: row.created_at instanceof Date ? row.created_at.toISOString() : (row.created_at ? String(row.created_at) : ""),
    revisionOriginal: row.revision_original || undefined,
    revisionLocation: row.revision_location ?? undefined,
    shifts: parseJson(row.shifts_json, [])
  };
}

function mapWorkSessionRow(row) {
  return {
    id: row.id,
    applicationId: row.application_id,
    studentId: row.student_id,
    jobId: row.job_id,
    employerId: row.employer_id,
    shiftId: row.shift_id,
    checkInAt: row.check_in_at,
    checkInPhotoUrl: row.check_in_photo_url,
    checkOutAt: row.check_out_at,
    checkOutPhotoUrl: row.check_out_photo_url,
    hours: Number(row.hours || 0),
    amount: Number(row.amount || 0),
    status: row.status,
    paymentProof: row.payment_proof || "",
    note: row.note || ""
  };
}

function mapReportRow(row) {
  return {
    id: row.id,
    student: row.student_id,
    job: row.job_id,
    status: row.status,
    reason: row.reason,
    detail: row.detail,
    attachment: row.attachment || "",
    request: row.request || "",
    reply: row.reply || "",
    result: row.result || ""
  };
}

function hydrateApplications(appRows, sessionRows, chatRows) {
  const sessionsByApp = new Map();
  const workSessions = sessionRows.map(row => {
    const s = mapWorkSessionRow(row);
    if (!sessionsByApp.has(row.application_id)) sessionsByApp.set(row.application_id, []);
    sessionsByApp.get(row.application_id).push(s);
    return s;
  });

  const messagesByThread = new Map();
  for (const row of chatRows) {
    if (!messagesByThread.has(row.thread_key)) messagesByThread.set(row.thread_key, []);
    messagesByThread.get(row.thread_key).push({
      id: row.id,
      from: row.sender_role,
      text: row.text || "",
      photo: row.photo_url || undefined,
      status: row.status || "read",
      at: row.created_at
    });
  }

  const applications = appRows.map(row => {
    const threadKey = `${row.student_id}::${row.employer_id}`;
    return {
      id: row.id,
      student: row.student_id,
      job: row.job_id,
      employer: row.employer_id,
      shift: row.shift_id || undefined,
      status: row.status,
      hiringStage: row.hiring_stage || undefined,
      hiringNote: row.hiring_note || "",
      interview: parseJson(row.interview_json, null),
      profile: parseJson(row.profile_json, {}),
      doc: row.doc || "",
      work: row.work_status || undefined,
      in: row.work_in || undefined,
      out: row.work_out || undefined,
      amount: Number(row.work_amount || 0),
      proof: row.work_proof || "",
      studentReview: parseJson(row.student_review_json, null),
      employerReview: parseJson(row.employer_review_json, null),
      closedAt: row.closed_at || undefined,
      resignedAt: row.resigned_at || undefined,
      resignReason: row.resign_reason || "",
      messages: messagesByThread.get(threadKey) || [],
      workSessions: sessionsByApp.get(row.id) || []
    };
  });

  return { applications, workSessions };
}

async function loadTutors(db, ownerScope = null) {
  const requestsByTutor = new Map();
  if (ownerScope === "*") {
    for (const row of await db.prepare("SELECT * FROM tutor_requests ORDER BY created_at DESC").all()) {
      if (!requestsByTutor.has(row.tutor_id)) requestsByTutor.set(row.tutor_id, []);
      requestsByTutor.get(row.tutor_id).push({
        id: row.id,
        name: row.name,
        contact: row.contact,
        message: row.message,
        at: row.created_at
      });
    }
  } else if (ownerScope) {
    const reqRows = await db.prepare(`
      SELECT tr.* FROM tutor_requests tr
      JOIN tutors t ON t.id = tr.tutor_id
      WHERE t.owner_id = ?
      ORDER BY tr.created_at DESC
    `).all(ownerScope);
    for (const row of reqRows) {
      if (!requestsByTutor.has(row.tutor_id)) requestsByTutor.set(row.tutor_id, []);
      requestsByTutor.get(row.tutor_id).push({
        id: row.id,
        name: row.name,
        contact: row.contact,
        message: row.message,
        at: row.created_at
      });
    }
  }

  const reviewsByTutor = new Map();
  for (const row of await db.prepare("SELECT * FROM tutor_reviews ORDER BY created_at DESC").all()) {
    if (!reviewsByTutor.has(row.tutor_id)) reviewsByTutor.set(row.tutor_id, []);
    reviewsByTutor.get(row.tutor_id).push({
      id: row.id,
      reviewerName: row.reviewer_name,
      rating: Number(row.rating),
      comment: row.comment,
      at: row.created_at
    });
  }

  const tutorRows = await db.prepare("SELECT * FROM tutors ORDER BY created_at DESC").all();
  return tutorRows.map(row => ({
    id: row.id,
    owner: row.owner_id,
    category: row.category,
    subject: row.subject,
    level: row.level,
    rate: Number(row.rate),
    format: row.format,
    availability: row.availability,
    experience: row.experience,
    bannerUrl: row.banner_url || "",
    bannerText: row.banner_text || "",
    requests: (ownerScope === "*" || (ownerScope && row.owner_id === ownerScope))
      ? (requestsByTutor.get(row.id) || [])
      : [],
    reviews: reviewsByTutor.get(row.id) || []
  }));
}

async function getFullState(db = getDb()) {
  const students = {};
  for (const row of await db.prepare("SELECT * FROM students").all()) {
    students[row.id] = mapStudentRow(row);
  }

  const employers = {};
  for (const row of await db.prepare("SELECT * FROM employers").all()) {
    employers[row.id] = mapEmployerRow(row);
  }

  const jobs = (await db.prepare("SELECT * FROM jobs ORDER BY created_at ASC, id ASC").all()).map(mapJobRow);
  const { applications, workSessions } = hydrateApplications(
    await db.prepare("SELECT * FROM applications ORDER BY created_at ASC").all(),
    await db.prepare("SELECT * FROM work_sessions ORDER BY check_in_at DESC").all(),
    await db.prepare("SELECT * FROM chat_messages ORDER BY created_at ASC").all()
  );
  const tutors = await loadTutors(db, "*");
  const reports = (await db.prepare("SELECT * FROM reports ORDER BY created_at DESC").all()).map(mapReportRow);

  return {
    students,
    employers,
    jobs,
    applications,
    workSessions,
    tutors,
    reports,
    skillMatchingVersion: 1
  };
}

async function getScopedState(db = getDb(), user = null) {
  if (user && user.role === "admin") {
    return getFullState(db);
  }

  // Guest: public verified jobs & public tutor listings only (zero PII, zero chats/slips/reports)
  if (!user) {
    const employers = {};
    for (const row of await db.prepare("SELECT * FROM employers WHERE status = 'verified'").all()) {
      employers[row.id] = publicEmployer(mapEmployerRow(row));
    }
    const jobs = (await db.prepare(`
      SELECT j.* FROM jobs j
      JOIN employers e ON e.id = j.employer_id
      WHERE j.status = 'live' AND e.status = 'verified'
      ORDER BY j.created_at ASC, j.id ASC
    `).all()).map(mapJobRow);
    const tutors = await loadTutors(db, null);
    return {
      students: {},
      employers,
      jobs,
      applications: [],
      workSessions: [],
      tutors,
      reports: [],
      skillMatchingVersion: 1
    };
  }

  if (user.role === "student") {
    const myId = user.entityId;
    const students = {};
    if (myId) {
      const stuRow = await db.prepare("SELECT * FROM students WHERE id = ?").get(myId);
      if (stuRow) students[stuRow.id] = mapStudentRow(stuRow);
    }

    const appRows = myId
      ? await db.prepare("SELECT * FROM applications WHERE student_id = ? ORDER BY created_at ASC").all(myId)
      : [];
    const sessionRows = myId
      ? await db.prepare("SELECT * FROM work_sessions WHERE student_id = ? ORDER BY check_in_at DESC").all(myId)
      : [];
    const chatRows = myId
      ? await db.prepare("SELECT * FROM chat_messages WHERE student_id = ? ORDER BY created_at ASC").all(myId)
      : [];
    const { applications, workSessions } = hydrateApplications(appRows, sessionRows, chatRows);

    const employers = {};
    const empRows = myId
      ? await db.prepare(`
          SELECT DISTINCT e.* FROM employers e
          WHERE e.status = 'verified'
             OR e.id IN (
               SELECT j.employer_id FROM applications a
               JOIN jobs j ON j.id = a.job_id
               WHERE a.student_id = ?
             )
        `).all(myId)
      : await db.prepare("SELECT * FROM employers WHERE status = 'verified'").all();
    for (const row of empRows) {
      employers[row.id] = publicEmployer(mapEmployerRow(row));
    }

    const jobRows = myId
      ? await db.prepare(`
          SELECT DISTINCT j.* FROM jobs j
          JOIN employers e ON e.id = j.employer_id
          WHERE (j.status = 'live' AND e.status = 'verified')
             OR j.id IN (SELECT job_id FROM applications WHERE student_id = ?)
          ORDER BY j.created_at ASC, j.id ASC
        `).all(myId)
      : await db.prepare(`
          SELECT j.* FROM jobs j
          JOIN employers e ON e.id = j.employer_id
          WHERE j.status = 'live' AND e.status = 'verified'
          ORDER BY j.created_at ASC, j.id ASC
        `).all();
    const jobs = jobRows.map(mapJobRow);

    const reports = myId
      ? (await db.prepare("SELECT * FROM reports WHERE student_id = ? ORDER BY created_at DESC").all(myId)).map(mapReportRow)
      : [];
    const tutors = await loadTutors(db, myId || null);

    return {
      students,
      employers,
      jobs,
      applications,
      workSessions,
      tutors,
      reports,
      skillMatchingVersion: 1
    };
  }

  if (user.role === "employer") {
    const myEmpId = user.entityId;
    const employers = {};
    const empRows = myEmpId
      ? await db.prepare("SELECT * FROM employers WHERE id = ? OR status = 'verified'").all(myEmpId)
      : await db.prepare("SELECT * FROM employers WHERE status = 'verified'").all();
    for (const row of empRows) {
      const mapped = mapEmployerRow(row);
      employers[row.id] = row.id === myEmpId ? mapped : publicEmployer(mapped);
    }

    const jobRows = myEmpId
      ? await db.prepare(`
          SELECT DISTINCT j.* FROM jobs j
          JOIN employers e ON e.id = j.employer_id
          WHERE j.employer_id = ?
             OR (j.status = 'live' AND e.status = 'verified')
          ORDER BY j.created_at ASC, j.id ASC
        `).all(myEmpId)
      : await db.prepare(`
          SELECT j.* FROM jobs j
          JOIN employers e ON e.id = j.employer_id
          WHERE j.status = 'live' AND e.status = 'verified'
          ORDER BY j.created_at ASC, j.id ASC
        `).all();
    const jobs = jobRows.map(mapJobRow);

    const appRows = myEmpId
      ? await db.prepare(`
          SELECT a.* FROM applications a
          JOIN jobs j ON j.id = a.job_id
          WHERE j.employer_id = ?
          ORDER BY a.created_at ASC
        `).all(myEmpId)
      : [];
    const sessionRows = myEmpId
      ? await db.prepare(`
          SELECT DISTINCT ws.* FROM work_sessions ws
          LEFT JOIN jobs j ON j.id = ws.job_id
          WHERE ws.employer_id = ? OR j.employer_id = ?
          ORDER BY ws.check_in_at DESC
        `).all(myEmpId, myEmpId)
      : [];
    const chatRows = myEmpId
      ? await db.prepare("SELECT * FROM chat_messages WHERE employer_id = ? ORDER BY created_at ASC").all(myEmpId)
      : [];
    const { applications, workSessions } = hydrateApplications(appRows, sessionRows, chatRows);
    for (const app of applications) {
      // Application snapshot carries the real name; employers only ever see the nickname.
      const p = app.profile || (app.profile = {});
      p.name = String(p.nick || "").trim() || String(p.name || "").trim().split(/\s+/)[0] || "";
    }

    const students = {};
    if (myEmpId) {
      const stuRows = await db.prepare(`
        SELECT DISTINCT s.* FROM students s
        JOIN applications a ON a.student_id = s.id
        JOIN jobs j ON j.id = a.job_id
        WHERE j.employer_id = ?
      `).all(myEmpId);
      const hiredIds = new Set((await db.prepare(`
        SELECT DISTINCT a.student_id FROM applications a
        JOIN jobs j ON j.id = a.job_id
        WHERE j.employer_id = ? AND a.status = 'accepted' AND a.hiring_stage = 'hired'
          AND a.resigned_at IS NULL AND a.closed_at IS NULL
      `).all(myEmpId)).map(r => r.student_id));
      for (const row of stuRows) {
        students[row.id] = mapEmployerStudentSummary(row, {
          hired: hiredIds.has(row.id),
          conflictShiftIds: conflictShiftIdsFor(row, jobs.filter(j => j.employer === myEmpId))
        });
      }
    }

    const reports = myEmpId
      ? (await db.prepare(`
          SELECT r.* FROM reports r
          JOIN jobs j ON j.id = r.job_id
          WHERE j.employer_id = ?
          ORDER BY r.created_at DESC
        `).all(myEmpId)).map(mapReportRow)
      : [];
    const tutors = await loadTutors(db, null);

    return {
      students,
      employers,
      jobs,
      applications,
      workSessions,
      tutors,
      reports,
      skillMatchingVersion: 1
    };
  }

  return getScopedState(db, null);
}

module.exports = {
  ROOT_DIR,
  DATA_DIR,
  UPLOADS_DIR,
  ensureDirectories,
  initDb,
  getDb,
  closeDb,
  dropDatabase,
  tx,
  isDuplicateError,
  parseJson,
  makeId,
  inferJobType,
  isSafeLocalUploadUrl,
  getFullState,
  getScopedState
};
