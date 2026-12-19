-- ============================================================================
-- HappiU v2.0 — MySQL 8.0+ Schema (มหาวิทยาลัยนเรศวร)
-- แก้ไขโครงสร้างตารางได้ที่ไฟล์นี้โดยตรง (server/db.js จะรันไฟล์นี้ทุกครั้งที่เริ่มเซิร์ฟเวอร์)
-- หมายเหตุ: คอลัมน์วันที่/เวลาเก็บเป็น ISO-8601 string (VARCHAR) เพื่อให้พฤติกรรมเหมือนเดิม
-- ============================================================================

-- ----------------------------------------------------------------------------
-- 1. ข้อมูลอ้างอิงคณะและสาขาวิชา มหาวิทยาลัยนเรศวร (Reference Tables)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS faculties (
  id INT AUTO_INCREMENT PRIMARY KEY,
  name VARCHAR(255) NOT NULL UNIQUE
);

CREATE TABLE IF NOT EXISTS majors (
  id INT AUTO_INCREMENT PRIMARY KEY,
  faculty_id INT NOT NULL,
  name VARCHAR(255) NOT NULL,
  UNIQUE KEY uq_majors_faculty_name (faculty_id, name),
  FOREIGN KEY (faculty_id) REFERENCES faculties(id) ON DELETE CASCADE
);

-- ----------------------------------------------------------------------------
-- 2. บัญชีผู้ใช้งานกลาง (Unified Authentication)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS users (
  id VARCHAR(64) PRIMARY KEY,
  identifier VARCHAR(255) NOT NULL UNIQUE,            -- รหัสนิสิต / รหัสเจ้าหน้าที่ / อีเมลผู้ประกอบการ
  password_hash VARCHAR(255) NOT NULL,
  role VARCHAR(16) NOT NULL CHECK (role IN ('student', 'employer', 'admin')),
  display_name VARCHAR(255) NOT NULL,
  entity_id VARCHAR(64),                              -- อ้างอิง students.id หรือ employers.id
  email_verified_at VARCHAR(40),                      -- NULL = ยังไม่ยืนยันอีเมล (เข้าสู่ระบบไม่ได้)
  created_at VARCHAR(40) NOT NULL
);

-- รหัสยืนยันอีเมลแบบใช้ครั้งเดียว (เก็บเฉพาะ hash, หมดอายุ 10 นาที)
CREATE TABLE IF NOT EXISTS email_otps (
  email VARCHAR(255) PRIMARY KEY,
  code_hash VARCHAR(128) NOT NULL,
  salt VARCHAR(64) NOT NULL,
  expires_at VARCHAR(40) NOT NULL,
  attempts INT NOT NULL DEFAULT 0,
  last_sent_at VARCHAR(40) NOT NULL
);

-- ----------------------------------------------------------------------------
-- 3. โปรไฟล์นิสิตและผู้จ้าง (Profiles)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS students (
  id VARCHAR(64) PRIMARY KEY,
  code VARCHAR(64) NOT NULL UNIQUE,                   -- รหัสนิสิต เช่น 6631xxxx หรือ NU-DEMO-001
  name VARCHAR(255) NOT NULL,
  nick VARCHAR(100) DEFAULT '',
  year INT DEFAULT 1 CHECK (year BETWEEN 1 AND 8),
  faculty VARCHAR(255) DEFAULT '',
  major VARCHAR(255) DEFAULT '',
  contact VARCHAR(255) DEFAULT '',
  photo VARCHAR(512) DEFAULT '',                      -- URL รูปโปรไฟล์จริง (/uploads/profiles/...)
  intro TEXT DEFAULT (''),
  skills TEXT DEFAULT (''),
  experience TEXT DEFAULT (''),
  interests_json TEXT DEFAULT (''),
  availability TEXT DEFAULT (''),
  schedule_json TEXT DEFAULT (''),                    -- ตารางเรียน 2 มิติ (JSON Array)
  hide_skills_banner TINYINT DEFAULT 0 CHECK (hide_skills_banner IN (0, 1))
);

CREATE TABLE IF NOT EXISTS employers (
  id VARCHAR(64) PRIMARY KEY,
  name VARCHAR(255) NOT NULL,
  type VARCHAR(16) NOT NULL DEFAULT 'near' CHECK (type IN ('campus', 'near', 'online')),
  contact VARCHAR(255) NOT NULL DEFAULT '',
  status VARCHAR(16) NOT NULL DEFAULT 'pending' CHECK (status IN ('verified', 'pending', 'update')),
  reason TEXT DEFAULT (''),
  document VARCHAR(512) DEFAULT ''
);

-- ----------------------------------------------------------------------------
-- 4. ประกาศงาน (Jobs)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS jobs (
  id VARCHAR(64) PRIMARY KEY,
  employer_id VARCHAR(64) NOT NULL,
  title VARCHAR(255) NOT NULL,
  kind VARCHAR(16) NOT NULL DEFAULT 'near' CHECK (kind IN ('campus', 'near', 'online')),
  job_type VARCHAR(16) NOT NULL DEFAULT 'part-time' CHECK (job_type IN ('part-time', 'full-time', 'online')),
  category VARCHAR(100) DEFAULT '',
  location VARCHAR(255) DEFAULT '',
  pay_type VARCHAR(16) NOT NULL DEFAULT 'hourly' CHECK (pay_type IN ('hourly', 'fixed')),
  rate DOUBLE NOT NULL DEFAULT 0 CHECK (rate >= 0),
  distance DOUBLE DEFAULT 0 CHECK (distance >= 0),
  status VARCHAR(16) NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'review', 'edits', 'rejected', 'live', 'paused')),
  deadline VARCHAR(64) DEFAULT '',
  doc TINYINT DEFAULT 0 CHECK (doc IN (0, 1)),
  description TEXT DEFAULT (''),
  skills TEXT DEFAULT (''),
  required_skills TEXT DEFAULT (''),
  required_major VARCHAR(255) DEFAULT '',
  reason TEXT DEFAULT (''),
  revision_original TEXT NULL,
  revision_location VARCHAR(255) NULL,
  shifts_json TEXT NOT NULL DEFAULT (''),             -- ช่วงเวลาทำงานของประกาศ (JSON Array)
  created_at VARCHAR(40) NOT NULL,
  INDEX idx_jobs_employer_status (employer_id, status),
  INDEX idx_jobs_status (status),
  FOREIGN KEY (employer_id) REFERENCES employers(id) ON DELETE CASCADE
);

-- ----------------------------------------------------------------------------
-- 5. ใบสมัครงาน & สถานะการจ้างงาน (Applications)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS applications (
  id VARCHAR(64) PRIMARY KEY,
  student_id VARCHAR(64) NOT NULL,
  job_id VARCHAR(64) NOT NULL,
  employer_id VARCHAR(64) NOT NULL,
  shift_id VARCHAR(64),
  status VARCHAR(20) NOT NULL DEFAULT 'pending'
    CHECK (status IN ('pending', 'offered', 'accepted', 'declined', 'withdrawn', 'offer_declined', 'resigned')),
  hiring_stage VARCHAR(20) DEFAULT 'review'
    CHECK (hiring_stage IS NULL OR hiring_stage IN ('review', 'interview', 'training', 'hired')),
  hiring_note TEXT DEFAULT (''),
  interview_json TEXT NULL,
  profile_json TEXT DEFAULT (''),
  doc VARCHAR(512) DEFAULT '',
  work_status VARCHAR(32) NULL,
  work_in VARCHAR(64) NULL,
  work_out VARCHAR(64) NULL,
  work_amount DOUBLE DEFAULT 0,
  work_proof VARCHAR(512) DEFAULT '',
  student_review_json TEXT NULL,
  employer_review_json TEXT NULL,
  closed_at VARCHAR(40) NULL,
  resigned_at VARCHAR(40) NULL,
  resign_reason TEXT DEFAULT (''),
  created_at VARCHAR(40) NOT NULL,
  updated_at VARCHAR(40) NOT NULL,
  -- ป้องกันใบสมัครที่ยังเปิดอยู่ซ้ำ (1 นิสิต ต่อ 1 ประกาศ) — แทน partial unique index ของ SQLite
  active_key VARCHAR(160) AS (
    CASE WHEN status IN ('declined', 'withdrawn', 'offer_declined', 'resigned') THEN NULL
         ELSE CONCAT(student_id, '|', job_id) END
  ) VIRTUAL,
  UNIQUE KEY idx_apps_active_unique (active_key),
  INDEX idx_apps_student (student_id, status),
  INDEX idx_apps_employer (employer_id, status),
  INDEX idx_apps_job (job_id),
  INDEX idx_apps_student_job (student_id, job_id),
  FOREIGN KEY (student_id) REFERENCES students(id) ON DELETE CASCADE,
  FOREIGN KEY (job_id) REFERENCES jobs(id) ON DELETE CASCADE,
  FOREIGN KEY (employer_id) REFERENCES employers(id) ON DELETE CASCADE
);

-- ----------------------------------------------------------------------------
-- 6. รอบลงเวลาเข้า–ออกงานพร้อมรูปถ่ายลายน้ำเวลา (Multi-Session Attendance)
--    1 งาน (application) มีได้หลายรอบการทำงาน (1:N)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS work_sessions (
  id VARCHAR(64) PRIMARY KEY,
  application_id VARCHAR(64) NOT NULL,
  student_id VARCHAR(64) NOT NULL,
  job_id VARCHAR(64) NOT NULL,
  employer_id VARCHAR(64) NOT NULL,
  shift_id VARCHAR(64),
  check_in_at VARCHAR(40) NOT NULL,                   -- เวลาเข้างานจริงจากเซิร์ฟเวอร์ (ISO-8601)
  check_in_photo_url VARCHAR(512) NOT NULL,           -- รูปถ่ายเช็กอินพร้อมลายน้ำวัน–เวลา
  check_out_at VARCHAR(40) NULL,                      -- เวลาออกงานจริงจากเซิร์ฟเวอร์ (ISO-8601)
  check_out_photo_url VARCHAR(512) NULL,              -- รูปถ่ายเช็กเอาต์พร้อมลายน้ำวัน–เวลา
  hours DOUBLE DEFAULT 0 CHECK (hours >= 0),
  amount DOUBLE DEFAULT 0 CHECK (amount >= 0),
  status VARCHAR(20) NOT NULL DEFAULT 'checked_in'
    CHECK (status IN ('checked_in', 'pending_approval', 'approved', 'paid')),
  payment_proof VARCHAR(512) DEFAULT '',
  note TEXT DEFAULT (''),
  created_at VARCHAR(40) NOT NULL,
  updated_at VARCHAR(40) NOT NULL,
  INDEX idx_ws_app (application_id, check_in_at),
  INDEX idx_ws_student (student_id, status),
  INDEX idx_ws_employer (employer_id, status),
  FOREIGN KEY (application_id) REFERENCES applications(id) ON DELETE CASCADE,
  FOREIGN KEY (student_id) REFERENCES students(id) ON DELETE CASCADE,
  FOREIGN KEY (job_id) REFERENCES jobs(id) ON DELETE CASCADE,
  FOREIGN KEY (employer_id) REFERENCES employers(id) ON DELETE CASCADE
);

-- ----------------------------------------------------------------------------
-- 7. ข้อความแชท (Unified Chat Thread ต่อคู่ นิสิต-ร้านค้า)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS chat_messages (
  id VARCHAR(64) PRIMARY KEY,
  thread_key VARCHAR(160) NOT NULL,                   -- รูปแบบ "student_id::employer_id" (กันสร้างห้องซ้ำ)
  application_id VARCHAR(64) NULL,
  student_id VARCHAR(64) NOT NULL,
  employer_id VARCHAR(64) NOT NULL,
  sender_role VARCHAR(16) NOT NULL CHECK (sender_role IN ('student', 'employer')),
  text TEXT DEFAULT (''),
  photo_url VARCHAR(512) DEFAULT '',
  status VARCHAR(16) DEFAULT 'read' CHECK (status IN ('sending', 'read')),
  created_at VARCHAR(40) NOT NULL,
  INDEX idx_chat_thread (thread_key, created_at),
  FOREIGN KEY (application_id) REFERENCES applications(id) ON DELETE SET NULL,
  FOREIGN KEY (student_id) REFERENCES students(id) ON DELETE CASCADE,
  FOREIGN KEY (employer_id) REFERENCES employers(id) ON DELETE CASCADE
);

-- ----------------------------------------------------------------------------
-- 8. ระบบติวเตอร์ (ประกาศรับสอน, คำขอติดต่อ และรีวิว)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS tutors (
  id VARCHAR(64) PRIMARY KEY,
  owner_id VARCHAR(64) NOT NULL,
  category VARCHAR(32) NOT NULL DEFAULT 'other',
  subject VARCHAR(255) NOT NULL,
  level VARCHAR(64) NOT NULL,
  rate DOUBLE NOT NULL DEFAULT 0 CHECK (rate >= 0),
  format VARCHAR(16) NOT NULL DEFAULT 'online' CHECK (format IN ('online', 'inPerson', 'both')),
  availability TEXT NOT NULL DEFAULT (''),
  experience TEXT NOT NULL DEFAULT (''),
  banner_url VARCHAR(512) DEFAULT '',
  banner_text VARCHAR(255) DEFAULT '',
  created_at VARCHAR(40) NOT NULL,
  INDEX idx_tutors_owner (owner_id),
  FOREIGN KEY (owner_id) REFERENCES students(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS tutor_requests (
  id VARCHAR(64) PRIMARY KEY,
  tutor_id VARCHAR(64) NOT NULL,
  name VARCHAR(255) NOT NULL,
  contact VARCHAR(255) NOT NULL,
  message TEXT NOT NULL,
  created_at VARCHAR(40) NOT NULL,
  INDEX idx_tutor_requests_tutor (tutor_id),
  FOREIGN KEY (tutor_id) REFERENCES tutors(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS tutor_reviews (
  id VARCHAR(64) PRIMARY KEY,
  tutor_id VARCHAR(64) NOT NULL,
  reviewer_name VARCHAR(255) NOT NULL,
  rating INT NOT NULL CHECK (rating BETWEEN 1 AND 5),
  comment TEXT NOT NULL,
  created_at VARCHAR(40) NOT NULL,
  INDEX idx_tutor_reviews_tutor (tutor_id),
  FOREIGN KEY (tutor_id) REFERENCES tutors(id) ON DELETE CASCADE
);

-- ----------------------------------------------------------------------------
-- 9. เรื่องร้องเรียนงานเสี่ยงและการชี้แจง (Reports)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS reports (
  id VARCHAR(64) PRIMARY KEY,
  student_id VARCHAR(64) NOT NULL,
  job_id VARCHAR(64) NOT NULL,
  status VARCHAR(16) NOT NULL DEFAULT 'new' CHECK (status IN ('new', 'reviewing', 'closed')),
  reason VARCHAR(255) NOT NULL,
  detail TEXT NOT NULL,
  attachment VARCHAR(512) DEFAULT '',
  request TEXT DEFAULT (''),
  reply TEXT DEFAULT (''),
  result TEXT DEFAULT (''),
  created_at VARCHAR(40) NOT NULL,
  INDEX idx_reports_student (student_id),
  INDEX idx_reports_job (job_id),
  FOREIGN KEY (student_id) REFERENCES students(id) ON DELETE CASCADE,
  FOREIGN KEY (job_id) REFERENCES jobs(id) ON DELETE CASCADE
);

-- ----------------------------------------------------------------------------
-- SQL Views สำหรับตรวจสอบและสรุปข้อมูล (ใช้ npm run db:inspect)
-- ----------------------------------------------------------------------------
CREATE OR REPLACE VIEW v_login_accounts AS
SELECT
  u.identifier,
  u.role,
  u.display_name,
  COALESCE(s.faculty, e.type, 'มหาวิทยาลัยนเรศวร') AS unit,
  COALESCE(s.major, e.status, 'admin') AS detail
FROM users u
LEFT JOIN students s ON u.role = 'student' AND u.entity_id = s.id
LEFT JOIN employers e ON u.role = 'employer' AND u.entity_id = e.id;

CREATE OR REPLACE VIEW v_student_work_summary AS
SELECT
  s.code AS student_code,
  s.name AS student_name,
  j.title AS job_title,
  e.name AS employer_name,
  a.status AS employment_status,
  COUNT(ws.id) AS total_rounds,
  COALESCE(SUM(ws.hours), 0) AS total_hours,
  COALESCE(SUM(CASE WHEN ws.status = 'pending_approval' THEN ws.amount ELSE 0 END), 0) AS pending_baht,
  COALESCE(SUM(CASE WHEN ws.status = 'approved' THEN ws.amount ELSE 0 END), 0) AS approved_baht,
  COALESCE(SUM(CASE WHEN ws.status = 'paid' THEN ws.amount ELSE 0 END), 0) AS paid_baht
FROM applications a
JOIN students s ON s.id = a.student_id
JOIN jobs j ON j.id = a.job_id
JOIN employers e ON e.id = a.employer_id
LEFT JOIN work_sessions ws ON ws.application_id = a.id
GROUP BY a.id, s.code, s.name, j.title, e.name, a.status;

CREATE OR REPLACE VIEW v_job_overview AS
SELECT
  j.id,
  j.title,
  e.name AS employer_name,
  j.job_type,
  j.kind,
  j.pay_type,
  j.rate,
  j.status,
  (SELECT COUNT(*) FROM applications a WHERE a.job_id = j.id) AS applicant_count
FROM jobs j
JOIN employers e ON e.id = j.employer_id;
