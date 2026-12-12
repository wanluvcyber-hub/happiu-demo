const fs = require("fs");
const path = require("path");
const { DatabaseSync } = require("node:sqlite");

const ROOT_DIR = path.resolve(__dirname, "..");
const DATA_DIR = path.join(ROOT_DIR, "data");
const UPLOADS_DIR = process.env.HAPPIU_UPLOADS_DIR || path.join(ROOT_DIR, "uploads");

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

let dbInstance = null;

function getDbPath() {
  return process.env.HAPPIU_DB_PATH || path.join(DATA_DIR, "happiu.db");
}

function initDb(customPath) {
  ensureDirectories();
  const dbPath = customPath || getDbPath();
  if (dbPath !== ":memory:") {
    fs.mkdirSync(path.dirname(dbPath), { recursive: true });
  }
  const db = new DatabaseSync(dbPath);
  const schemaPath = path.join(__dirname, "schema.sql");
  const schemaSql = fs.readFileSync(schemaPath, "utf8");
  db.exec(schemaSql);
  migrate(db);

  dbInstance = db;
  return db;
}

// Additive migrations for databases created before a column existed.
function migrate(db) {
  const userCols = db.prepare("PRAGMA table_info(users)").all().map(c => c.name);
  if (!userCols.includes("email_verified_at")) {
    db.exec("ALTER TABLE users ADD COLUMN email_verified_at TEXT");
    // Accounts that existed before email verification keep working.
    db.exec("UPDATE users SET email_verified_at = created_at WHERE email_verified_at IS NULL");
  }
}

function getDb() {
  if (!dbInstance) return initDb();
  return dbInstance;
}

function closeDb() {
  if (dbInstance) {
    try { dbInstance.close(); } catch {}
    dbInstance = null;
  }
}

function parseJson(str, fallback) {
  if (!str) return fallback;
  try { return JSON.parse(str); } catch { return fallback; }
}

const crypto = require("crypto");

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

function mapEmployerStudentSummary(row) {
  return {
    id: row.id,
    code: "",
    name: row.name,
    nick: row.nick || "",
    year: row.year,
    faculty: row.faculty || "",
    major: row.major || "",
    contact: "",
    photo: row.photo || "",
    intro: row.intro || "",
    skills: row.skills || "",
    experience: row.experience || "",
    interests: parseJson(row.interests_json, []),
    availability: row.availability || "",
    schedule: parseJson(row.schedule_json, [])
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

function loadTutors(db, ownerScope = null) {
  const requestsByTutor = new Map();
  if (ownerScope === "*") {
    for (const row of db.prepare("SELECT * FROM tutor_requests ORDER BY created_at DESC").all()) {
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
    const reqRows = db.prepare(`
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
  for (const row of db.prepare("SELECT * FROM tutor_reviews ORDER BY created_at DESC").all()) {
    if (!reviewsByTutor.has(row.tutor_id)) reviewsByTutor.set(row.tutor_id, []);
    reviewsByTutor.get(row.tutor_id).push({
      id: row.id,
      reviewerName: row.reviewer_name,
      rating: Number(row.rating),
      comment: row.comment,
      at: row.created_at
    });
  }

  return db.prepare("SELECT * FROM tutors ORDER BY created_at DESC").all().map(row => ({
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

function getFullState(db = getDb()) {
  const students = {};
  for (const row of db.prepare("SELECT * FROM students").all()) {
    students[row.id] = mapStudentRow(row);
  }

  const employers = {};
  for (const row of db.prepare("SELECT * FROM employers").all()) {
    employers[row.id] = mapEmployerRow(row);
  }

  const jobs = db.prepare("SELECT * FROM jobs ORDER BY created_at ASC, id ASC").all().map(mapJobRow);
  const { applications, workSessions } = hydrateApplications(
    db.prepare("SELECT * FROM applications ORDER BY created_at ASC").all(),
    db.prepare("SELECT * FROM work_sessions ORDER BY check_in_at DESC").all(),
    db.prepare("SELECT * FROM chat_messages ORDER BY created_at ASC").all()
  );
  const tutors = loadTutors(db, "*");
  const reports = db.prepare("SELECT * FROM reports ORDER BY created_at DESC").all().map(mapReportRow);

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

function getScopedState(db = getDb(), user = null) {
  if (user && user.role === "admin") {
    return getFullState(db);
  }

  // Guest: public verified jobs & public tutor listings only (zero PII, zero chats/slips/reports)
  if (!user) {
    const employers = {};
    for (const row of db.prepare("SELECT * FROM employers WHERE status = 'verified'").all()) {
      employers[row.id] = publicEmployer(mapEmployerRow(row));
    }
    const jobs = db.prepare(`
      SELECT j.* FROM jobs j
      JOIN employers e ON e.id = j.employer_id
      WHERE j.status = 'live' AND e.status = 'verified'
      ORDER BY j.created_at ASC, j.id ASC
    `).all().map(mapJobRow);
    const tutors = loadTutors(db, null);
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
      const stuRow = db.prepare("SELECT * FROM students WHERE id = ?").get(myId);
      if (stuRow) students[stuRow.id] = mapStudentRow(stuRow);
    }

    const appRows = myId
      ? db.prepare("SELECT * FROM applications WHERE student_id = ? ORDER BY created_at ASC").all(myId)
      : [];
    const sessionRows = myId
      ? db.prepare("SELECT * FROM work_sessions WHERE student_id = ? ORDER BY check_in_at DESC").all(myId)
      : [];
    const chatRows = myId
      ? db.prepare("SELECT * FROM chat_messages WHERE student_id = ? ORDER BY created_at ASC").all(myId)
      : [];
    const { applications, workSessions } = hydrateApplications(appRows, sessionRows, chatRows);

    const employers = {};
    const empRows = myId
      ? db.prepare(`
          SELECT DISTINCT e.* FROM employers e
          WHERE e.status = 'verified'
             OR e.id IN (
               SELECT j.employer_id FROM applications a
               JOIN jobs j ON j.id = a.job_id
               WHERE a.student_id = ?
             )
        `).all(myId)
      : db.prepare("SELECT * FROM employers WHERE status = 'verified'").all();
    for (const row of empRows) {
      employers[row.id] = publicEmployer(mapEmployerRow(row));
    }

    const jobRows = myId
      ? db.prepare(`
          SELECT DISTINCT j.* FROM jobs j
          JOIN employers e ON e.id = j.employer_id
          WHERE (j.status = 'live' AND e.status = 'verified')
             OR j.id IN (SELECT job_id FROM applications WHERE student_id = ?)
          ORDER BY j.created_at ASC, j.id ASC
        `).all(myId)
      : db.prepare(`
          SELECT j.* FROM jobs j
          JOIN employers e ON e.id = j.employer_id
          WHERE j.status = 'live' AND e.status = 'verified'
          ORDER BY j.created_at ASC, j.id ASC
        `).all();
    const jobs = jobRows.map(mapJobRow);

    const reports = myId
      ? db.prepare("SELECT * FROM reports WHERE student_id = ? ORDER BY created_at DESC").all(myId).map(mapReportRow)
      : [];
    const tutors = loadTutors(db, myId || null);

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
      ? db.prepare("SELECT * FROM employers WHERE id = ? OR status = 'verified'").all(myEmpId)
      : db.prepare("SELECT * FROM employers WHERE status = 'verified'").all();
    for (const row of empRows) {
      const mapped = mapEmployerRow(row);
      employers[row.id] = row.id === myEmpId ? mapped : publicEmployer(mapped);
    }

    const jobRows = myEmpId
      ? db.prepare(`
          SELECT DISTINCT j.* FROM jobs j
          JOIN employers e ON e.id = j.employer_id
          WHERE j.employer_id = ?
             OR (j.status = 'live' AND e.status = 'verified')
          ORDER BY j.created_at ASC, j.id ASC
        `).all(myEmpId)
      : db.prepare(`
          SELECT j.* FROM jobs j
          JOIN employers e ON e.id = j.employer_id
          WHERE j.status = 'live' AND e.status = 'verified'
          ORDER BY j.created_at ASC, j.id ASC
        `).all();
    const jobs = jobRows.map(mapJobRow);

    const appRows = myEmpId
      ? db.prepare(`
          SELECT a.* FROM applications a
          JOIN jobs j ON j.id = a.job_id
          WHERE j.employer_id = ?
          ORDER BY a.created_at ASC
        `).all(myEmpId)
      : [];
    const sessionRows = myEmpId
      ? db.prepare(`
          SELECT DISTINCT ws.* FROM work_sessions ws
          LEFT JOIN jobs j ON j.id = ws.job_id
          WHERE ws.employer_id = ? OR j.employer_id = ?
          ORDER BY ws.check_in_at DESC
        `).all(myEmpId, myEmpId)
      : [];
    const chatRows = myEmpId
      ? db.prepare("SELECT * FROM chat_messages WHERE employer_id = ? ORDER BY created_at ASC").all(myEmpId)
      : [];
    const { applications, workSessions } = hydrateApplications(appRows, sessionRows, chatRows);

    const students = {};
    if (myEmpId) {
      const stuRows = db.prepare(`
        SELECT DISTINCT s.* FROM students s
        JOIN applications a ON a.student_id = s.id
        JOIN jobs j ON j.id = a.job_id
        WHERE j.employer_id = ?
      `).all(myEmpId);
      for (const row of stuRows) {
        students[row.id] = mapEmployerStudentSummary(row);
      }
    }

    const reports = myEmpId
      ? db.prepare(`
          SELECT r.* FROM reports r
          JOIN jobs j ON j.id = r.job_id
          WHERE j.employer_id = ?
          ORDER BY r.created_at DESC
        `).all(myEmpId).map(mapReportRow)
      : [];
    const tutors = loadTutors(db, null);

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
  parseJson,
  makeId,
  inferJobType,
  isSafeLocalUploadUrl,
  getFullState,
  getScopedState
};
