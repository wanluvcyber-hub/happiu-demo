/* === HappiU Core Application: Views, Router, Forms & Interactive Actions === */
let state = readState();
let role = state.signedIn && Object.hasOwn(names,state.demoRole) ? state.demoRole : "student";
let loginRole = role;
let loginMode = "login"; // "login" | "register" | "verify"
let registerType = "student"; // "student" | "employer"
let pendingEmail = "";
let demoMail = null; // demo inbox message (dev/demo mode only; the server omits it in production)
let demoLogin = false; // server flag ENABLE_DEMO_LOGIN
let navCollapsed = false;
let chatNavOpen = false;
let mobileChatView = "thread";
let filterSheetOpen = false; // phone bottom sheet on the job search page
let page = state.signedIn ? "home" : "landing";
let selected = {};
let filters = emptyFilters();
// AI ranking from /api/recommendations (LightGBM, tools/ml). Empty → fall back to the m1 formula order.
let mlRanking = { model: null, scores: {}, percents: {} };
let mlRankingInFlight = false;
let employerId = Object.hasOwn(state.employers,state.demoEmployer) ? state.demoEmployer : "cafe";
function applyServerState(serverState, user = null) {
  if (!serverState || typeof serverState !== "object") return;
  const keepSignedIn = user ? true : state.signedIn;
  const keepStudentId = user?.role === "student" ? user.entityId : state.studentId;
  const keepRole = user ? user.role : role;
  const keepEmployer = user?.role === "employer" ? user.entityId : employerId;
  Object.assign(state, {
    students: serverState.students || state.students,
    employers: serverState.employers || state.employers,
    jobs: serverState.jobs || state.jobs,
    applications: serverState.applications || state.applications,
    workSessions: serverState.workSessions || [],
    tutors: serverState.tutors || state.tutors,
    reports: serverState.reports || state.reports,
    chatReads: serverState.chatReads || state.chatReads || {},
    signedIn: keepSignedIn,
    studentId: keepStudentId && serverState.students?.[keepStudentId] ? keepStudentId : Object.keys(serverState.students || {})[0] || firstStudent,
    demoRole: keepRole,
    demoEmployer: keepEmployer && serverState.employers?.[keepEmployer] ? keepEmployer : Object.keys(serverState.employers || {})[0] || "cafe"
  });
  role = keepRole;
  employerId = state.demoEmployer;
  persist();
  refreshMlRanking();
}
// Fetch AI job scores for the signed-in student; re-render only when they change.
function refreshMlRanking() {
  if (!state.signedIn || role !== "student") { mlRanking = { model: null, scores: {}, percents: {} }; return; }
  if (mlRankingInFlight || typeof HappiUApi?.mlRecommendations !== "function") return;
  mlRankingInFlight = true;
  HappiUApi.mlRecommendations().then(res => {
    const next = { model: res?.model || null, scores: res?.scores || {}, percents: res?.percents || {} };
    const changed = JSON.stringify(next) !== JSON.stringify(mlRanking);
    mlRanking = next;
    if (changed && (page === "home" || page === "jobs")) render(false);
  }).catch(() => {}).finally(() => { mlRankingInFlight = false; });
}
// Swap the m1 % for the AI's calibrated "chance this job suits you" % (eligible, complete profiles only).
function withAiScore(match, jobId) {
  const pct = mlRanking.model ? mlRanking.percents[jobId] : undefined;
  if (!match || !match.eligible || !match.profileComplete || pct === undefined) return match;
  return { ...match, totalScore: pct, aiScore: true };
}
// Reorder eligible jobs by the AI score (ineligible jobs keep the m1 order, after them).
function applyMlOrder(ranked) {
  if (!mlRanking.model) return ranked;
  const score = entry => mlRanking.scores[entry.job.id] ?? -Infinity;
  const eligible = ranked.filter(entry => entry.match?.eligible).map(entry => ({ ...entry, match: withAiScore(entry.match, entry.job.id) }));
  const rest = ranked.filter(entry => !entry.match?.eligible);
  return [...eligible.sort((a, b) => score(b) - score(a)), ...rest];
}
function jobTypeBadge(job) {
  const jt = job?.jobType || (job?.kind === "online" ? "online" : "part-time");
  const entry = jobTypeLabels[jt] || jobTypeLabels["part-time"];
  return tag(entry[0], entry[1]);
}
const sessionClockFormat = new Intl.DateTimeFormat("th-TH", { day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit", hour12: false });
function formatSessionClock(iso) {
  if (!iso) return "—";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return String(iso);
  return sessionClockFormat.format(d) + " น.";
}
function emptyFilters() { return {kind:"all",q:"",jobType:"",pay:"",fav:false,category:"",duration:"",period:"",day:"",slotFrom:null,slotTo:null}; }
let announcing;
let announcingClear;
let announcingFrame;
const main = document.querySelector("#main");
const dialog = document.querySelector("#dialog");
const html = value => HappiUUtils.escapeHtml(value);
const currency = value => Number(value).toLocaleString("th-TH",{maximumFractionDigits:2}) + " บาท";
const jobBy = id => state.jobs.find(job => job.id === id);
const appBy = id => state.applications.find(app => app.id === id);
const shiftBy = (job, id) => job?.shifts?.find(shift => shift.id === id);
const time = shift => shift.day + " " + shift.start + "–" + shift.end + " น.";
const dayShort = { "จันทร์":"จ.", "อังคาร":"อ.", "พุธ":"พ.", "พฤหัสบดี":"พฤ.", "ศุกร์":"ศ.", "เสาร์":"ส.", "อาทิตย์":"อา." };
const timeResponsive = shift => '<span class="day-full">' + html(shift.day) + '</span><span class="day-short">' + html(dayShort[shift.day] || shift.day) + '</span> ' + html(shift.start + "–" + shift.end + " น.");
const minutes = value => Number(value.slice(0,2))*60 + Number(value.slice(3));
const hours = shift => (minutes(shift.end)-minutes(shift.start))/60;
const currentStudent = () => state.students[state.studentId];
const studentApplications = () => state.applications.filter(app => app.student === state.studentId);
const studentReportsList = () => state.reports.filter(report => report.student === state.studentId);
const classConflictFor = (student,shift) => (student.conflictShiftIds || []).includes(shift.id)
  ? {day:shift.day,start:shift.start,end:shift.end,course:"ตารางเรียน"}
  : (student.schedule || []).find(lesson =>
    shift.day === lesson.day && minutes(shift.start) < minutes(lesson.end) && minutes(shift.end) > minutes(lesson.start)
  );
const classConflict = shift => state.signedIn ? classConflictFor(currentStudent(),shift) : undefined;
const busy = shift => !!classConflict(shift);
const available = (job, shift, excludeAppId) => HappiUM3.availableShiftSlots(job, shift, state, excludeAppId);
const active = job => job.status === "live";
const existing = job => state.signedIn ? HappiUM3.hasActiveApplication(state, state.studentId, job.id) : null;
const ownsApplication = app => !!app && state.signedIn && role === "employer" && jobBy(app.job)?.employer === employerId;
const studentOwns = app => !!app && state.signedIn && role === "student" && app.student === state.studentId;
const applicantName = app => app?.profile?.name || state.students[app?.student]?.name || "นิสิต";
const canChat = app => studentOwns(app) || ownsApplication(app);
const newId = prefix => prefix + "-" + Date.now().toString(36) + "-" + Math.random().toString(36).slice(2,6);
const icon = name => '<span class="icon" aria-hidden="true"><svg viewBox="0 0 24 24">' + icons[name] + '</svg></span>';
const statusIcons = {good:"check",wait:"clock",bad:"error",info:"info"};
const tag = (label, kind="") => '<span class="tag ' + kind + '">' +
  (statusIcons[kind] ? icon(statusIcons[kind]) : "") + '<span>' + html(label) + '</span></span>';
const badge = values => tag(...values);
const button = (label, action, kind="primary", id="", disabled=false) => '<button type="button" class="' + kind + '" data-action="' + action + '" data-id="' + html(id) + '"' + (disabled ? " disabled" : "") + '>' + html(label) + '</button>';
const navButton = (label, to, kind="secondary") => '<button type="button" class="' + kind + '" data-route="' + to + '">' + html(label) + '</button>';
function headerMascotSrc() {
  if (page === "tutors") return tutorClayArt;
  return "";
}
function headerMascotPose() {
  if (page === "work") return "wave";
  if (page === "reports" || page === "report" || role === "admin") return "search";
  return "";
}
const pageHeaderMeta = {
  "student:profile": { icon: "person", tag: "ข้อมูลนิสิต ม.นเรศวร", desc: "จัดการข้อมูลนิสิต ทักษะ และพอร์ตฟอลิโอสมัครงานของคุณ" },
  "employer:profile": { icon: "person", tag: "สำหรับผู้จ้าง มน.", desc: "จัดการข้อมูลร้านค้า หน่วยงาน และสถานะการรับรองผู้จ้าง" },
  "employer:home": { icon: "briefcase", tag: "สำหรับผู้จ้าง มน.", desc: "สร้างและจัดการประกาศรับสมัครนิสิตพาร์ตไทม์ของคุณ" },
  "admin:home": { icon: "briefcase", tag: "เจ้าหน้าที่ มน.", desc: "สรุปคิวงานที่ต้องตรวจ สถิติผู้ใช้งาน และมูลค่าการจ้างงานในระบบ" },
  "admin:jobs": { icon: "list", tag: "ตรวจประกาศงาน", desc: "ประกาศจะปรากฏในหน้าหางานหลังเจ้าหน้าที่อนุมัติ" },
  "admin:profile": { icon: "check", tag: "รับรองผู้จ้าง", desc: "ตรวจสอบและรับรองสถานะผู้จ้างในระบบมหาวิทยาลัยนเรศวร" },
  "student:schedule": { icon: "calendar", tag: "จัดการเวลาเรียน", desc: "เพิ่มวิชาเรียนหรือกะทำงาน ระบบจะคัดงานที่ไม่ชนเวลาเรียนให้อัตโนมัติ" },
  "student:applications": { icon: "list", tag: "สถานะใบสมัคร", desc: "ติดตามสถานะใบสมัครและข้อความนัดหมายจากผู้จ้าง" },
  "employer:applications": { icon: "person", tag: "คัดเลือกผู้สมัคร", desc: "ตรวจรายชื่อผู้สมัคร นัดสัมภาษณ์ และส่งข้อเสนอกะงาน" },
  "student:work": { icon: "wallet", tag: "บันทึกเวลา & รายได้", desc: "เช็กกะงานที่กำลังจะมาถึง ชั่วโมงที่รับรอง และรายได้ทั้งหมด" },
  "employer:work": { icon: "clock", tag: "ตรวจสอบเวลางาน", desc: "ตรวจรายการวันที่และเวลาที่นิสิตบันทึกในกะเดียวกัน" },
  "student:reports": { icon: "flag", tag: "ศูนย์ช่วยเหลือ มน.", desc: "แจ้งปัญหาการทำงานหรือติดตามความคืบหน้ากับเจ้าหน้าที่ มน." },
  "employer:reports": { icon: "flag", tag: "ศูนย์ช่วยเหลือ มน.", desc: "ส่งคำชี้แจงและข้อมูลประกอบการตรวจสอบจากเจ้าหน้าที่ มน." },
  "admin:reports": { icon: "flag", tag: "ศูนย์รับเรื่องร้องเรียน", desc: "ตรวจสอบข้อร้องเรียนและติดตามคำชี้แจงจากนิสิตและผู้จ้าง" }
};
const bannerWaveSvg = () =>
  '<svg class="banner-wave-bg" viewBox="0 0 1000 220" preserveAspectRatio="none" aria-hidden="true">' +
    '<path d="M470,220 C590,95 750,155 1000,15 L1000,220 Z" fill="var(--bg3, #FFD3AD)" opacity="0.85"/>' +
    '<path d="M640,220 C760,120 880,155 1000,72 L1000,220 Z" fill="var(--c2, #F58220)" opacity="0.22"/>' +
    '<path d="M510,220 C640,108 785,160 1000,32" fill="none" stroke="var(--c2, #F58220)" stroke-width="2" opacity="0.45"/>' +
  '</svg>';
function bannerSummaryCard() {
  if (!state.signedIn) return "";
  let label = "", mainText = "", subText = "", pct = 64, pctLabel = "";
  if (role === "student") {
    const stu = currentStudent();
    if (page === "schedule") {
      const classes = Array.isArray(stu?.schedule) ? stu.schedule.length : 0;
      const busyDays = new Set((stu?.schedule || []).map(x => x.day));
      const freeWk = !busyDays.has("เสาร์") && !busyDays.has("อาทิตย์");
      label = "ตารางเรียนปัจจุบัน";
      mainText = classes + " วิชาในตาราง";
      subText = freeWk ? "เสาร์–อาทิตย์ว่างทั้งวัน · จับคู่กะอัตโนมัติ" : "จับคู่กะงานว่างอัตโนมัติ";
      pct = Math.min(100, Math.max(20, Math.round((classes / 10) * 100)));
    } else if (page === "applications") {
      const myApps = state.applications.filter(a => a.student === state.studentId);
      const pending = myApps.filter(a => a.status === "pending").length;
      const activeCnt = myApps.filter(a => a.status === "accepted").length;
      const offered = myApps.filter(a => a.status === "offered").length;
      label = "ความคืบหน้าล่าสุด";
      mainText = offered ? ("ข้อเสนอใหม่ " + offered + " · รอผล " + pending) : ("รอผล " + pending + " · รับเข้าทำ " + activeCnt);
      subText = "ใบสมัครทั้งหมด " + myApps.length + " รายการ";
      pct = myApps.length ? Math.min(100, Math.max(25, Math.round(((activeCnt + offered) / myApps.length) * 100))) : 20;
    } else if (page === "work") {
      const myApps = state.applications.filter(a => a.student === state.studentId && (a.status === "accepted" || a.status === "resigned"));
      const sessions = myApps.flatMap(a => a.workSessions || []);
      const paid = sessions.filter(s => s.status === "paid").reduce((sum, s) => sum + (Number(s.amount) || 0), 0);
      const approvedHrs = sessions.filter(s => s.status === "approved" || s.status === "paid").reduce((sum, s) => sum + (Number(s.hours) || 0), 0);
      const totalHrs = sessions.filter(s => ["pending_approval", "approved", "paid"].includes(s.status)).reduce((sum, s) => sum + (Number(s.hours) || 0), 0);
      const fmtHrs = v => v.toLocaleString("th-TH", { maximumFractionDigits: 1 });
      label = "รายได้สะสมที่ได้รับเงินแล้ว";
      mainText = currency(paid);
      subText = totalHrs > 0 ? ("รับรองแล้ว " + fmtHrs(approvedHrs) + " จากทั้งหมด " + fmtHrs(totalHrs) + " ชั่วโมง") : "ยังไม่มีรอบที่บันทึกเวลา";
      pct = totalHrs > 0 ? Math.min(100, Math.round((approvedHrs / totalHrs) * 100)) : 0;
      pctLabel = totalHrs > 0 ? (pct + "%") : "";
    } else if (page === "profile") {
      const skillCount = typeof HappiUM1?.skillList === "function" ? HappiUM1.skillList(stu?.skills).length : 0;
      label = "ความพร้อมโปรไฟล์";
      mainText = skillCount ? (skillCount + " ทักษะที่เลือก") : "ยังไม่ได้เพิ่มทักษะ";
      subText = (stu?.faculty || "มหาวิทยาลัยนเรศวร");
      pct = Math.min(100, Math.max(25, Math.round((skillCount / 6) * 100)));
    } else if (page === "reports") {
      const myReports = state.reports.filter(r => r.student === state.studentId);
      label = "สถานะเรื่องที่แจ้ง";
      mainText = myReports.length ? (myReports.length + " เรื่องในระบบ") : "ยังไม่มีเรื่องร้องเรียน";
      subText = "ติดตามผลจากเจ้าหน้าที่ มน.";
      pct = myReports.length ? 60 : 100;
    }
  } else if (role === "employer") {
    const myJobs = state.jobs.filter(j => j.employer === employerId);
    const myApps = state.applications.filter(a => ownsApplication(a));
    if (page === "home") {
      const liveCount = myJobs.filter(j => j.status === "live").length;
      label = "ภาพรวมประกาศงาน";
      mainText = "เปิดรับอยู่ " + liveCount + " งาน";
      subText = "ประกาศทั้งหมด " + myJobs.length + " รายการ";
      pct = myJobs.length ? Math.min(100, Math.max(24, Math.round((liveCount / myJobs.length) * 100))) : 25;
    } else if (page === "applications") {
      const waiting = myApps.filter(a => a.status === "pending").length;
      label = "ผู้สมัครรอดำเนินการ";
      mainText = "รอพิจารณา " + waiting + " คน";
      subText = "ผู้สมัครทั้งหมด " + myApps.length + " คน";
      pct = myApps.length ? Math.min(100, Math.max(25, Math.round(((myApps.length - waiting) / myApps.length) * 100))) : 25;
    } else if (page === "work") {
      const sessions = myApps.flatMap(a => a.workSessions || []);
      const waitApprove = sessions.filter(s => s.status === "pending_approval").length;
      const waitPay = sessions.filter(s => s.status === "approved").length;
      label = "รายการรอดำเนินการ";
      mainText = "รอรับรอง " + waitApprove + " รอบ";
      subText = "รอโอนเงิน " + waitPay + " รอบ";
      pct = sessions.length ? Math.min(100, Math.max(25, Math.round(((sessions.length - waitApprove) / sessions.length) * 100))) : 50;
    } else if (page === "profile") {
      const emp = state.employers[employerId];
      label = "สถานะผู้จ้าง";
      mainText = emp?.status === "verified" ? "ผ่านการรับรองแล้ว" : "รอเจ้าหน้าที่ตรวจสอบ";
      subText = emp?.name || "ผู้จ้าง มน.";
      pct = emp?.status === "verified" ? 100 : 50;
    } else if (page === "reports") {
      const empReports = state.reports.filter(r => r.employer === employerId);
      label = "เรื่องที่เกี่ยวข้อง";
      mainText = empReports.length ? (empReports.length + " เรื่องในระบบ") : "ยังไม่มีเรื่องร้องเรียน";
      subText = "ประสานงานกับเจ้าหน้าที่ มน.";
      pct = empReports.length ? 60 : 100;
    }
  } else if (role === "admin") {
    const pendingJobs = state.jobs.filter(j => j.status === "review").length;
    const pendingEmps = Object.values(state.employers).filter(e => e.status !== "verified").length;
    const openReports = state.reports.filter(r => r.status !== "closed").length;
    label = "คิวงานเจ้าหน้าที่ มน.";
    mainText = "ประกาศ " + pendingJobs + " · ผู้จ้าง " + pendingEmps;
    subText = "เรื่องร้องเรียนรอตรวจ " + openReports + " เรื่อง";
    pct = (pendingJobs + pendingEmps + openReports) ? 58 : 100;
  }
  if (!mainText) return "";
  return '<div class="banner-mini-stat">' +
    '<div class="banner-stat-head"><small>' + html(label) + '</small><span class="banner-live-dot" aria-hidden="true"></span></div>' +
    '<strong>' + html(mainText) + '</strong>' +
    '<div class="banner-stat-sub-row"><span>' + html(subText) + '</span>' +
      (pctLabel ? '<span class="banner-stat-pct">' + html(pctLabel) + '</span>' : '') +
    '</div>' +
    '<div class="banner-mini-bar" aria-hidden="true"><i style="width:' + pct + '%"></i></div>' +
  '</div>';
}
const header = (title, desc="") => {
  const m = headerMascotSrc();
  const pose = m ? "" : headerMascotPose();
  const artHtml = m
    ? '<img class="pagehead-art" src="' + m + '" alt="" aria-hidden="true">'
    : (pose ? mascot(pose, 96, { className: "pagehead-mascot" }) : "");
  const meta = pageHeaderMeta[role + ":" + page] || {};
  const finalDesc = desc || meta.desc || "";
  const glyph = (meta.icon && icons[meta.icon]) ? '<span class="pagehead-badge" aria-hidden="true">' + icon(meta.icon) + '</span>' : '';
  const tagHtml = meta.tag ? '<span class="banner-tag"><span class="banner-tag-dot" aria-hidden="true"></span>' + html(meta.tag) + '</span>' : '';
  const statHtml = m ? "" : bannerSummaryCard();
  return '<header class="pagehead' + (artHtml ? ' pagehead-illustrated' : '') + (statHtml ? ' pagehead-with-stat' : '') + '" data-page="' + html(page) + '">' +
    bannerWaveSvg() +
    '<div class="pagehead-main">' + glyph + '<div>' + tagHtml + '<h1>' + html(title) + '</h1>' +
    (finalDesc ? '<p>' + html(finalDesc) + '</p>' : '') + '</div></div>' +
    artHtml + statHtml + '</header>';
};
const panel = body => '<section class="panel">' + body + '</section>';
const actions = body => '<div class="actions">' + body + '</div>';
const mascot = (pose, size, opts) => window.HappiUMascot ? HappiUMascot.html(pose, Object.assign({ size }, opts)) : "";
const empty = (title, detail, next="", pose="confused") => '<div class="empty">' + mascot(pose, 112) + '<h3>' + html(title) + '</h3><p>' + html(detail) + '</p>' + next + '</div>';
const callout = (message, kind="") => '<p class="callout ' + kind + '">' + html(message) + '</p>';
const dataList = rows => '<dl>' + rows.map(([k,v]) => '<dt>' + html(k) + '</dt><dd>' + html(v) + '</dd>').join("") + '</dl>';
const pwEye = '<svg class="pw-eye" viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M1 12s4-7 11-7 11 7 11 7-4 7-11 7S1 12 1 12z"/><circle cx="12" cy="12" r="3"/></svg>' +
  '<svg class="pw-eye-off" viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M17.94 17.94A10.9 10.9 0 0 1 12 19C5 19 1 12 1 12a18.5 18.5 0 0 1 5.06-5.94M9.9 4.24A10.9 10.9 0 0 1 12 4c7 0 11 8 11 8a18.5 18.5 0 0 1-2.16 3.19M14.12 14.12a3 3 0 1 1-4.24-4.24M1 1l22 22"/></svg>';
const field = (label,name,value="",type="text",extra="") => {
  const input = '<input type="' + type + '" name="' + name + '" value="' + html(value) + '" ' + extra + '>';
  if (type !== "password") return '<label class="field">' + html(label) + input + '</label>';
  return '<label class="field">' + html(label) + '<span class="pw-wrap">' + input +
    '<button type="button" class="pw-toggle" data-pw-toggle aria-label="แสดงรหัสผ่าน" aria-pressed="false">' + pwEye + '</button></span></label>';
};
const area = (label,name,value="",required=true) => '<label class="field">' + html(label) + '<textarea name="' + name + '" maxlength="600"' + (required ? " required" : "") + '>' + html(value) + '</textarea></label>';
const selectField = (label,name,options,value) => '<label class="field">' + html(label) + '<select name="' + name + '">' + options.map(([v,l]) => '<option value="' + html(v) + '"' + (v === value ? ' selected' : '') + '>' + html(l) + '</option>').join("") + '</select></label>';
const row = (body, controls="") => '<article class="work-row"><div>' + body + '</div>' + (controls ? actions(controls) : "") + '</article>';
const form = (id, body, submit) => '<form data-form="' + id + '">' + body + '<div class="actions"><button class="primary" type="submit">' + html(submit) + '</button></div><p class="helper" role="alert" data-form-error></p></form>';
function skillTags(values) {
  return values.map(skill => '<button type="button" class="tag skill-tag" data-remove-skill="' +
    html(skill) + '" aria-label="' + html("ลบทักษะ " + skill) + '">' + html(skill) +
    ' <span aria-hidden="true">×</span></button>').join("");
}

const starterSkills = new Map([
  ["Excel พื้นฐาน","ใช้ Excel พื้นฐาน"],
  ["คีย์ข้อมูล","คีย์ข้อมูล"],
  ["Canva","ทำโปสเตอร์ด้วย Canva"],
  ["ช่วยลงทะเบียนกิจกรรม","ช่วยลงทะเบียนกิจกรรม"]
]);

const skillSearchWords = {
  "ชงกาแฟ":"บาริสต้า barista coffee",
  "ทำเครื่องดื่ม":"ร้านกาแฟ คาเฟ่",
  "คิดเงิน":"แคชเชียร์ cashier",
  "จัดสต็อก":"สต๊อก stock คลังสินค้า",
  "คีย์ข้อมูล":"ป้อนข้อมูล กรอกข้อมูล data entry",
  "Google Sheets":"กูเกิลชีต สเปรดชีต ตาราง",
  "Microsoft Excel":"เอ็กเซล เอกเซล ตาราง spreadsheet",
  "Excel พื้นฐาน":"เอ็กเซล เอกเซล ตาราง",
  "Canva":"แคนวา แคนว่า ออกแบบ โปสเตอร์",
  "ตัดต่อวิดีโอ":"วิดีโอ วีดีโอ video คลิป editing",
  "ถ่ายภาพ":"ช่างภาพ ถ่ายรูป photo",
  "ตัดต่อด้วย CapCut":"แคปคัต ตัดคลิป",
  "ทำซับไตเติล":"ซับคลิป คำบรรยาย subtitle",
  "สอนเด็ก":"ติวเตอร์ tutor สอนพิเศษ",
  "แพ็กสินค้า":"แพ็คสินค้า แพ็กของ แพ็คของ",
  "ช่วยลงทะเบียนกิจกรรม":"อีเวนต์ event เช็กชื่อ"
};

function quickSkillResults(query, values) {
  const term = query.normalize("NFC").toLowerCase().trim();
  const key = HappiUM1.skillKey(term);
  const selectedKeys = new Set(values.map(HappiUM1.skillKey));
  const options = term ? HappiUM1.skillOptions.filter(skill =>
    HappiUM1.skillKey(skill) === key || skill.toLowerCase().includes(term) ||
    skillSearchWords[skill]?.includes(term) || starterSkills.get(skill)?.toLowerCase().includes(term)
  ).sort((a,b) => Number(b.toLowerCase().startsWith(term)) - Number(a.toLowerCase().startsWith(term)))
    : [...starterSkills.keys()];
  const suggestions = options.filter(skill => !selectedKeys.has(HappiUM1.skillKey(skill))).slice(0,10);
  if (!suggestions.length && term) return '<p class="helper">เพิ่มคำที่พิมพ์เป็นทักษะของคุณได้</p>';
  return suggestions.map(skill => '<button type="button" class="quick-skill" data-quick-skill="' +
    html(skill) + '">' + icon("plus") + html(term ? skill : starterSkills.get(skill)) + '</button>').join("");
}

function skillPicker(label, name, value, help = "") {
  const values = HappiUM1.skillList(value);
  return '<fieldset class="skill-picker" data-skill-picker><legend>' + html(label) + '</legend>' +
    (help ? '<p class="helper">' + html(help) + '</p>' : "") +
    '<input type="hidden" name="' + name + '" value="' + html(values.join(", ")) + '">' +
    '<div class="skill-tags" data-skill-tags>' + skillTags(values) + '</div>' +
    '<div class="skill-picker-split">' +
      '<div class="skill-box">' +
        '<span class="skill-box-title">ทักษะแนะนำ (แตะเพื่อเลือก)</span>' +
        '<div class="quick-skills" role="group" aria-label="ทักษะที่แนะนำ" data-quick-skills>' +
        quickSkillResults("",values) + '</div>' +
      '</div>' +
      '<div class="skill-box">' +
        '<span class="skill-box-title">ทักษะที่อยากเพิ่มเอง</span>' +
        '<div class="skill-entry">' + field("พิมพ์ชื่อทักษะที่ต้องการเพิ่ม","", "", "text",
          'maxlength="80" autocomplete="off" data-skill-input placeholder="เช่น ชงกาแฟ, Excel, ถ่ายรูป"') +
        '<button type="button" class="secondary" data-add-skill>เพิ่มทักษะ</button></div>' +
      '</div>' +
    '</div>' +
    '<p class="helper skill-feedback" data-skill-feedback role="status"></p></fieldset>';
}

function updateSkillPicker(picker, removal, choice) {
  const input = picker.querySelector("[data-skill-input]");
  const saved = picker.querySelector('input[type="hidden"]');
  const feedback = picker.querySelector("[data-skill-feedback]");
  const values = HappiUM1.skillList(saved.value);
  const pending = choice || input.value.trim();
  if (!removal && !pending) return true;

  const next = removal ? values.filter(skill => skill !== removal)
    : HappiUM1.skillList([...values,pending].join(","));
  if (!removal && next.length > 20 && next.length > values.length) {
    feedback.textContent = "เลือกได้สูงสุด 20 ทักษะต่อรายการ";
    input.focus();
    return false;
  }
  saved.value = next.join(", ");
  picker.querySelector("[data-skill-tags]").innerHTML = skillTags(next);
  if (!removal) input.value = "";
  const quick = picker.querySelector("[data-quick-skills]");
  if (quick) quick.innerHTML = quickSkillResults(input.value,next);
  feedback.textContent = removal ? "ลบ " + removal + " แล้ว"
    : next.length === values.length ? "ทักษะนี้อยู่ในรายการแล้ว" : "เพิ่มทักษะแล้ว";
  input.focus();
  return true;
}

const headingRow = (title, status="") => '<div class="labelrow"><h3>' + html(title) + '</h3>' + status + '</div>';

// Pick a mascot pose for a status message: problems -> stop, done -> celebrate.
function announcePose(message) {
  const m = String(message || "");
  if (/ไม่สำเร็จ|ไม่ได้|ไม่พบ|ผิดพลาด|ล้มเหลว|ชนตาราง|ชนเวลา|กรุณา|ต้อง/.test(m)) return "stop";
  if (/แล้ว|สำเร็จ|เรียบร้อย/.test(m)) return "celebrate";
  return "";
}
function announce(message, pose = announcePose(message)) {
  const notice = document.querySelector("#announcement");
  if (!notice) return;
  clearTimeout(announcing);
  clearTimeout(announcingClear);
  if (typeof cancelAnimationFrame === "function") cancelAnimationFrame(announcingFrame);
  if (!message) {
    notice.classList.remove("is-visible");
    notice.textContent = "";
    return;
  }
  const wasVisible = notice.classList.contains("is-visible");
  notice.textContent = "";
  const noticeText = document.createElement("span");
  noticeText.className = "notice-text";
  noticeText.textContent = message;
  notice.appendChild(noticeText);
  if (pose && window.HappiUMascot) {
    notice.insertAdjacentHTML("afterbegin", HappiUMascot.html(pose, { size: 26, still: true }));
  }
  if (!wasVisible) {
    void notice.offsetWidth;
    if (typeof requestAnimationFrame === "function") {
      announcingFrame = requestAnimationFrame(() => { notice.classList.add("is-visible"); });
    } else {
      notice.classList.add("is-visible");
    }
  }
  announcing = setTimeout(() => {
    notice.classList.remove("is-visible");
    announcingClear = setTimeout(() => {
      if (!notice.classList.contains("is-visible")) notice.textContent = "";
    }, 180);
  }, 4200);
}
function persist() {
  try {
    // Store only lightweight UI preferences — never dump the entire DB/PII snapshot into localStorage
    localStorage.setItem(key + ":ui", JSON.stringify({
      role,
      page,
      studentId: state.studentId,
      demoEmployer: state.demoEmployer,
      signedIn: !!state.signedIn
    }));
    localStorage.removeItem(key);
    return true;
  } catch {
    return false;
  }
}
function save(message) {
  persist();
  render(false);
  if (message) announce(message);
}
const GUEST_ROUTES = new Set(["landing", "home", "jobs", "detail", "login", "tutors", "tutor-detail", "privacy"]);
let lastSyncedHash = "";
function isKnownRoute(name) {
  return name === "login" ||
    Object.hasOwn(tutorPages, name) ||
    Object.hasOwn(pages.student, name) ||
    Object.hasOwn(pages.employer, name) ||
    Object.hasOwn(pages.admin, name);
}
function encodeRouteHash(targetPage, params = {}) {
  const sp = new URLSearchParams();
  for (const [k, val] of Object.entries(params || {})) {
    if (val === undefined || val === null || val === "") continue;
    if (typeof val === "object") {
      try {
        const serialized = JSON.stringify(val);
        if (serialized && serialized !== "{}") sp.set(k, serialized);
      } catch {}
    } else {
      sp.set(k, String(val));
    }
  }
  const qs = sp.toString();
  return "#" + encodeURIComponent(targetPage) + (qs ? "?" + qs : "");
}
function decodeRouteHash(rawHash) {
  const clean = String(rawHash || "").replace(/^#/, "");
  if (!clean) return null;
  const qIdx = clean.indexOf("?");
  const rawPage = qIdx >= 0 ? clean.slice(0, qIdx) : clean;
  const query = qIdx >= 0 ? clean.slice(qIdx + 1) : "";
  let targetPage = "";
  try {
    targetPage = decodeURIComponent(rawPage);
  } catch {
    return null;
  }
  if (!isKnownRoute(targetPage)) return null;
  const params = {};
  if (query) {
    const sp = new URLSearchParams(query);
    for (const [k, v] of sp.entries()) {
      if (k === "criteria") {
        try {
          const parsed = JSON.parse(v);
          if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) params[k] = parsed;
        } catch {}
      } else if (k === "showWorkplace" || k === "showRecommendations") {
        params[k] = v === "true";
      } else if (k === "setupStep") {
        const num = Number(v);
        if (Number.isFinite(num)) params[k] = num;
      } else {
        params[k] = v;
      }
    }
  }
  return { page: targetPage, params };
}
function syncHashFromRoute({ replace = false } = {}) {
  if (typeof window === "undefined" || !window.location) return;
  const nextHash = encodeRouteHash(page, selected);
  lastSyncedHash = nextHash;
  if (window.location.hash === nextHash) return;
  if (replace && window.history && typeof window.history.replaceState === "function") {
    try {
      window.history.replaceState(null, "", nextHash);
      return;
    } catch {}
  }
  window.location.hash = nextHash;
}
// ---- Skeleton loading: shown while the app boots and briefly on every page change ----
const ROUTE_SKELETON_MS = 300;   // minimum time a skeleton stays up once shown (avoids a flash)
const BOOT_SKELETON_DELAY_MS = 150; // real loading faster than this never shows a skeleton
let routeSkelTimer = 0;
const skeletonKinds = {
  home:"home", landing:"home", jobs:"list", tutors:"list", applications:"list", reports:"list", chat:"chat", schedule:"grid", work:"income", profile:"profile",
  detail:"detail", "tutor-detail":"detail", apply:"form", offer:"form", report:"form", editor:"form", "tutor-editor":"form", login:"form", privacy:"form"
};
function skeletonPage(kind) {
  // Same shells / spacing as the real cards so the page does not jump when content arrives
  const jobCard = '<div class="sk-jl"><i class="sk sk-jl-thumb"></i><div class="sk-jl-body"><i class="sk sk-line w80"></i><i class="sk sk-line w60"></i><i class="sk sk-line w70"></i><i class="sk sk-line w40"></i></div></div>';
  const pickCard = '<div class="sk-hp"><i class="sk sk-hp-thumb"></i><div class="sk-hp-body"><i class="sk sk-line w80"></i><i class="sk sk-line w60"></i></div><i class="sk sk-hp-pay"></i></div>';
  const rep = (html, n) => Array.from({ length: n }, () => html).join("");
  const title = '<i class="sk sk-line sk-title w50"></i>';
  const parts = {
    home: '<i class="sk sk-welcome"></i><i class="sk sk-ai"></i>' + title + rep(pickCard, 3),
    list: '<i class="sk sk-herobar"></i><i class="sk sk-seg"></i><i class="sk sk-searchbar"></i><div class="sk-pills"><i class="sk sk-pill"></i><i class="sk sk-pill"></i><i class="sk sk-pill"></i><i class="sk sk-pill"></i></div><div class="sk-countrow"><i class="sk sk-line w40"></i><i class="sk sk-sort"></i></div>' + rep(jobCard, 4),
    detail: '<i class="sk sk-welcome"></i>' + title + '<i class="sk sk-line w90"></i><i class="sk sk-line w80"></i><i class="sk sk-line w60"></i><i class="sk sk-block"></i>',
    grid: '<i class="sk sk-herobar"></i><div class="sk-grid">' + rep('<i class="sk"></i>', 24) + '</div>',
    income: '<div class="sk-two"><i class="sk sk-total"></i><i class="sk sk-total"></i></div><i class="sk sk-block"></i>' + rep(pickCard, 2),
    profile: '<i class="sk sk-welcome"></i>' + title + '<i class="sk sk-line w90"></i><i class="sk sk-line w80"></i><i class="sk sk-block"></i>',
    chat: rep(pickCard, 6),
    form: title + '<i class="sk sk-searchbar"></i><i class="sk sk-searchbar"></i><i class="sk sk-searchbar"></i><i class="sk sk-block"></i>'
  };
  return '<div class="sk-page" role="status" aria-live="polite"><span class="sr-only">กำลังโหลด…</span>' + (parts[kind] || parts.list) + '</div>';
}
let skeletonShownAt = 0;
function showRouteSkeleton() {
  mainNav();
  main.innerHTML = skeletonPage(skeletonKinds[page] || "list");
  main.setAttribute("aria-busy", "true");
  skeletonShownAt = Date.now();
}
let chatReturn = null; // where the user came from before opening chat
function go(next, params = {}, options = {}) {
  const prevPage = page;
  const prevSelected = selected;
  if (next === "chat" && prevPage !== "chat" && prevPage && prevPage !== "login") chatReturn = { page: prevPage, params: prevSelected || {} };
  const { syncHash = true, replaceHash = false } = options;
  chatNavOpen = false;
  if (filterSheetOpen) { filterSheetOpen = false; document.body.classList.remove("filter-sheet-open"); }
  if (next === "chat") {
    mobileChatView = params.mobileView === "list" || params.mobileView === "thread"
      ? params.mobileView
      : (params.app ? "thread" : "list");
  }
  if (!state.signedIn && !GUEST_ROUTES.has(next)) {
    loginRole = "student";
    page = "login";
    selected = {after:next, ...params};
  } else {
    page = next;
    selected = params;
  }
  if (syncHash) {
    syncHashFromRoute({ replace: replaceHash });
  }
  clearTimeout(routeSkelTimer);
  const sameSegment = role === "student" && state.signedIn && phoneSegmentGroups.some(g => g.pages.includes(prevPage) && g.pages.includes(next));
  if (options.instant || sameSegment || !ROUTE_SKELETON_MS || typeof window === "undefined") { render(true); return; }
  showRouteSkeleton();
  routeSkelTimer = setTimeout(() => render(true), ROUTE_SKELETON_MS);
}
if (typeof window !== "undefined") {
  window.addEventListener("hashchange", () => {
    const currentHash = window.location.hash || "";
    if (currentHash === lastSyncedHash) return;
    lastSyncedHash = currentHash;
    if (!currentHash || currentHash === "#") {
      go(state.signedIn ? "home" : "landing", {}, { syncHash: false });
      return;
    }
    const decoded = decodeRouteHash(currentHash);
    if (decoded) {
      go(decoded.page, decoded.params, { syncHash: false });
    }
  });
}
function showDialog(title, content, choice) {
  dialog.innerHTML = '<h2 id="dialog-title">' + html(title) + '</h2>' + content + actions(button("ปิด","close-dialog","secondary") + (choice || ""));
  HappiUUtils.openModal(dialog);
}
function jobFacts(job, shift) {
  return dataList([["ผู้จ้าง",state.employers[job.employer].name],["สถานที่",job.location],["หน้าที่",job.description],...(shift ? [["เวลาทำงานที่เสนอ",time(shift)+" · ทำงาน "+hours(shift).toLocaleString("th-TH",{maximumFractionDigits:1})+" ชม./วัน"]] : []),["ค่าจ้าง",HappiUM2.formatJobPay(job, { currency })]]);
}

const jobArt = {
  "coffee": "/img/employers/coffee.webp",
  "books": "/img/employers/books.webp",
  "event": "/img/employers/event.webp",
  "pawstay": "/img/employers/pawstay.webp",
  "petcorner": "/img/employers/petcorner.webp",
  "campusmart": "/img/employers/campusmart.webp",
  "campusstudio": "/img/employers/campusstudio.webp",
  "learnroom": "/img/employers/learnroom.webp",
  "sport": "/img/employers/sport.webp",
  "print": "/img/employers/print.webp",
  "remote": "/img/employers/remote.webp"
};

const employerArtMap = {
  cafe:"coffee",
  library:"books",
  activities:"event",
  pawstay:"pawstay",
  petcorner:"petcorner",
  campusmart:"campusmart",
  campusstudio:"campusstudio",
  learnroom:"learnroom",
  sports:"sport",
  copyshop:"print"
};
function employerArtKind(employerId) {
  return employerArtMap[employerId] || "";
}
function employerEmblemHtml(employerId) {
  const employer = state.employers[employerId];
  const kind = employerArtKind(employerId);
  const image = jobArt[kind];
  const glyph = employer?.type === "campus" ? "campus" : "briefcase";
  return '<span class="job-emblem" data-art="' + kind + '">' + (image ? '<img src="' + image + '" alt="">' : icon(glyph)) + '</span>';
}
function jobArtKind(job) {
  if (job.kind === "online") return employerArtKind(job.employer) || "remote";
  if (employerArtKind(job.employer)) return employerArtKind(job.employer);
  if (job.category === "ดูแลสัตว์เลี้ยง") return "pawstay";
  if (job.category === "สอนและการศึกษา") return "learnroom";
  if (job.category === "อีเวนต์") return "event";
  if (job.category === "ร้านอาหารและกาแฟ") return "coffee";
  return "briefcase";
}

const phoneLabels = {
  student:{home:"หน้าแรก", jobs:"หางาน", tutors:"Happy Life", schedule:"ตารางเรียน/งาน", applications:"ใบสมัคร", work:"รายได้", wellbeing:"สุขภาวะ", chat:"แชท", profile:"โปรไฟล์"},
  employer:{home:"ประกาศ", applications:"ผู้สมัคร", chat:"แชท", work:"ชั่วโมง", reports:"ชี้แจง", profile:"ผู้จ้าง"},
  admin:{home:"ภาพรวม", jobs:"ประกาศ", profile:"ผู้จ้าง", reports:"ร้องเรียน"}
};
// Student phone tab bar = 5 destinations (หางาน · ตาราง · งานของฉัน · แชท · ฉัน).
// The desktop sidebar keeps the full list; tutors / work / reports live under a
// phone parent tab and are reached from in-page segments or the ฉัน page.
const studentDesktopOnly = new Set(["reports","chat","applications","tutors"]);
const studentPhoneParent = {reports:"profile", chat:"profile", applications:"work", tutors:"jobs"};
const studentPhoneGlyph = {home:"home", jobs:"briefcase", schedule:"calendar", work:"wallet", wellbeing:"heart", tutors:"heart", profile:"person"};
const employerDesktopOnly = new Set(["reports"]);
const employerPhoneParent = {reports:"profile"};
function studentNavItems() {
  const items = menus.student.slice();
  const at = items.findIndex(([to]) => to === "profile");
  items.splice(at < 0 ? items.length : at, 0, ["chat","ข้อความแชท","chat"]);
  return items;
}
// Rooms whose newest message came from the other side and hasn't been read yet
function chatAwaitingReply() {
  if (!state.signedIn) return 0;
  const latest = new Map();
  for (const app of state.applications.filter(canChat)) {
    const last = app.messages?.at(-1);
    if (!last) continue;
    const key = app.student + "::" + (app.employer || jobBy(app.job)?.employer || "");
    const prev = latest.get(key);
    if (!prev || (Date.parse(last.at) || 0) >= (Date.parse(prev.at) || 0)) latest.set(key, last);
  }
  return [...latest.entries()].filter(([key, last]) => {
    const readAt = Date.parse(state.chatReads?.[key] || "") || 0;
    const msgAt = Date.parse(last.at) || 0;
    return last.from !== role && msgAt > readAt;
  }).length;
}
const markingChatReads = new Set();
function markChatThreadRead(app) {
  if (!app || !state.signedIn) return;
  const last = app.messages?.at(-1);
  if (!last || last.from === role) return;
  const threadKey = app.student + "::" + (app.employer || jobBy(app.job)?.employer || "");
  const readAt = Date.parse(state.chatReads?.[threadKey] || "") || 0;
  const msgAt = Date.parse(last.at) || 0;
  if (msgAt <= readAt) return;
  const guardKey = app.id + ":" + last.at;
  if (markingChatReads.has(guardKey)) return;
  markingChatReads.add(guardKey);
  if (!state.chatReads || typeof state.chatReads !== "object") state.chatReads = {};
  state.chatReads[threadKey] = new Date().toISOString();
  HappiUApi.markChatRead?.(app.id)
    .then(res => {
      if (res?.state) applyServerState(res.state);
      mainNav();
    })
    .catch(() => {})
    .finally(() => {
      markingChatReads.delete(guardKey);
    });
}
// Phone tab bar: one orange tile slides from the old tab to the newly selected one
let navSlider = null;
function placeNavSlider(nav, instant = false) {
  if (!navSlider) { navSlider = document.createElement("span"); navSlider.className = "nav-slider"; navSlider.setAttribute("aria-hidden", "true"); }
  if (navSlider.parentNode !== nav) {
    // nav.innerHTML wipes the slider on every render; re-attach it still showing its previous spot, force a style pass,
    // and only then move it, so the browser animates from the old tab instead of snapping/flashing.
    nav.appendChild(navSlider);
    if (navSlider.style.transform) void navSlider.getBoundingClientRect();
  }
  const cur = nav.hidden ? null : [...nav.querySelectorAll('.nav-link[aria-current="page"], .nav-link.is-phone-current')].find(el => el.offsetWidth > 0);
  if (!cur || !cur.offsetWidth) { navSlider.style.opacity = "0"; return; }
  const first = navSlider.style.opacity !== "1";
  if (instant || first) navSlider.style.transition = "none";
  navSlider.style.opacity = "1";
  navSlider.style.width = cur.offsetWidth + "px";
  navSlider.style.height = cur.offsetHeight + "px";
  navSlider.style.transform = "translate(" + cur.offsetLeft + "px," + cur.offsetTop + "px)";
  if (instant || first) { void navSlider.offsetWidth; navSlider.style.transition = ""; }
}
if (typeof window !== "undefined") window.addEventListener("resize", () => { const nav = document.querySelector("#nav"); if (nav) placeNavSlider(nav, true); });
// ---- Floating chat button (bottom left) with animated notification badge ----
let chatFab = null, chatFabCount = 0;
function updateChatFab() {
  const allowed = state.signedIn && role === "student" && Boolean(pages[role]?.chat) && !["chat","login","landing"].includes(page);
  if (!allowed) { if (chatFab) chatFab.hidden = true; closeChatPop(true); return; }
  if (!chatFab) {
    chatFab = document.createElement("button");
    chatFab.type = "button"; chatFab.className = "chat-fab"; chatFab.setAttribute("aria-haspopup","dialog"); chatFab.setAttribute("aria-expanded","false");
    chatFab.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"/></svg><span class="chat-fab-badge t-notif-badge" aria-hidden="true"></span>';
    document.body.appendChild(chatFab);
  }
  chatFab.hidden = false;
  if (chatPop?.classList.contains("is-open")) fillChatPop();
  const count = chatAwaitingReply();
  const badge = chatFab.querySelector(".chat-fab-badge");
  chatFab.setAttribute("aria-label", count ? "ไปที่แชท มีข้อความใหม่ " + count + " ห้อง" : "ไปที่แชท");
  if (count !== chatFabCount) {
    if (count > 0) {
      badge.textContent = count > 9 ? "9+" : String(count);
      badge.classList.remove("is-out"); badge.classList.add("is-on");
      if (count > chatFabCount) {
        badge.classList.remove("is-pop"); void badge.offsetWidth; badge.classList.add("is-pop");
        chatFab.classList.remove("is-ring"); void chatFab.offsetWidth; chatFab.classList.add("is-ring");
      }
    } else {
      badge.classList.remove("is-on", "is-pop"); badge.classList.add("is-out");
    }
    chatFabCount = count;
  }
}
// Popup window that morphs out of the chat button (dropdown-menu-morph style)
let chatPop = null, chatPopTimer = null;
function fillChatPop() {
  if (!chatPop) return;
  const rooms = chatRooms(null);
  chatPop.querySelector(".chat-pop-body").innerHTML = rooms || '<p class="chat-pop-empty">ยังไม่มีห้องสนทนา<br><small>เมื่อมีการสมัครงาน ห้องแชทกับร้านจะขึ้นที่นี่</small></p>';
}
function openChatPop() {
  if (!chatFab) return;
  clearTimeout(chatPopTimer);
  if (!chatPop) {
    chatPop = document.createElement("div");
    chatPop.className = "chat-pop"; chatPop.setAttribute("role","dialog"); chatPop.setAttribute("aria-label","แชท");
    chatPop.innerHTML = '<div class="chat-pop-head"><strong>ห้องสนทนา</strong><button type="button" class="chat-pop-all" data-route="chat">เปิดแชททั้งหมด</button></div><div class="chat-pop-body"></div>';
    document.body.appendChild(chatPop);
  }
  fillChatPop();
  chatPop.classList.remove("is-closing");
  void chatPop.offsetWidth;
  chatPop.classList.add("is-open");
  chatFab.setAttribute("aria-expanded","true"); chatFab.classList.add("is-open");
}
function closeChatPop(instant) {
  if (!chatPop || !chatPop.classList.contains("is-open")) return;
  chatPop.classList.remove("is-open");
  chatFab?.setAttribute("aria-expanded","false"); chatFab?.classList.remove("is-open");
  if (instant) return;
  chatPop.classList.add("is-closing");
  chatPopTimer = setTimeout(() => chatPop?.classList.remove("is-closing"), 220);
}
document.addEventListener("click", event => {
  const fab = event.target.closest?.(".chat-fab");
  if (fab) { chatPop?.classList.contains("is-open") ? closeChatPop() : openChatPop(); return; }
  if (!chatPop?.classList.contains("is-open")) return;
  if (event.target.closest(".chat-pop-all, .chat-pop .chat-room")) { closeChatPop(); return; }
  if (!event.target.closest(".chat-pop")) closeChatPop();
});
document.addEventListener("keydown", event => { if (event.key === "Escape" && chatPop?.classList.contains("is-open")) { closeChatPop(); chatFab?.focus(); } });
function mainNav() {
  updateChatFab();
  const atLogin = page === "login";
  const atLanding = page === "landing";
  const atChat = page === "chat";
  const atSkillSetup = page === "recommendation-setup";
  const master = {detail:role === "student" ? "jobs" : "home", apply:role === "student" ? "jobs" : "home", "application-sent":"applications", "recommendation-setup":"home", offer:"applications", chat:"chat", report:"reports", editor:"home", "tutor-detail":"tutors", "tutor-editor":"tutors"};
  const activePage = master[page] || page;
  document.body.classList.toggle("at-login",atLogin);
  document.body.classList.toggle("at-chat",atChat);
  document.body.classList.toggle("nav-collapsed", !atChat && navCollapsed);
  document.body.classList.toggle("chat-nav-open", atChat && chatNavOpen);
  document.body.dataset.role = role;
  document.body.dataset.page = page;
  const nav = document.querySelector("#nav");
  const hideNav = atLogin || atLanding || atSkillSetup || (!state.signedIn && Object.hasOwn(tutorPages,page));
  nav.hidden = hideNav;
  const isStudent = role === "student";
  const isEmployer = role === "employer";
  const phoneActive = isStudent
    ? (studentPhoneParent[activePage] || activePage)
    : isEmployer
      ? (employerPhoneParent[activePage] || activePage)
      : activePage;
  const waiting = (isStudent || isEmployer) && !nav.hidden ? chatAwaitingReply() : 0;
  nav.innerHTML = nav.hidden ? "" : '<span class="nav-title">' + names[role] + '</span>' + (isStudent ? studentNavItems() : menus[role]).map(([to,label,glyph]) => {
    const cls = ((isStudent && studentDesktopOnly.has(to)) || (isEmployer && employerDesktopOnly.has(to)) ? " nav-desktop-only" : "") +
      (isStudent && to === "chat" ? " nav-phone-only" : "") +
      (phoneActive === to && activePage !== to ? " is-phone-current" : "");
    const badgeHtml = to === "chat" && waiting ? '<span class="nav-badge" aria-hidden="true">' + waiting + '</span>' : "";
    const a11yLabel = label + (to === "chat" && waiting ? " (รอคุณตอบ " + waiting + " ห้อง)" : "");
    return '<button type="button" class="nav-link' + cls +
    '" data-route="' + to + '" aria-label="' + html(a11yLabel) + '" title="' + html(label) + '"' +
    (activePage === to ? ' aria-current="page"' : '') + '>' + '<span class="nav-icon"><span class="nav-icon-desk">' + icon(glyph) + '</span>' + (isStudent && studentPhoneGlyph[to] ? '<span class="nav-icon-phone">' + icon(studentPhoneGlyph[to]) + '</span>' : '') + badgeHtml + '</span>' +
    '<span class="nav-desktop nav-label">' + html(label) +
    '</span><span class="nav-phone" aria-hidden="true">' +
    html(phoneLabels[role]?.[to] || label) + '</span></button>';
  }).join("");
  // chat-list-view must be set before measuring: it decides whether the slider is displayed at all.
  document.body.classList.toggle("chat-list-view", atChat && mobileChatView === "list");
  placeNavSlider(nav);
  const navToggle = document.querySelector("#nav-toggle");
  if (navToggle) {
    navToggle.hidden = hideNav && !atChat;
    navToggle.setAttribute("aria-expanded", String(atChat ? chatNavOpen : !navCollapsed));
  }
  document.querySelector(".mast .logo").dataset.route = state.signedIn ? "home" : "landing";
  const account = document.querySelector("#account");
  account.hidden = atLogin;
  account.innerHTML = state.signedIn && role === "student"
    ? studentAvatar(currentStudent()) + '<span>' + html(currentStudent().nick || currentStudent().name) + '</span>'
    : state.signedIn
      ? '<span>' + html(role === "employer" ? (state.employers[employerId]?.name || names[role]) : names[role]) + '</span>'
      : icon("person") + '<span>เข้าสู่ระบบ</span>';
  account.dataset.route = state.signedIn ? "profile" : "login";
  account.classList.toggle("is-login-cta", !state.signedIn);
  document.querySelector("#sign-out").hidden = !state.signedIn || atLogin;
}
function jobCard(job, match = null, recommended = false, period = "") {
  const shifts = job.shifts.filter(shift => matchesPeriod(shift,period));
  const suggested = match && match.eligible
    ? match.nonConflictingShifts.find(shift => matchesPeriod(shift,period))
    : shifts.find(shift => !busy(shift) && available(job,shift)>0);
  const shift = suggested || shifts[0];
  const employer = state.employers[job.employer];
  const photo = jobPhoto(job);
  const recommendation = recommended ? recommendationSummary(job, match, suggested) : "";
  const availability = !state.signedIn || recommended ? ""
    : match && !match.eligible ? tag(match.reasonIfIneligible || "ยังไม่มีเวลาทำงานที่ตรงกับตารางเรียน", match.conflictOnly ? "bad" : "wait")
    : suggested ? tag("ไม่ชนตารางเรียน","good") : tag("ยังไม่มีเวลาทำงานที่ตรงกับตารางเรียน","wait");
  const illustration = jobArtKind(job);
  const image = jobArt[illustration];
  const emblem = image ? '<img src="' + image + '" alt="">' : icon(illustration);
  return '<article class="job-card' + (recommended ? ' is-recommended' : '') + '" data-kind="' + job.kind + '" data-card-job="' + html(job.id) + '">' +
    (photo ? '<div class="job-card-photo" aria-hidden="true">' + photo + '</div>' : '') +
    '<div class="job-type-pills">' + jobTypeBadge(job) + tag(groups[job.kind]) + '</div>' +
    '<div class="job-card-top">' +
    '<span class="job-emblem" data-art="' + illustration + '">' + emblem + '</span><div><h3>' +
    button(job.title,"detail","job-title",job.id) + '</h3><p class="helper">' + html(employer.name) +
    (employer.status === "verified" ? ' <span class="verified-mark" aria-label="ผู้จ้างผ่านการรับรอง" title="ผู้จ้างผ่านการรับรอง">' + icon("check") + '</span>' : '') +
    '</p></div></div>' + recommendation + '<div class="job-card-facts">' +
    (shift ? '<p class="job-meta">' + icon("clock") + html(time(shift)) + ' (' + hours(shift).toLocaleString("th-TH",{maximumFractionDigits:1}) + ' ชม./วัน)</p>' : '') +
    '<p class="pay">' + html(HappiUM2.formatJobPay(job, { currency })) + '</p>' +
    '<p class="job-meta">' + jobLocation(job) + '</p></div>' +
    '<div class="job-card-footer">' + (existing(job) ? tag("สมัครแล้ว","good") : availability) +
    button("ดูรายละเอียด","detail","text-button",job.id) + '</div></article>';
}
function attachLandingDock() {
  const dock = main.querySelector(".landing-dock");
  const heroActions = main.querySelector(".landing-hero .landing-actions");
  const footer = document.querySelector("footer.footer");
  if (!dock || !heroActions || typeof IntersectionObserver !== "function") return () => {};
  let heroVisible = true;
  let footerVisible = false;
  function update() {
    const show = !heroVisible && !footerVisible;
    dock.classList.toggle("is-visible", show);
    dock.toggleAttribute("inert", !show);
    dock.setAttribute("aria-hidden", String(!show));
  }
  const observer = new IntersectionObserver(entries => {
    for (const entry of entries) {
      if (entry.target === heroActions) heroVisible = entry.isIntersecting;
      else footerVisible = entry.isIntersecting;
    }
    update();
  });
  observer.observe(heroActions);
  if (footer) observer.observe(footer);
  return () => observer.disconnect();
}
function attachLandingCarousel(track) {
  const controls = main.querySelector(".landing-carousel-controls");
  const stopLazyPhotos = attachLazyPhotos(track);
  if (!track || !controls) return stopLazyPhotos;
  const toggle = controls.querySelector("[data-carousel-toggle]");
  const motionPreference = window.matchMedia?.("(prefers-reduced-motion: reduce)");
  let playing = false;

  function update() {
    controls.hidden = track.scrollWidth - track.clientWidth <= 1;
    toggle.dataset.playing = playing;
    toggle.setAttribute("aria-label",playing ? "พักการเคลื่อนไหวของการ์ด" : "เริ่มการเคลื่อนไหวของการ์ด");
  }

  function move(direction) {
    const limit = track.scrollWidth - track.clientWidth;
    if (limit <= 1) return;
    const current = track.scrollLeft;
    const first = track.firstElementChild;
    const next = first?.nextElementSibling;
    const distance = next ? next.offsetLeft - first.offsetLeft : track.clientWidth;
    const wrap = direction > 0 ? current >= limit - 1 : current <= 1;
    const target = wrap ? (direction > 0 ? 0 : limit) : Math.max(0, Math.min(limit, current + direction * distance));
    track.scrollTo({left:target, behavior:wrap || motionPreference?.matches ? "auto" : "smooth"});
  }

  function pause() {
    playing = false;
    update();
  }

  controls.addEventListener("click", event => {
    const step = event.target.closest("[data-carousel-step]");
    if (step) {
      pause();
      move(Number(step.dataset.carouselStep));
    } else if (event.target.closest("[data-carousel-toggle]")) {
      playing = !playing;
      update();
    }
  });
  track.addEventListener("pointerdown", pause);
  track.addEventListener("focusin", pause);
  function syncMotion(event) {
    if (event.matches) pause();
  }
  let resizeRaf = 0;
  function onResize() {
    if (resizeRaf) return;
    resizeRaf = window.requestAnimationFrame(() => {
      resizeRaf = 0;
      update();
    });
  }
  motionPreference?.addEventListener("change", syncMotion);
  window.addEventListener("resize", onResize, { passive: true });
  update();
  const timer = window.setInterval(() => {
    if (playing && !document.hidden && !track.matches(":hover")) move(1);
  }, 4300);

  return () => {
    window.clearInterval(timer);
    stopLazyPhotos();
    if (resizeRaf) window.cancelAnimationFrame(resizeRaf);
    motionPreference?.removeEventListener("change", syncMotion);
    window.removeEventListener("resize", onResize);
  };
}


function emptyJobSearch(title,detail,next) {
  return '<div class="empty empty-search">' + mascot("search", 112) + '<h3>' + html(title) + '</h3><p>' + html(detail) + '</p>' + next + '</div>';
}

// Wide clay art ships a 768px variant for phones (see img/landing/*-768w.webp).
const artSrcset = src => src.replace(/\.webp$/, "-768w.webp") + " 768w, " + src + " 1376w";
function attachLazyPhotos(track) {
  const lazy = track ? track.querySelectorAll("[data-lazy-photo]") : [];
  if (!lazy.length) return () => {};
  const reveal = el => { el.dataset.photo = el.dataset.lazyPhoto; el.removeAttribute("data-lazy-photo"); };
  if (typeof IntersectionObserver !== "function") { lazy.forEach(reveal); return () => {}; }
  const io = new IntersectionObserver(entries => {
    for (const entry of entries) if (entry.isIntersecting) { reveal(entry.target); io.unobserve(entry.target); }
  }, { root: track, rootMargin: "0px 100% 0px 100%" });
  lazy.forEach(el => io.observe(el));
  return () => io.disconnect();
}
const landingKindInfo = {
  campus:{icon:"campus", line:"งานในคณะ ห้องสมุด สนามกีฬา และงานอีเวนต์ของมหาวิทยาลัย"},
  near:{icon:"pin", line:"ร้านถ่ายเอกสาร คาเฟ่ และร้านค้ารอบ มน. เดินทางสะดวก"},
  online:{icon:"screen", line:"ตัดต่อคลิป ทำซับ ออกแบบ ทำได้จากหอพัก"}
};
const landingSteps = [
  ["search","ใส่ตารางเรียน","HappiU แสดงเฉพาะงานที่ไม่ชนตารางเรียนของคุณ","orange","schedule"],
  ["think","เลือกงานที่ใช่","ดูค่าตอบแทน เวลา สถานที่ และความเข้ากันกับทักษะของคุณ","blue","home"],
  ["celebrate","สมัครแล้วเริ่มงาน","ถ่ายรูปเช็กอินตอนเข้างาน ระบบบันทึกเวลาทำงานให้","purple","work"]
];
const landingStepSvg = {
  headingCal: '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="3" y="4.5" width="18" height="16.5" rx="3.5"/><line x1="3" y1="9.5" x2="21" y2="9.5"/><line x1="8" y1="2.5" x2="8" y2="6.5"/><line x1="16" y1="2.5" x2="16" y2="6.5"/></svg>',
  orange: '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="3.5" y="4.5" width="17" height="16" rx="3"/><line x1="3.5" y1="9.5" x2="20.5" y2="9.5"/><line x1="8" y1="2.5" x2="8" y2="6"/><line x1="16" y1="2.5" x2="16" y2="6"/></svg>',
  blue: '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="8.5"/><circle cx="12" cy="12" r="4.5"/><circle cx="12" cy="12" r="1.4" fill="currentColor" stroke="none"/><path d="M16 8l4.5-4.5"/><path d="M17.5 3.5h3v3"/></svg>',
  purple: '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="5" y="4" width="14" height="17" rx="2.5"/><path d="M9 4V3a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v1"/><path d="M9 13l2 2 4-4"/></svg>',
  chev: '<svg viewBox="0 0 24 24" aria-hidden="true"><polyline points="9 6 15 12 9 18"/></svg>'
};

function landingHowSection() {
  const steps = landingSteps.map(([pose,title,detail,tone,target]) =>
    '<li class="landing-step landing-step-nav is-tone-' + tone + '">' +
      '<button type="button" class="landing-step-btn" data-action="landing-step-go" data-id="' + target + '">' +
        '<span class="landing-step-mascot" aria-hidden="true">' + mascot(pose, 92) + '</span>' +
        '<span class="landing-step-copy">' +
          '<strong>' + html(title) + '</strong>' +
          '<span>' + html(detail) + '</span>' +
        '</span>' +
        '<span class="landing-step-right" aria-hidden="true">' +
          '<span class="landing-step-badge is-tone-' + tone + '">' + landingStepSvg[tone] + '</span>' +
          '<span class="landing-step-chev">' + landingStepSvg.chev + '</span>' +
        '</span>' +
      '</button>' +
    '</li>').join("");
  return '<section class="landing-how" aria-labelledby="landing-how-title">' +
    '<div class="landing-how-head">' +
      '<span class="landing-how-cal" aria-hidden="true">' + landingStepSvg.headingCal + '</span>' +
      '<div class="landing-how-titlewrap">' +
        '<h2 id="landing-how-title">หางานโดยไม่ต้องโดดเรียน</h2>' +
        '<span class="landing-how-arc" aria-hidden="true"></span>' +
      '</div>' +
    '</div>' +
    '<ol class="landing-steps">' + steps + '</ol>' +
  '</section>';
}

function landingSections(availableJobs) {
  const counts = Object.fromEntries(Object.keys(groups).map(kind => [kind, availableJobs.filter(job => job.kind === kind).length]));
  const kinds = Object.keys(groups).filter(kind => counts[kind] > 0).map(kind =>
    '<button type="button" class="landing-kind-tile" data-kind="' + kind + '" data-action="landing-browse-kind" data-id="' + kind + '">' +
    '<span class="landing-kind-head">' +
      '<span class="landing-kind-icon" aria-hidden="true">' + icon(landingKindInfo[kind].icon) + '</span>' +
      '<span class="landing-kind-count">' + counts[kind].toLocaleString("th-TH") + ' งาน</span>' +
    '</span>' +
    '<span class="landing-kind-text">' +
      '<span class="landing-kind-name">' + html(groups[kind]) + '</span>' +
      '<span class="landing-kind-line">' + html(landingKindInfo[kind].line) + '</span>' +
    '</span>' +
    '<span class="landing-kind-cta">ดูงานที่เปิดรับ' + icon("arrow") + '</span>' +
    '</button>').join("");
  const tutorCount = Object.keys(state.tutors || {}).length;
  return (kinds ? '<section class="landing-kinds" aria-labelledby="landing-kinds-title">' +
      '<h2 id="landing-kinds-title">เลือกงานตามที่ที่สะดวก</h2><div class="landing-kind-grid">' + kinds + '</div></section>' : '') +
    '<section class="landing-tutor" aria-labelledby="landing-tutor-title"><div class="landing-tutor-copy">' +
      '<h2 id="landing-tutor-title">ติดวิชาไหน มีรุ่นพี่ช่วยติว</h2>' +
      '<p>' + (tutorCount ? 'ติวเตอร์ ' + tutorCount.toLocaleString("th-TH") + ' คนใน HappiU ' : '') + 'เลือกวิชา ดูราคา แล้วนัดเวลาที่ว่างตรงกัน</p>' +
      navButton("หาติวเตอร์","tutors","primary") + '</div>' +
      '<img class="landing-tutor-art" src="' + tutorClayArt + '" srcset="' + artSrcset(tutorClayArt) + '" sizes="(max-width: 640px) 100vw, (max-width: 1180px) 60vw, 700px" alt="" width="1376" height="512" loading="lazy" decoding="async"></section>';
}

const featuredJobPhotos = {
  "demo-event-photo":"photo",
  "demo-walk-dogs":"pets",
  "demo-video-captions":"video",
  cafe:"cafe",
  library:"library",
  "demo-shop-pack":"retail"
};

const allJobPhotos = {
  cafe:"cafe",
  "demo-cafe-prep":"cafe-prep",
  "demo-cafe-stock":"cafe-stock",
  "demo-coffee-orders":"coffee-orders",
  event:"drink-booth",
  "demo-cafe-menu":"cafe-menu",
  library:"library",
  "demo-library-returns":"library-returns",
  "demo-library-exhibit":"exhibition",
  "demo-library-welcome":"library-welcome",
  "demo-library-data":"library-data",
  "demo-library-media":"library-media",
  "demo-office-excel":"office",
  "demo-it-support":"it",
  "demo-walk-dogs":"pets",
  "demo-pet-sitter":"pet-sitter",
  "demo-pet-supplies":"pet-supplies",
  "demo-pet-media":"pet-media",
  "demo-shelf-stock":"shelf-stock",
  "demo-shop-pack":"retail",
  "demo-mart-cashier":"mart-cashier",
  "demo-copyshop-binding":"copyshop-binding",
  "demo-copyshop-packing":"copyshop-packing",
  "demo-copyshop-counter":"copyshop-counter",
  "demo-copyshop-check":"copyshop-check",
  "demo-video-captions":"video",
  "demo-event-photo":"photo",
  "clip-edit":"clip-edit",
  "demo-sports-frontdesk":"sports-desk",
  "demo-sports-equipment":"sports-equipment",
  "demo-sports-race":"sports-race",
  "demo-sports-design":"sports-design",
  "demo-worksheet":"worksheet",
  "demo-homework":"homework",
  "demo-learning-materials":"learning-materials",
  "demo-activities-checkin":"check-in"
};

function jobPhoto(job) {
  const photo = Object.hasOwn(allJobPhotos,job.id) && allJobPhotos[job.id];
  if (!photo) return "";
  return '<span class="job-photo" data-photo="' + photo + '" aria-hidden="true"></span>';
}

function landing() {
  const categoryLabels = groups;
  const availableJobs = state.jobs.filter(job => active(job) && state.employers[job.employer]?.status === "verified");
  const queues = Object.keys(groups).map(kind => availableJobs.filter(job => job.kind === kind)
    .sort((a,b) => Number(Object.hasOwn(featuredJobPhotos,b.id)) - Number(Object.hasOwn(featuredJobPhotos,a.id))));
  const featured = Array.from({length:Math.max(...queues.map(queue => queue.length))}, (_, i) =>
    queues.map(queue => queue[i]).filter(Boolean)).flat();
  const currentKind = selected.landingKind || "all";
  const cards = featured.filter(job => currentKind === "all" || job.kind === currentKind).map((job, index) => {
    const employer = state.employers[job.employer];
    // Only the first two cards fetch their photo up front; the rest load as the row is swiped.
    const cover = index < 2 ? jobPhoto(job) : jobPhoto(job).replace(' data-photo=', ' data-lazy-photo=');
    const shift = job.shifts[0];
    const pay = HappiUM2.formatJobPay(job, { currency });
    return '<article class="landing-job" data-kind="' + job.kind + '" data-card-job="' + html(job.id) + '"><div class="landing-job-cover">' +
      '<span class="landing-kind">' + categoryLabels[job.kind] + '</span>' + cover + '</div>' +
      '<div class="landing-job-body"><div class="job-type-pills">' + jobTypeBadge(job) + '</div><h3>' + button(job.title,"detail","job-title",job.id) + '</h3>' +
      '<p class="helper">' + html(employer.name) + '</p>' +
      '<p class="helper landing-job-place">' + jobLocation(job) + '</p>' +
      '<div class="landing-job-meta"><div><p class="landing-job-pay">' + html(pay) + '</p>' +
      (shift ? '<p class="helper landing-job-shift">' + icon("clock") + html(time(shift)) + '</p>' : "") +
      '</div>' + button("ดูงาน","detail","text-button landing-job-next",job.id) + '</div></div></article>';
  }).join("");
  const categoryChoices = [["all","ทั้งหมด"],...Object.entries(groups)].filter(([id]) =>
    id === "all" || availableJobs.some(job => job.kind === id));
  const categoryFilters = categoryChoices.map(([id,label]) =>
    '<button class="chip" type="button" data-action="landing-kind" data-id="' + id +
    '" aria-pressed="' + (id === currentKind) + '">' + html(label) + '</button>'
  ).join("");
  return '<section class="landing-hero"><div class="landing-copy">' +
    '<h1>งานพาร์ตไทม์<span>ที่เข้ากับเวลาเรียน</span></h1>' +
    '<p class="landing-description">ค้นหางานใน มน. รอบมหาวิทยาลัย และงานออนไลน์</p>' +
    '<div class="actions landing-actions">' + navButton("ดูงานที่เปิดรับ","jobs","primary") + navButton("หาติวเตอร์","tutors","text-button") +
    '</div></div><div class="landing-art" aria-hidden="true"><img class="landing-elephant" src="' + campusClayArt + '" srcset="' + artSrcset(campusClayArt) + '" sizes="(max-width: 899px) 100vw, 640px" alt="" width="1376" height="512" fetchpriority="high"></div></section>' +
    landingHowSection() +
    (featured.length ? '<section class="landing-jobs" aria-labelledby="landing-jobs-title"><div class="section-head">' +
      '<div><h2 id="landing-jobs-title">งานน่าสนใจ</h2><p class="helper">ตัวอย่างประกาศงานใน HappiU</p></div><div class="landing-job-tools">' +
      '<div class="landing-carousel-controls" role="group" aria-label="ควบคุมการเลื่อนงาน" hidden>' +
      '<button class="secondary" type="button" data-carousel-step="-1" aria-label="งานก่อนหน้า" aria-controls="landing-jobs-track">' + icon("arrow") + '</button>' +
      '<button class="secondary landing-carousel-toggle" type="button" data-carousel-toggle data-playing="true" aria-label="พักการเคลื่อนไหวของการ์ด" aria-controls="landing-jobs-track"><span class="landing-play-icon" aria-hidden="true"></span></button>' +
      '<button class="secondary" type="button" data-carousel-step="1" aria-label="งานถัดไป" aria-controls="landing-jobs-track">' + icon("arrow") + '</button></div>' +
      '</div></div><div class="landing-pin-filters" role="group" aria-label="ประเภทงาน">' + categoryFilters + '</div>' +
      '<div id="landing-jobs-track" class="landing-jobs-grid" tabindex="0" role="group" aria-labelledby="landing-jobs-title">' +
      (cards || '<p class="helper">ยังไม่มีงานในประเภทนี้</p>') + '</div></section>' : '') +
    landingSections(availableJobs) +
    '<div class="landing-dock" aria-hidden="true" inert>' + navButton("ดูงานที่เปิดรับ","jobs","primary") + '</div>';
}

function recommendationSummary(job, match, shift) {
  const skills = match.skillMatches.filter(item => item.status === "exact").slice(0,2);
  const related = match.skillMatches.find(item => item.status === "related" && !item.necessary);
  const reasons = [];
  if (shift && !busy(shift)) reasons.push("ไม่ชนตารางเรียน");
  if (skills.length) reasons.push("ตรงทักษะ " + skills.map(item => item.skill).join(", "));
  else if (related) reasons.push(related.source + " ใกล้เคียง " + related.skill);

  if (match.breakdown.interests === 20) reasons.push("ตรงหมวด" + job.category);
  else if (match.breakdown.interests === 10) reasons.push("ใกล้เคียงหมวดที่สนใจ");

  const topReasons = reasons.slice(0, 3);

  if (!match.profileComplete) {
    return '<div class="recommendation-summary"><strong>แนะนำจากทักษะของคุณ</strong>' +
      (topReasons[0] ? '<p>' + html(topReasons[0]) + '</p>' : '') +
      '<p class="helper">เพิ่มความสนใจในโปรไฟล์เพื่อดู % ความเข้ากัน</p></div>';
  }
  const score = Math.min(100, Math.max(0, Math.round(Number(match.totalScore) || 0)));
  const tier = match.aiScore ? HappiUM1.matchTier(score, true) : score >= 85 ? "high" : score >= 65 ? "mid" : "low";
  const verdict = HappiUM1.matchVerdict(score, Boolean(match.aiScore));
  const r = 24;
  const circ = +(2 * Math.PI * r).toFixed(2);
  const offset = +(circ * (1 - score / 100)).toFixed(2);
  const fallbackRing =
    '<svg class="match-ring" width="58" height="58" viewBox="0 0 58 58" aria-label="ความเข้ากัน ' + score + '%" role="img">' +
      '<circle class="match-ring-track" cx="29" cy="29" r="' + r + '" fill="none" stroke-width="5"></circle>' +
      '<circle class="match-ring-fill" cx="29" cy="29" r="' + r + '" fill="none" stroke-width="5" stroke-dasharray="' + circ + '" stroke-dashoffset="' + offset + '" transform="rotate(-90 29 29)"></circle>' +
      '<text class="match-ring-label" x="29" y="29" text-anchor="middle" dominant-baseline="central">' + score + '%</text>' +
    '</svg>';
  const ringHtml = typeof HappiUM1?.renderMatchRing === "function"
    ? HappiUM1.renderMatchRing(score, { size: 58, tier })
    : fallbackRing;
  return '<div class="recommendation-summary" data-tier="' + tier + '">' +
    '<div class="match-spotlight">' +
      ringHtml +
      '<div class="match-spotlight-body">' +
        '<div class="match-spotlight-head"><span class="match-verdict">' + verdict + '</span><span class="match-caption">' + (match.aiScore ? 'โอกาสเหมาะกับคุณ · AI' : 'ความเข้ากันกับคุณ') + '</span></div>' +
        (topReasons.length ? '<ul class="match-reasons">' + topReasons.map(reason => '<li>' + html(reason) + '</li>').join("") + '</ul>' : '') +
      '</div>' +
    '</div>' +
  '</div>';
}

function recommendations(ranked) {
  const student = currentStudent();
  if (student?.hideSkillsBanner && !HappiUM1.skillList(student.skills).length) {
    return "";
  }
  const topJobs = ranked.filter(({match}) => match.eligible &&
    ((match.profileComplete && match.breakdown.interests > 0) || match.skillMatches.some(skill =>
      skill.status === "exact" || (!skill.necessary && skill.status === "related")))).slice(0, 3);
  let content;
  if (!HappiUM1.skillList(student.skills).length) {
    content = '<div class="panel skills-banner-dismissible"><div><h3>เพิ่มทักษะเพื่อดูงานที่เหมาะกับคุณ</h3>' +
      '<p class="helper">ใส่ทักษะที่ถนัด เพื่อคัดงานที่ตรงกับคุณมากขึ้น</p></div>' +
      '<div class="actions">' + button("เลือกทักษะ","edit-recommendation-profile","primary") +
      button("× ลบส่วนนี้ออก","dismiss-skills-banner","text-button skills-banner-dismiss-btn") + '</div></div>';
  } else if (topJobs.length) {
    content = '<div class="job-grid recommendation-grid">' + topJobs.map(({job,match}) => jobCard(job,match,true)).join("") + '</div>';
  } else {
    content = empty("ตอนนี้ยังไม่มีงานที่ตรงกับโปรไฟล์ของคุณ",
      "ลองดูงานที่เปิดรับ หรือกลับมาตรวจงานแนะนำเมื่อมีประกาศใหม่",
      navButton("ดูงานทั้งหมด","jobs","secondary recommendation-link"));
  }

  return '<section class="recommendations" aria-labelledby="recommendations-heading"><div class="section-head">' +
    '<h2 id="recommendations-heading" tabindex="-1">' + icon("briefcase") + 'งานแนะนำสำหรับคุณ</h2>' +
    (mlRanking.model ? '<span class="ai-rank-note" title="เรียงลำดับโดยโมเดล AI ที่ดูทั้งทักษะ เวลาว่าง ค่าจ้าง และระยะทาง">จัดอันดับด้วย AI</span>' : '') +
    '</div>' + content +
    (HappiUM1.skillList(student.skills).length ? actions(button("ปรับทักษะ ความสนใจ และเวลาว่าง","edit-recommendation-profile","text-button")) : "") + '</section>';
}

function matchesPeriod(shift, period) {
  if (period === "weekend") return ["เสาร์","อาทิตย์"].includes(shift.day);
  if (period === "evening") return minutes(shift.start) >= 16 * 60;
  return true;
}
// ---- Job list (หน้าหางาน): type labels, pay bands, sort, favourites ----
const jobTypeFilterLabels = {part:"พาร์ทไทม์", full:"งานประจำ", daily:"รายวัน", fixed:"งานเหมา", online:"ออนไลน์"};
const payBands = [["lt100","ต่ำกว่า 100 บาท"],["100-200","100 – 200 บาท"],["200-500","200 – 500 บาท"],["gt500","500 บาทขึ้นไป"]];
let jobSort = "ai";
function jobTypeKey(job) {
  if (job.payType === "fixed") return "fixed";
  if (job.jobType === "full-time") return "full";
  if (job.jobType === "online" || job.kind === "online") return "online";
  if (Array.isArray(job.shifts) && job.shifts.length && job.shifts.every(shift => hours(shift) >= 6)) return "daily";
  return "part";
}
function payBandMatch(job, band) {
  const rate = Number(job.rate) || 0;
  return band === "lt100" ? rate < 100 : band === "100-200" ? rate >= 100 && rate < 200 : band === "200-500" ? rate >= 200 && rate < 500 : band === "gt500" ? rate >= 500 : true;
}
// Newest posting first; postings that share a timestamp keep "later in the list = newer"
function newestFirst(list, jobOf = item => item) {
  const stamp = item => Date.parse(jobOf(item).createdAt || "") || 0;
  const order = new Map(state.jobs.map((job, index) => [job.id, index]));
  return [...list].sort((a, b) => (stamp(b) - stamp(a)) || ((order.get(jobOf(b).id) ?? 0) - (order.get(jobOf(a).id) ?? 0)));
}
function sortJobEntries(list) {
  if (jobSort === "new") return newestFirst(list, entry => entry.job);
  const rate = entry => Number(entry.job.rate) || 0;
  if (jobSort === "pay-desc") return [...list].sort((a,b) => rate(b) - rate(a));
  if (jobSort === "pay-asc") return [...list].sort((a,b) => rate(a) - rate(b));
  if (jobSort === "near") return [...list].sort((a,b) => (Number(a.job.distance) || 0) - (Number(b.job.distance) || 0));
  return list;
}
function favoriteJobs() {
  try { return new Set(JSON.parse(localStorage.getItem("happiu.favJobs") || "[]")); } catch { return new Set(); }
}
function saveFavoriteJobs(set) {
  try { localStorage.setItem("happiu.favJobs", JSON.stringify([...set])); } catch {}
}
function jobListCard(job, match, aiPick, isFav) {
  const employer = state.employers[job.employer];
  const shift = (match?.nonConflictingShifts?.[0]) || job.shifts[0];
  const photo = jobPhoto(job);
  const art = jobArt[jobArtKind(job)];
  const typeKey = jobTypeKey(job);
  const payText = HappiUM2.formatJobPay(job, { currency }).replace(" / ชม.","/ชั่วโมง");
  return '<article class="jl-card" data-card-job="' + html(job.id) + '">' +
    '<div class="jl-thumb" aria-hidden="true">' + (photo || (art ? '<img src="' + art + '" alt="">' : icon("briefcase"))) +
    (aiPick ? '<span class="jl-ai">' + icon("check") + 'แนะนำโดย AI</span>' : '') + '</div>' +
    '<div class="jl-body"><h3>' + button(job.title,"detail","job-title",job.id) + '</h3>' +
    '<p class="jl-meta">' + icon(employer.type === "campus" ? "campus" : "briefcase") + '<span class="jl-txt">' + html(employer.name) + '</span>' + (job.kind === "online" ? "" : '') + '</p>' +
    '<p class="jl-meta jl-loc' + (job.kind === "online" ? " is-online" : "") + '">' + icon("pin") + '<span class="jl-txt">' + html(job.kind === "online" ? "ทำงานออนไลน์" : (job.location || "")) + '</span></p>' +
    (shift ? '<p class="jl-meta">' + icon("calendar") + '<span class="jl-txt">' + timeResponsive(shift) + '</span></p>' : '') +
    '<p class="jl-pay">' + icon("wallet") + html(payText) + '</p></div>' +
    '<span class="jl-type is-' + typeKey + '">' + html(jobTypeFilterLabels[typeKey]) + '</span>' +
    '<button type="button" class="jl-heart" data-action="toggle-fav-job" data-id="' + html(job.id) + '" aria-pressed="' + Boolean(isFav) +
    '" aria-label="' + (isFav ? "เอาออกจากรายการโปรด" : "เพิ่มในรายการโปรด") + ' ' + html(job.title) + '">' + icon("fav") + '</button>' +
    '</article>';
}
// ---- Student home dashboard: welcome banner, quick menu, AI matching (mock), availability-based picks ----
let aiPickSeed = 0;
let aiMatching = false;
function seededShuffle(list, seed) {
  const out = [...list];
  let t = seed >>> 0;
  const rand = () => { t += 0x6D2B79F5; let r = Math.imul(t ^ (t >>> 15), 1 | t); r ^= r + Math.imul(r ^ (r >>> 7), 61 | r); return ((r ^ (r >>> 14)) >>> 0) / 4294967296; };
  for (let i = out.length - 1; i > 0; i--) { const j = Math.floor(rand() * (i + 1)); [out[i], out[j]] = [out[j], out[i]]; }
  return out;
}
function homePickList(ranked, student, limit = 6) {
  const sched = Array.isArray(student?.schedule) ? student.schedule : [];
  const busyDays = new Set(sched.map(item => item.day));
  const weekendFree = !busyDays.has("เสาร์") && !busyDays.has("อาทิตย์");
  const scored = [];
  for (const { job, match } of ranked) {
    const free = match?.nonConflictingShifts?.length ? match.nonConflictingShifts : (match ? [] : job.shifts);
    const shifts = free.filter(shift => available(job, shift) > 0);
    if (!shifts.length) continue;
    const weigh = shift => (busyDays.has(shift.day) ? 0 : 2) + (weekendFree && ["เสาร์","อาทิตย์"].includes(shift.day) ? 1 : 0);
    const best = shifts.reduce((a, b) => weigh(b) > weigh(a) ? b : a);
    scored.push({ job, shift: best, score: weigh(best) + (Number(match?.totalScore) || 0) / 100 });
  }
  scored.sort((a, b) => b.score - a.score);
  const exact = (aiPickSeed ? seededShuffle(scored.slice(0, 8), aiPickSeed) : scored).slice(0, limit);
  if (exact.length >= limit) return newestFirst(exact, pick => pick.job);
  // Not enough jobs that fit the free time: fill with the closest alternatives (marked near)
  const taken = new Set(exact.map(pick => pick.job.id));
  const near = [];
  for (const { job, match } of ranked) {
    if (taken.has(job.id) || !job.shifts?.length) continue;
    const open = job.shifts.filter(shift => available(job, shift) > 0);
    const pool = open.length ? open : job.shifts;
    const weigh = shift => (busyDays.has(shift.day) ? 0 : 2) + (weekendFree && ["เสาร์","อาทิตย์"].includes(shift.day) ? 1 : 0);
    const best = pool.reduce((a, b) => weigh(b) > weigh(a) ? b : a);
    near.push({ job, shift: best, near: true, score: weigh(best) * 10 + (Number(match?.totalScore) || 0) / 10 - (Number(job.distance) || 0) + (open.length ? 0 : -50) });
  }
  near.sort((a, b) => b.score - a.score);
  return newestFirst([...exact, ...near.slice(0, limit - exact.length)], pick => pick.job);
}
function homePayButton(job) {
  const rate = Number(job.rate) || 0;
  return '<span class="hp-pay"><b>฿ ' + rate.toLocaleString("th-TH") + '</b> ' + (job.payType === "fixed" ? "/ งาน" : "/ ชม.") + '</span>';
}
function homePickCard({ job, shift, near }, isFav) {
  const photo = jobPhoto(job);
  const art = jobArt[jobArtKind(job)];
  return '<article class="hp-card" data-card-job="' + html(job.id) + '">' +
    '<div class="jl-thumb" aria-hidden="true">' + (photo || (art ? '<img src="' + art + '" alt="">' : icon("briefcase"))) + '</div>' +
    '<div class="hp-body"><h3>' + button(job.title,"detail","job-title",job.id) + '</h3>' + (near ? '<span class="hp-near">งานใกล้เคียง</span>' : '') +
    '<p class="jl-meta">' + icon("pin") + html(job.kind === "online" ? "ทำงานออนไลน์" : (job.location || "")) + '</p>' +
    (shift ? '<p class="jl-meta">' + icon("calendar") + html(time(shift)) + '</p>' : '') + '</div>' +
    '<div class="hp-side"><button type="button" class="hp-heart" data-action="toggle-fav-job" data-id="' + html(job.id) + '" aria-pressed="' + Boolean(isFav) +
    '" aria-label="' + (isFav ? "เอาออกจากรายการโปรด" : "เพิ่มในรายการโปรด") + ' ' + html(job.title) + '">' + icon("fav") + '</button>' + homePayButton(job) + '</div></article>';
}
function homeDashboard(student, ranked, openJobs) {
  const name = html(student?.nick || student?.name || "");
  const favSet = favoriteJobs();
  const picks = homePickList(ranked, student);
  const welcome =
    '<header class="hv-hero" data-page="home"><div class="hv-copy"><h1>Happi<span>U</span></h1>' +
    '<p class="hv-tag">Study Smart • Work Smart • Live Happy</p>' +
    '<p class="hv-sub">แพลตฟอร์มหางานและ<br>จัดการชีวิตนิสิตมหาวิทยาลัย</p></div>' +
    '<img class="hv-mascot" src="img/mascot/elephant-wave.webp" alt="" width="220" height="220" fetchpriority="high" decoding="async"></header>';
  const tilesHtml = '<nav class="hm-grid" aria-label="เมนูหลัก">' +
    '<button type="button" class="hm-tile" data-route="jobs">' + '<svg class="hm-ico" viewBox="0 0 48 48" fill="none" stroke="#E8962E" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="21" cy="21" r="11"/><path d="m30 30 10 10"/><path d="M16 21a5 5 0 0 1 5-5"/></svg>' + '<strong>ค้นหางาน</strong><small>(Job Finder)</small></button>' +
    '<button type="button" class="hm-tile" data-action="ai-match">' + '<svg class="hm-ico" viewBox="0 0 48 48" fill="none" stroke="#6F6BC8" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="10" y="10" width="28" height="28" rx="5"/><path d="M6 19h4M6 29h4M38 19h4M38 29h4M19 6v4M29 6v4M19 38v4M29 38v4"/><path d="M17 31l3.5-11 3.5 11M18.2 27.5h4.6M29 20v11"/></svg>' + '<strong>AI แนะนำงาน</strong><small>(Matching)</small></button>' +
    '<button type="button" class="hm-tile" data-route="schedule">' + '<svg class="hm-ico" viewBox="0 0 48 48" fill="none" stroke="#E8A92E" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="7" y="10" width="34" height="30" rx="5"/><path d="M7 19h34M16 6v7M32 6v7"/><path d="m24 24 2 4 4.4.6-3.2 3 .8 4.4-4-2.2-4 2.2.8-4.4-3.2-3 4.4-.6Z"/></svg>' + '<strong>ตารางเรียน/งาน</strong><small>(Schedule)</small></button>' +
    '<button type="button" class="hm-tile" data-route="work">' + '<svg class="hm-ico" viewBox="0 0 48 48" fill="none" stroke="#E8A92E" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><ellipse cx="22" cy="16" rx="12" ry="5"/><path d="M10 16v8c0 2.8 5.4 5 12 5s12-2.2 12-5v-8"/><path d="M10 24v8c0 2.8 5.4 5 12 5 3 0 5.800-.5 8-1.300"/><path d="M34 33v4M30 35h8"/></svg>' + '<strong>ติดตามรายได้</strong><small>(Income)</small></button>' +
    '<button type="button" class="hm-tile" data-route="wellbeing">' + '<svg class="hm-ico" viewBox="0 0 48 48" fill="none" stroke="#EE6FA0" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M24 41S7 31 7 19.500A8.500 8.500 0 0 1 24 15a8.500 8.500 0 0 1 17 4.500C41 31 24 41 24 41Z"/></svg>' + '<strong>สุขภาวะนิสิต</strong><small>(Happy Life)</small></button>' +
    '<button type="button" class="hm-tile" data-route="profile">' + '<svg class="hm-ico" viewBox="0 0 48 48" fill="none" stroke="#9B7BD8" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="24" cy="16" r="8"/><path d="M8 41c1.500-8 8-12 16-12s14.500 4 16 12"/></svg>' + '<strong>โปรไฟล์</strong><small>(Profile)</small></button>' +
    '</nav>';
  const ai = '<button type="button" class="hm-ai" data-action="ai-match"' + (aiMatching ? ' disabled' : '') + '><img src="img/mascot/elephant-think.webp" alt="" width="64" height="64" loading="lazy">' +
    '<span class="hm-ai-copy"><strong>งานแนะนำสำหรับคุณ</strong><small>โดย AI Matching</small></span>' +
    '<span class="hm-ai-go" aria-hidden="true">›</span></button>';
  const list = aiMatching
    ? '<div class="hp-loading" role="status"><span class="hp-spin" aria-hidden="true"></span>AI กำลังจับคู่งานให้คุณ…</div>'
    : picks.length ? '<div class="hp-list">' + picks.map(pick => homePickCard(pick, favSet.has(pick.job.id))).join("") + '</div>'
      : empty("ตอนนี้ยังไม่มีงานที่ตรงกับเวลาว่างของคุณ","ลองเพิ่มตารางเรียน หรือดูงานทั้งหมด",navButton("ดูงานทั้งหมด","jobs","secondary"));
  const picksHtml = '<section class="hp-section" id="home-picks" aria-labelledby="recommendations-heading"><div class="hp-head">' +
    '<h2 id="recommendations-heading" tabindex="-1">' + icon("briefcase") + 'งานแนะนำสำหรับคุณ</h2>' +
    '<button type="button" class="hp-all" data-route="jobs">ดูทั้งหมด <span aria-hidden="true">›</span></button></div>' +
    '<p class="hp-hint">' + 'เรียงจากงานล่าสุด · ' + (picks.some(pick => pick.near) ? (picks.every(pick => pick.near) ? 'ยังไม่มีงานที่ตรงกับเวลาว่างพอดี ขอแนะนำงานใกล้เคียงไว้ให้เลือกก่อน' : 'มีงานที่ตรงเวลาว่างไม่ครบ เลยเพิ่มงานใกล้เคียงไว้ให้เลือก') : 'คัดจากวันและเวลาที่คุณว่าง (ไม่ชนตารางเรียน)') + '</p>' + list + '</section>';
  return welcome + tilesHtml + ai + picksHtml;
}
function studentHome() {
  const openJobs = state.jobs.filter(job => active(job) && state.employers[job.employer]?.status === "verified");
  const student = state.signedIn ? currentStudent() : null;
  const ranked = student ? applyMlOrder(HappiUM1.rankJobsForStudent(student, openJobs, state, {
    available, classConflict:classConflictFor
  })) : openJobs.map(job => ({job, match:null}));
  const query = filters.q.toLowerCase();
  const hasSlotFilter = Boolean(filters.day && filters.slotFrom != null && filters.slotTo != null);
  const filtered = ranked.filter(({job,match}) =>
    (filters.kind === "all" || filters.kind === job.kind) &&
    (!filters.category || job.category === filters.category) &&
    (!filters.jobType || jobTypeKey(job) === filters.jobType) &&
    (!filters.pay || payBandMatch(job, filters.pay)) &&
    (!query || [job.title,job.requiredSkills,job.skills,job.category,state.employers[job.employer].name]
      .join(" ").toLowerCase().includes(query)) &&
    (!filters.period && !filters.duration && !hasSlotFilter || job.shifts.some(shift =>
      matchesPeriod(shift, filters.period) &&
      (!hasSlotFilter || (shift.day === filters.day && minutes(shift.start) >= filters.slotFrom && minutes(shift.end) <= filters.slotTo)) &&
      (!filters.duration && !hasSlotFilter ||
        (student ? match.nonConflictingShifts.some(free => free.id === shift.id) : available(job,shift) > 0)))));
  const extraFilterCount = (filters.period ? 1 : 0) + (filters.category ? 1 : 0) + (filters.duration ? 1 : 0) + (hasSlotFilter ? 1 : 0);
  const categoryList = [...new Set([...HappiUM1.JOB_CATEGORIES,...openJobs.map(job => job.category).filter(Boolean)])];
  const tabs = [["all","ทั้งหมด"],...Object.entries(groups)].map(([id,label]) =>
    '<button class="chip" type="button" data-action="filter-kind" data-id="' + id + '" aria-pressed="' +
    (filters.kind === id) + '">' + html(label) + '</button>').join("");

  const freeJobCount = student
    ? ranked.filter(({match}) => match && match.nonConflictingShifts.length > 0).length
    : 0;
  const hasSchedule = Boolean(student && Array.isArray(student.schedule) && student.schedule.length > 0);
  const scheduleCount = Array.isArray(student?.schedule) ? student.schedule.length : 0;
  const studentName = html(student?.nick || student?.name || "");
  const heroLine = hasSchedule
    ? 'สวัสดี' + studentName + ' ตอนนี้มี <strong>' + freeJobCount + '</strong> งานที่ลงกะได้โดยไม่ชนตารางเรียน จากทั้งหมด <strong>' + openJobs.length + '</strong> งาน'
    : 'สวัสดี' + studentName + ' ตอนนี้เปิดรับ <strong>' + openJobs.length + '</strong> งาน เพิ่มตารางเรียนไว้เพื่อกรองเฉพาะกะที่ลงได้';

  const isFreeFiltered = filters.duration === "free" && !hasSlotFilter;
  const heroActions = hasSchedule
    ? '<button type="button" class="home-hero-link is-primary' + (isFreeFiltered ? ' is-active' : '') +
        '" data-action="hero-free-jobs" aria-pressed="' + isFreeFiltered + '">' +
        (isFreeFiltered ? 'แสดงงานทั้งหมด (' + openJobs.length + ')' : 'ดู ' + freeJobCount + ' งานที่ไม่ชนเรียน') + '</button>' +
      '<button type="button" class="home-hero-link" data-route="schedule">' + icon("calendar") + 'ตารางเรียนของฉัน</button>'
    : '<button type="button" class="home-hero-link is-primary" data-route="schedule">' + icon("calendar") + 'เพิ่มตารางเรียน</button>' +
      '<button type="button" class="home-hero-link" data-route="jobs">ดูงานทั้งหมด (' + openJobs.length + ')</button>';

  const heroMetrics =
    '<dl class="home-hero-metrics" aria-label="สรุปงานของคุณ">' +
      '<div class="is-lead"><dt>ลงกะได้ไม่ชนเรียน</dt><dd>' + (hasSchedule ? freeJobCount : '—') + ' <span>งาน</span></dd></div>' +
      '<div><dt>เปิดรับทั้งหมด</dt><dd>' + openJobs.length + ' <span>งาน</span></dd></div>' +
      '<div><dt>วิชาในตารางเรียน</dt><dd>' + scheduleCount + ' <span>วิชา</span></dd></div>' +
    '</dl>';

  const homeHero = student ? (
    '<header class="pagehead pagehead-illustrated home-hero-rich" data-page="home">' +
      bannerWaveSvg() +
      '<div class="home-hero-copy">' +
        '<div class="home-hero-heading-row">' +
          '<span class="pagehead-badge" aria-hidden="true">' + icon("briefcase") + '</span>' +
          '<div>' +
            '<span class="banner-tag"><span class="banner-tag-dot" aria-hidden="true"></span>นิสิต ม.นเรศวร</span>' +
            '<h1>หางานพาร์ตไทม์</h1>' +
          '</div>' +
        '</div>' +
        '<p>' + heroLine + '</p>' +
        '<div class="home-hero-actions">' + heroActions + '</div>' +
        heroMetrics +
      '</div>' +
      '<div class="home-hero-visual" aria-hidden="true">' +
        '<img class="home-hero-art" src="' + campusClayArt + '" srcset="' + artSrcset(campusClayArt) + '" sizes="(max-width: 719px) 100vw, 440px" alt="" width="1376" height="512" fetchpriority="high" decoding="async">' +
      '</div>' +
    '</header>'
  ) : "";
  const sortedList = sortJobEntries(filtered);
  const favSet = favoriteJobs();
  const shownList = filters.fav ? sortedList.filter(({job}) => favSet.has(job.id)) : sortedList;
  const activeCount = (filters.kind !== "all" ? 1 : 0) + (filters.jobType ? 1 : 0) + (filters.pay ? 1 : 0) + extraFilterCount + (filters.fav ? 1 : 0);
  const pillSelect = (name, label, glyph, options, value) =>
    '<label class="jl-pill' + (value ? ' is-set' : '') + '">' + icon(glyph) +
    '<select name="' + name + '" aria-label="' + html(label) + '">' +
    options.map(([v,l]) => '<option value="' + html(v) + '"' + (String(v) === String(value) ? ' selected' : '') + '>' + html(l) + '</option>').join("") +
    '</select><span class="jl-pill-text">' + html((options.find(([v]) => String(v) === String(value)) || [])[1] && value ? options.find(([v]) => String(v) === String(value))[1] : label) + '</span>' +
    '<svg class="jl-caret" viewBox="0 0 24 24" aria-hidden="true"><path d="m7 10 5 5 5-5"/></svg></label>';
  const timeValue = filters.duration === "free" ? "free" : (filters.period || "");
  const pills =
    pillSelect("kind","สถานที่","pin",[["all","ทุกสถานที่"],...Object.entries(groups)],filters.kind === "all" ? "" : filters.kind) +
    pillSelect("jobType","ประเภทงาน","briefcase",[["","ทุกประเภท"],...Object.entries(jobTypeFilterLabels)],filters.jobType) +
    pillSelect("pay","ค่าตอบแทน","wallet",[["","ทุกช่วงค่าตอบแทน"],...payBands.map(([id,label]) => [id,label])],filters.pay) +
    pillSelect("time","ตารางเวลา","calendar",[["","ทุกช่วงเวลา"],["evening","เริ่ม 16:00 น. ขึ้นไป"],["weekend","เสาร์–อาทิตย์"],["free",student ? "ตรงเวลาว่างของฉัน" : "ยังมีที่ว่าง"]],timeValue) +
    pillSelect("category","หมวดงาน","list",[["","ทุกหมวด"],...categoryList.map(category => [category,category])],filters.category) +
    '<button type="button" class="jl-pill jl-fav-filter" data-action="toggle-fav-filter" aria-pressed="' + Boolean(filters.fav) + '">' + icon("fav") + 'รายการโปรด' + (favSet.size ? ' (' + favSet.size + ')' : '') + '</button>';
  const sortOptions = [["ai",student ? "แนะนำโดย AI" : "แนะนำ"],["pay-desc","ค่าตอบแทนสูง → ต่ำ"],["pay-asc","ค่าตอบแทนต่ำ → สูง"],["new","ล่าสุด → เก่าสุด"],["near","ใกล้ มน. ที่สุด"]];
  const sortLabel = (sortOptions.find(([id]) => id === jobSort) || sortOptions[0])[1];
  if (student && page !== "jobs") return homeDashboard(student, ranked, openJobs);
  return '<section id="all-jobs" class="jl-section" aria-labelledby="all-jobs-heading" tabindex="-1">' +
    '<section class="jf-banner" data-page="jobs"><div class="jf-copy">' +
      '<h1 id="all-jobs-heading"><span>Smart</span> <em>Job Finder</em></h1>' +
      '<p>ค้นหางานพาร์ตไทม์สำหรับนิสิตมหาวิทยาลัยนเรศวร</p></div>' +
      '<img class="jf-mascot" src="img/mascot/elephant-search.webp" alt="" width="150" height="150" decoding="async"></section>' +
    '<form class="search jl-search" data-form="search"><label>' + icon("search") +
    '<input type="search" aria-label="ค้นหางาน" name="q" placeholder="ค้นหางาน (เช่น ร้านกาแฟ, ติวเตอร์, งานอีเวนต์)" enterkeyhint="search" value="' +
    html(filters.q) + '"></label><button class="primary sr-only" type="submit">ค้นหา</button>' +
    '<button type="button" class="filter-open jl-clear" data-action="clear-filters" aria-label="ล้างตัวกรอง' + (activeCount ? ' (เปิดอยู่ ' + activeCount + ')' : '') + '" title="ล้างตัวกรอง">' + icon("sliders") +
    (activeCount ? '<b class="filter-count" aria-hidden="true">' + activeCount + '</b>' : '') + '</button></form>' +
    '<div class="jl-pills filter-selects" role="group" aria-label="ตัวกรองงาน">' + pills + '</div>' +
    (hasSlotFilter
      ? '<div class="slot-filter-bar"><span>' + icon("calendar") + 'ช่วงว่าง: วัน' + html(filters.day) + ' ' + timetableClock(filters.slotFrom) + '–' + timetableClock(filters.slotTo) + ' น.</span><button type="button" class="text-button" data-action="clear-slot-filter">ล้างช่วงเวลานี้</button></div>'
      : '') +
    '<div class="jl-count-row"><p class="jl-count" role="status">พบงาน <strong>' + shownList.length + '</strong> รายการ</p>' +
    '<div class="jl-sortwrap"><button type="button" class="jl-sort" aria-haspopup="menu" aria-expanded="false" aria-label="เรียงลำดับ"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M7 4v16m0 0-3-3m3 3 3-3M17 20V4m0 0-3 3m3-3 3 3"/></svg>' +
    '<span class="jl-sort-text">' + html(sortLabel) + '</span><svg class="jl-caret" viewBox="0 0 24 24" aria-hidden="true"><path d="m7 10 5 5 5-5"/></svg></button>' +
    '<div class="t-dropdown jl-menu" data-origin="top-right" role="menu" aria-label="เรียงลำดับ">' +
    sortOptions.map(([id,label]) => '<button type="button" class="jl-menu-item' + (id === jobSort ? ' is-selected' : '') + '" role="menuitemradio" aria-checked="' + (id === jobSort) + '" data-sort="' + id + '"><span class="label">' + html(label) + '</span>' + (id === jobSort ? '<svg class="jl-tick" viewBox="0 0 24 24" aria-hidden="true"><path d="m5 12.5 4.5 4.5L19 7.5"/></svg>' : '') + '</button>').join("") +
    '</div></div></div>' +
    (shownList.length
      ? '<div class="jl-list">' + shownList.map(({job,match},index) => jobListCard(job, match, jobSort === "ai" && index < 3 && Boolean(match?.eligible && match.profileComplete), favSet.has(job.id))).join("") + '</div>'
      : empty(filters.fav ? "ยังไม่มีงานในรายการโปรด" : "ไม่พบงานตามตัวกรอง", filters.fav ? "กดรูปหัวใจที่การ์ดงานเพื่อเก็บไว้ดูภายหลัง" : "ลองเปลี่ยนประเภทงานหรือคำค้น", button("ล้างตัวกรอง","clear-filters","secondary"))) +
    (student ? "" : '<p class="guest-sign-in helper">' + navButton("เข้าสู่ระบบ","login","text-button") +
      'เพื่อดูงานแนะนำสำหรับคุณ</p>') + '</section>';
}
const workplaceInfo = {
  pawstay:{"landmark":"ใกล้ประตู 4 มน."},
  petcorner:{"landmark":"ถนนหน้ามหาวิทยาลัย"},
  campusmart:{"landmark":"ใกล้ประตู 5 มน."},
  campusstudio:{"landmark":"รอบมหาวิทยาลัยนเรศวร"},
  learnroom:{"landmark":"ใกล้ประตูหลัก มน."},

  cafe:{landmark:"ประตูหลัก มน.",phone:"08x-xxx-0101",facebook:"ร้านกาแฟหน้ามอ HappiU",line:"@happiu-cafe",instagram:"@happiu.cafe"},
  library:{landmark:"ทางเข้าหอสมุด มน.",phone:"05x-xxx-0102",facebook:"หน่วยงานห้องสมุด HappiU",line:"@happiu-library",instagram:"@happiu.library"},
  sports:{landmark:"ทางเข้าสนามกีฬากลาง",phone:"05x-xxx-0103",facebook:"ศูนย์กีฬา HappiU",line:"@happiu-sports",instagram:"@happiu.sports"},
  copyshop:{landmark:"ประตู 5 มน.",phone:"08x-xxx-0104",facebook:"ร้านถ่ายเอกสารประตู 5 HappiU",line:"@happiu-copyshop",instagram:"@happiu.copyshop"},
  activities:{landmark:"ทางเข้าอาคารกิจกรรมนิสิต",phone:"05x-xxx-0105",facebook:"กิจกรรมนิสิต HappiU",line:"@happiu-activities",instagram:"@happiu.activities"}
};

function jobLocation(job) {
  if (job.kind === "online") return icon("screen") + "ทำงานออนไลน์";
  const label = job.location || "ดูสถานที่ทำงาน";
  return '<button type="button" class="job-location-button" data-action="job-location" data-id="' + html(job.id) +
    '" aria-label="' + html("ดูแผนที่ " + label) + '">' + icon("pin") + html(label) + '</button>';
}

const campusMapLandmarks = {
  library:"สำนักหอสมุด มหาวิทยาลัยนเรศวร",
  sports:"อาคารกีฬาในร่ม มหาวิทยาลัยนเรศวร",
  activities:"อาคารอเนกประสงค์ มหาวิทยาลัยนเรศวร",
  campusstudio:"ลานกิจกรรม อาคารอเนกประสงค์ มหาวิทยาลัยนเรศวร"
};
const nearbyMapLandmarks = {
  pawstay:"ประตู 4 มหาวิทยาลัยนเรศวร",
  campusmart:"ประตู 5 มหาวิทยาลัยนเรศวร",
  copyshop:"ประตู 5 มหาวิทยาลัยนเรศวร",
  learnroom:"ประตู 1 มหาวิทยาลัยนเรศวร",
  cafe:"ประตู 1 มหาวิทยาลัยนเรศวร"
};

function workplaceMap(job) {
  const title = '<h2>' + icon("pin") + 'สถานที่ทำงาน</h2>';
  if (job.kind === "online") return panel(title + '<p>ทำงานออนไลน์จากที่ไหนก็ได้</p>');
  const landmarks = job.kind === "campus" ? campusMapLandmarks : nearbyMapLandmarks;
  const reference = job.id === "demo-sports-race" ? "สนามกีฬากลาง มหาวิทยาลัยนเรศวร"
    : Object.hasOwn(landmarks,job.employer) ? landmarks[job.employer] : "มหาวิทยาลัยนเรศวร";
  const url = "https://www.google.com/maps/search/?api=1&query=" + encodeURIComponent(reference + " พิษณุโลก");
  return '<section class="panel" id="job-workplace" tabindex="-1">' + title +
    '<p><strong>' + html(job.location) + '</strong></p>' +
    '<div class="workplace-sketch" aria-hidden="true"><span class="workplace-sketch-pin">' + icon("pin") + '</span>' +
    '<span class="workplace-sketch-label">แผนที่จำลอง</span></div>' +
    '<p class="helper workplace-reference">แผนที่จำลอง • จุดอ้างอิงจริง ' + html(reference) + '</p>' +
    '<a class="secondary" href="' + html(url) + '" target="_blank" rel="noopener noreferrer">ดูจุดอ้างอิงใน Google Maps</a></section>';
}

const employerContactIcons = {
  phone:'<path d="M8.5 4H5.9A1.9 1.9 0 0 0 4 6c.7 7.3 6.7 13.3 14 14a1.9 1.9 0 0 0 2-1.9v-2.6l-4-1.6-1.5 1.8a12.5 12.5 0 0 1-6.2-6.2L10.1 8 8.5 4Z" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"/>',
  facebook:'<path fill="currentColor" d="M14 22v-8h2.7l.4-3H14V9.1c0-.9.25-1.5 1.55-1.5H17V4.9c-.45-.06-1.1-.15-2.35-.15-2.38 0-4 1.46-4 4.1V11H8v3h2.65v8z"/>',
  line:'<path fill="currentColor" d="M12 4C6.8 4 2.5 7.3 2.5 11.4c0 3.7 3.4 6.7 7.9 7.3.3.04.6.2.65.45.08.26-.02.68-.13 1.06-.12.5-.22 1.2.69.82 1.8-.77 9.9-5.68 9.9-9.63C21.5 7.3 17.2 4 12 4Z"/><text x="12" y="13.45" text-anchor="middle" font-family="Arial,sans-serif" font-size="5.7" font-weight="800" fill="#067a35">LINE</text>',
  instagram:'<rect x="4.3" y="4.3" width="15.4" height="15.4" rx="4.3" fill="none" stroke="currentColor" stroke-width="1.8"/><circle cx="12" cy="12" r="3.5" fill="none" stroke="currentColor" stroke-width="1.8"/><circle cx="16.5" cy="7.55" r="1" fill="currentColor"/>',
  mail:'<rect x="3.5" y="5.5" width="17" height="13" rx="2" fill="none" stroke="currentColor" stroke-width="1.7"/><path d="m4.5 7 7.5 6 7.5-6" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"/>'
};

function employerContacts(id) {
  const employer = state.employers[id];
  const info = workplaceInfo[id] || {};
  const channels = [
    ["phone","เบอร์โทร",info.phone],
    ["line","LINE",info.line],
    ["facebook","Facebook",info.facebook],
    ["instagram","Instagram",info.instagram],
    ["mail","อีเมล",employer.contact]
  ];
  const contacts = channels.map(([kind,label,value]) =>
    '<li class="contact-channel">' +
    '<span class="contact-icon" data-channel="' + kind + '" aria-hidden="true"><svg viewBox="0 0 24 24" focusable="false">' +
    employerContactIcons[kind] + '</svg></span><div class="contact-text"><span class="contact-label">' + html(label) + '</span><span class="contact-value">' +
    html(value || "ไม่ระบุ") + '</span></div></li>'
  ).join("");
  return panel('<h2>ติดต่อผู้จ้าง</h2><p class="contact-employer-name"><strong>' + html(employer.name) +
    '</strong></p><ul class="contact-channels">' + contacts + '</ul>' +
    (info.phone ? '<p class="helper">ข้อมูลติดต่อสมมติสำหรับประกาศนี้</p>' : ''));
}

function detail() {
  const job = jobBy(selected.job);
  if (!job || !active(job)) return header("ประกาศงาน") + empty("ประกาศนี้ไม่เปิดรับแล้ว","กลับไปดูประกาศที่ยังเปิดรับได้",navButton("กลับไปหางาน","home"));
  const employer = state.employers[job.employer];
  const employerVerified = employer?.status === "verified";
  const photo = jobPhoto(job);
  const match = state.signedIn
    ? withAiScore(HappiUM1.computeJobMatch(currentStudent(), job, state, { available, classConflict: classConflictFor, hours, html }), job.id)
    : null;
  const shifts = job.shifts.map(shift => {
    const conflict = classConflict(shift);
    const slots = available(job,shift);
    const isFull = slots <= 0;
    const hrs = hours(shift).toLocaleString("th-TH", { maximumFractionDigits: 1 });
    const cls = conflict ? " is-conflict" : (!isFull && state.signedIn ? " is-open" : "");
    const note = isFull ? "เวลาทำงานนี้เต็มแล้ว" :
      conflict ? "ชนตารางเรียน · " + conflict.start + "–" + conflict.end + " น. (" + conflict.course + ")" :
      state.signedIn ? (HappiUM1.withinAvailability(currentStudent(),shift) ? "ไม่ชนตารางเรียน" : "อยู่นอกเวลาที่สะดวก") + " · ว่าง " + slots + " ที่" : "เข้าสู่ระบบเพื่อตรวจตารางเรียน · ว่าง " + slots + " ที่";
    return '<div class="shift time-info' + cls + '">' + icon("clock") + '<span><strong>' + html(time(shift)) +
      ' · ทำงาน ' + html(hrs) + ' ชม./วัน</strong><small>' + html(note) + '</small></span></div>';
  }).join("");
  const submitted = existing(job);
  const next = submitted ? button("เปิดแชทงานนี้","chat","primary",submitted.id)
    : button("สมัครงาน","apply-job","primary",job.id);
  const avgHoursNum = job.shifts.length
    ? job.shifts.reduce((sum, s) => sum + hours(s), 0) / job.shifts.length
    : 0;
  const avgDailyHours = avgHoursNum > 0
    ? avgHoursNum.toLocaleString("th-TH", { maximumFractionDigits: 1 })
    : "—";
  const totalOpenSlots = job.shifts.reduce((sum, s) => sum + Math.max(0, available(job, s)), 0);
  const estDailyPay = job.payType !== "fixed" && avgHoursNum > 0
    ? Math.round(Number(job.rate || 0) * avgHoursNum).toLocaleString("th-TH")
    : "";
  const payUnit = job.payType === "fixed" ? "/ งาน" : "/ ชม.";
  const payAmountText = Number(job.rate || 0).toLocaleString("th-TH", { maximumFractionDigits: 2 }) + " บาท";
  const distChip = job.kind === "online"
    ? "ทำออนไลน์ได้"
    : job.kind === "campus"
      ? "ภายใน มน."
      : (job.distance ? "ห่าง มน. " + Number(job.distance).toLocaleString("th-TH", { maximumFractionDigits: 1 }) + " กม." : "รอบ มน.");
  const summaryBar =
    '<section class="job-detail-bar" aria-label="สรุปค่าตอบแทนและสมัครงาน">' +
      '<div class="jdb-pay-group">' +
        '<span class="jdb-pay-icon" aria-hidden="true"><img src="img/icons-3d/pay-wallet.png" alt=""></span>' +
        '<div class="jdb-pay-copy">' +
          '<span class="jdb-eyebrow">' + (job.payType === "fixed" ? "ค่าตอบแทนเหมางาน" : "ค่าตอบแทนรายชั่วโมง") + '</span>' +
          '<div class="jdb-pay-line"><strong class="jdb-amount">' + html(payAmountText) + '</strong><span class="jdb-unit">' + payUnit + '</span></div>' +
          (estDailyPay ? '<span class="jdb-est">เฉลี่ย ≈ ' + html(estDailyPay) + ' บาท/วัน</span>' : '') +
        '</div>' +
      '</div>' +
      '<div class="jdb-metrics">' +
        '<span class="jdb-chip">' + icon("clock") + '<span>' + html(avgDailyHours) + ' ชม./วัน</span></span>' +
        '<span class="jdb-chip">' + icon("pin") + '<span>' + html(distChip) + '</span></span>' +
        '<span class="jdb-chip ' + (totalOpenSlots > 0 ? 'is-open' : 'is-full') + '">' +
          '<span class="jdb-dot" aria-hidden="true"></span>' +
          '<span>' + (totalOpenSlots > 0 ? 'เปิดรับอีก ' + totalOpenSlots + ' ที่' : 'เต็มทุกช่วงเวลา') + '</span>' +
        '</span>' +
      '</div>' +
      '<div class="jdb-cta">' + next + '</div>' +
    '</section>';
  return '<div class="back back-float-host"><button type="button" class="text-button back-float" data-route="jobs" aria-label="กลับไปหางาน"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="m15 6-6 6 6 6"/></svg><span class="back-label">กลับไปหางาน</span></button></div>' + header(job.title,employer.name) +
    summaryBar +
    '<div class="two job-detail"><div class="job-detail-main">' +
    (photo ? '<div class="job-detail-photo" aria-hidden="true">' + photo + '</div>' : '') +
    panel('<h2>รายละเอียดงาน</h2><div class="pills">' + jobTypeBadge(job) + tag(groups[job.kind]) + (job.category ? tag(job.category) : "") +
      (employerVerified ? tag("ผู้จ้างผ่านการรับรอง","good") : tag("รอตรวจข้อมูลผู้จ้าง","wait")) + '</div>' +
      dataList([["หน้าที่",job.description],["จำนวนชั่วโมงทำงาน",avgDailyHours + " ชม./วัน"],["สาขาที่รับ",job.requiredMajor || "ทุกสาขา"],["ทักษะที่จำเป็น",job.requiredSkills || "ไม่ได้ระบุ"],["ทักษะเสริม",job.skills || "ไม่ได้ระบุ"],["วันปิดรับ",job.deadline],
        ["เอกสารที่ต้องเตรียม",job.doc ? "แนบเอกสารประกอบตอนส่งใบสมัคร" : "ใช้ข้อมูลจากโปรไฟล์"]]) +
      (match ? HappiUM1.renderMatchBreakdown(match, { html }) : callout("เข้าสู่ระบบเพื่อดูคะแนนความตรงกัน 3 ด้านและตรวจตารางเรียน","info")) +
      button("แจ้งงานเสี่ยง","report-job","text-button",job.id)) +
    '</div><div class="job-detail-side"><section class="panel" id="job-shifts" tabindex="-1"><h2>เวลาทำงานที่ระบุในประกาศ</h2>' +
      shifts + '<p class="helper">คุยตกลงเวลาทำงานกับผู้จ้างได้หลังส่งใบสมัคร</p></section>' +
    workplaceMap(job) + employerContacts(job.employer) + '</div></div>';
}
const QUICK_LOGIN_ACCOUNTS = [
  { role: "student", label: "นิสิต", name: "ใบตอง วัฒนกิจ", identifier: "NU-DEMO-001", password: "happiu123" },
  { role: "employer", label: "ผู้ประกอบการ", name: "ร้านกาแฟหน้ามอ", identifier: "cafe@example.com", password: "happiu123" },
  { role: "employer-hired", label: "ผู้ประกอบการ (มีคนทำงานแล้ว)", name: "หน่วยงานห้องสมุด", identifier: "library@example.com", password: "happiu123" },
  { role: "employer-pending", label: "ผู้ประกอบการ (รอตรวจ)", name: "หน่วยกิจกรรมนิสิต มน.", identifier: "activities@nu.example", password: "happiu123" },
  { role: "admin", label: "แอดมิน", name: "เจ้าหน้าที่ มน.", identifier: "ADMIN-NU-001", password: "happiu123" }
];
function login() {
  const returning = selected.after;
  const job = jobBy(selected.job);
  const next = returning === "apply" && job ? callout("เข้าสู่ระบบแล้วจะกลับไปสมัคร " + job.title + " ต่อ","info") : "";
  const isRegister = loginMode === "register";
  const isVerify = loginMode === "verify" && pendingEmail;
  const demo = demoLogin ? QUICK_LOGIN_ACCOUNTS[0] : { identifier: "", password: "" };
  const tabsHtml = isVerify ? "" :
    '<div class="auth-mode-tabs" role="group" aria-label="เข้าสู่ระบบหรือสร้างบัญชี">' +
      '<button type="button" data-action="auth-mode" data-id="login" aria-pressed="' + (!isRegister) + '">เข้าสู่ระบบ</button>' +
      '<button type="button" data-action="auth-mode" data-id="register" aria-pressed="' + isRegister + '">สร้างบัญชีใหม่</button>' +
    '</div>';

  const loginFormHtml = form("unified-login",
    field("อีเมล","identifier",demo.identifier,"text",'required maxlength="120" autocomplete="username" autocapitalize="none" spellcheck="false" placeholder="เช่น yourname@nu.ac.th"') +
    field("รหัสผ่าน","password",demo.password,"password",'required maxlength="80" autocomplete="current-password" placeholder="กรอกรหัสผ่าน"'),
    "เข้าสู่ระบบ");

  const quickLoginHtml = !demoLogin ? "" :
    '<section class="quick-login-box" aria-label="บัญชีทดลองสำหรับนักพัฒนา">' +
      '<p class="quick-login-title">บัญชีทดลอง (เปิดเฉพาะโหมดพัฒนา)</p>' +
      '<div class="quick-login-grid">' +
        QUICK_LOGIN_ACCOUNTS.map(acc =>
          '<button type="button" class="quick-login-card" data-action="quick-login" data-id="' + html(acc.role) + '">' +
            '<span class="quick-login-head">' +
              '<span class="quick-login-role">' + html(acc.label) + '</span>' +
              '<span class="quick-login-cta">กดล็อกอิน →</span>' +
            '</span>' +
            '<strong class="quick-login-name">' + html(acc.name) + '</strong>' +
          '</button>'
        ).join("") +
      '</div>' +
    '</section>';

  const isStudent = registerType === "student";
  const typeTabs =
    '<div class="auth-mode-tabs" role="group" aria-label="ประเภทบัญชี">' +
      '<button type="button" data-action="register-type" data-id="student" aria-pressed="' + isStudent + '">ฉันเป็นนิสิต มน.</button>' +
      '<button type="button" data-action="register-type" data-id="employer" aria-pressed="' + !isStudent + '">ฉันเป็นผู้จ้าง</button>' +
    '</div>';
  const registerFormHtml = typeTabs + form("unified-register",
    '<input type="hidden" name="accountType" value="' + registerType + '">' +
    '<div class="field-grid">' +
      field(isStudent ? "อีเมลมหาวิทยาลัย (@nu.ac.th)" : "อีเมลติดต่อ","email","","email",
        'required maxlength="120" autocomplete="email" autocapitalize="none" spellcheck="false"' +
        (isStudent ? ' pattern="[^@\\s]+@nu\\.ac\\.th" title="ใช้อีเมล @nu.ac.th" placeholder="yourname@nu.ac.th"' : ' placeholder="shop@example.com"')) +
      field(isStudent ? "ชื่อ–นามสกุล" : "ชื่อร้าน / หน่วยงาน","name","","text",'required maxlength="80" autocomplete="' + (isStudent ? "name" : "organization") + '"') +
    '</div>' +
    (isStudent
      ? HappiUFaculties.renderFacultyMajorFields({ facultyValue: "", majorValue: "", facultyLabel: "คณะ", majorLabel: "สาขาวิชา" }) +
        '<div class="field-grid">' + selectField("ชั้นปี","year",[["1","ปี 1"],["2","ปี 2"],["3","ปี 3"],["4","ปี 4"],["5","ปี 5"],["6","ปี 6"]],"1") + '</div>'
      : '<div class="field-grid">' + selectField("ประเภทสถานที่","type",[["near","รอบมหาวิทยาลัย"],["campus","ในมหาวิทยาลัย"],["online","ออนไลน์"]],"near") + '</div>' +
        callout("บัญชีผู้จ้างต้องให้เจ้าหน้าที่มหาวิทยาลัยตรวจสอบก่อน จึงจะเผยแพร่ประกาศงานได้","info")) +
    field("รหัสผ่าน (อย่างน้อย 8 ตัวอักษร)","password","","password",'required minlength="8" maxlength="72" autocomplete="new-password"') +
    '<label class="share-option"><input type="checkbox" name="acceptPrivacy" required><span>ฉันได้อ่าน <a href="#privacy" target="_blank" rel="noopener">ประกาศความเป็นส่วนตัว</a> แล้ว</span></label>',
    "สมัครและรับรหัสยืนยันทางอีเมล");

  const verifyHtml = !isVerify ? "" :
    callout("ส่งรหัสยืนยัน 6 หลักไปที่ " + pendingEmail + " แล้ว รหัสใช้ได้ 10 นาที","info") +
    form("verify-email",
      (demoMail && demoMail.to === pendingEmail
        ? '<p class="demo-otp" role="status">รหัสเดโม (ไม่ได้ส่งอีเมลจริง): <strong>' + html(demoMail.code) + '</strong></p>'
        : "") +
      field("รหัสยืนยัน","code","","text",'required inputmode="numeric" pattern="\\d{6}" maxlength="6" autocomplete="one-time-code" enterkeyhint="done"'),

      "ยืนยันและเข้าสู่ระบบ") +
    '<div class="actions">' + button("ส่งรหัสใหม่","resend-code","text-button") + button("ใช้อีเมลอื่น","auth-mode","text-button","register") + '</div>';

  const titleText = isVerify ? "ยืนยันอีเมล" : isRegister ? "สร้างบัญชี HappiU" : "เข้าสู่ระบบ HappiU";
  const descText = isVerify ? "กรอกรหัสที่ได้รับทางอีเมลเพื่อเปิดใช้งานบัญชี"
    : isRegister ? "นิสิตสมัครด้วยอีเมล @nu.ac.th · ผู้จ้างสมัครด้วยอีเมลใดก็ได้"
    : "เข้าสู่ระบบด้วยอีเมลที่ใช้สมัคร";
  const bodyHtml = isVerify ? verifyHtml : isRegister ? registerFormHtml : (loginFormHtml + quickLoginHtml);

  return '<section class="entry" aria-labelledby="login-title">' +
    '<div class="entry-form"><div class="entry-content">' +
    '<h1 id="login-title">' + titleText + '</h1>' +
    '<p class="entry-description">' + descText + '</p>' +
    tabsHtml +
    bodyHtml +
    next +
    '</div></div>' +
    '<div class="entry-brand"><div class="entry-art" aria-hidden="true"><img src="' + campusClayArt + '" alt="" width="120" height="120" decoding="async"></div>' +
    '<div class="entry-intro"><img class="entry-logo" src="/img/brand/wordmark.webp" alt=""><h2>งานพาร์ตไทม์สำหรับนิสิต มน.</h2></div></div>' +
    '</section>';
}
function apply() {
  const job = jobBy(selected.job);
  if (!job || !active(job)) return header("ใบสมัคร") + empty("ประกาศนี้ไม่เปิดรับแล้ว","กลับไปดูงานที่ยังเปิดรับได้",navButton("ไปหน้าหางาน","home"));
  if (existing(job)) return studentApps();
  const student = currentStudent();
  const optional = Object.entries(profileFields).filter(([key])=>student[key] && (key !== "photo" || validPhoto(student.photo)))
    .map(([key,label])=>'<label class="share-option"><input type="checkbox" name="share" value="' + key + '" checked> ' +
      html(label) + (key === "photo" ? "" : ' · ' + html(student[key])) + '</label>').join("");
  const summary = '<aside class="panel guided-summary" aria-labelledby="apply-job-title"><h2 id="apply-job-title">' +
    icon("briefcase") + 'งานที่สมัคร</h2>' + jobFacts(job) + '</aside>';
  const submission = '<section class="panel guided-main"><h2>' + icon("person") + 'ข้อมูลที่ผู้จ้างได้รับ</h2>' +
    dataList([["ชื่อ",student.name],["สาขา",student.major],["ชั้นปี",student.year]]) +
    '<p class="helper">ผู้จ้างเห็นเฉพาะชื่อเล่นและช่วงเวลาที่คุณว่าง เบอร์ติดต่อจะปลดล็อกหลังตกลงจ้าง และตารางเรียนจะไม่ถูกส่งให้ผู้จ้าง</p>' +
    form("application",(optional ? '<fieldset class="share-fields"><legend>ข้อมูลเสริมที่ต้องการส่ง</legend>' + optional + '</fieldset>' : "") +
      (job.doc ? '<label class="field">เอกสารประกอบ<span class="helper">แนบไฟล์ที่ประกาศกำหนด</span><input type="file" name="document" required></label>' : ""),"ส่งใบสมัคร") +
    '</section>';
  return '<div class="back">' + button("กลับไปดูประกาศ","detail","text-button",job.id) + '</div>' +
    header("ตรวจข้อมูลก่อนส่งใบสมัคร",job.title) + '<div class="guided-layout application-review">' +
    summary + submission + '</div>';
}

function applicationTimeline(app) {
  return HappiUM3.renderExtendedTimeline(app, { html, time, icon, jobBy, shiftBy });
}

function applicationSent() {
  const app = appBy(selected.app);
  if (!studentOwns(app)) return studentApps();
  const celebrateMascot = window.HappiUMascot ? HappiUMascot.html("celebrate", { size: 112 }) : "";
  return header("ส่งใบสมัครแล้ว",jobBy(app.job)?.title) +
    '<section class="panel first-application-panel">' +
    '<div class="first-application-head">' +
      celebrateMascot +
      '<div class="first-application-copy"><h2>' + icon("check") + 'รอผู้จ้างพิจารณา</h2>' +
      '<p>เลือกทักษะที่ทำได้เพื่อดูงานอื่นที่เกี่ยวข้อง</p></div>' +
    '</div>' +
    actions(button("เพิ่มทักษะเพื่อดูงานแนะนำ","edit-recommendation-profile","primary",app.id) +
      navButton("ดูใบสมัคร","applications")) + '</section>';
}

const availabilityTimes = HappiUM1.AVAILABILITY_TIMES;
const availabilityClock = HappiUM1.availabilityClock;
const availabilityRow = (day = "", start = "", end = "") => HappiUM1.availabilityRow(day, start, end, { html });
const availabilityField = (value, options) => HappiUM1.availabilityField(value, options, { html });
const selectedAvailability = data => HappiUM1.selectedAvailability(data);

function recommendationSetup() {
  const student = currentStudent();
  const step = selected.setupStep === 2 ? 2 : 1;
  const draftSkills = selected.draftSkills !== undefined ? selected.draftSkills : student.skills;
  const stepsBar =
    '<div class="wizard-steps-bar" aria-label="ขั้นตอนการเพิ่มทักษะ">' +
      '<span class="wizard-step-pill ' + (step === 1 ? 'is-active' : 'is-done') + '">1. เลือกทักษะที่ทำได้</span>' +
      '<span class="wizard-step-pill ' + (step === 2 ? 'is-active' : '') + '">2. ความสนใจและเวลาว่าง</span>' +
    '</div>';

  if (step === 1) {
    return header("เพิ่มทักษะของคุณ","ขั้นที่ 1 จาก 2 · แยกเลือกจากทักษะแนะนำ หรือพิมพ์เพิ่มทักษะเอง") +
      '<section class="panel recommendation-setup">' + stepsBar +
      '<form data-form="recommendation-step1">' +
        skillPicker("ทักษะที่ทำได้","skills",draftSkills) +
        '<div class="actions">' +
          navButton("ยกเลิก",selected.app ? "applications" : "jobs","secondary") +
          '<button class="primary" type="submit">ถัดไป: เลือกความสนใจและเวลาว่าง →</button>' +
        '</div>' +
        '<p class="helper" role="alert" data-form-error></p>' +
      '</form></section>';
  }

  return header("ความสนใจและเวลาที่สะดวก","ขั้นที่ 2 จาก 2 · เลือกประเภทงานที่สนใจและเวลาว่างของคุณ") +
    '<section class="panel recommendation-setup">' + stepsBar +
    '<form data-form="recommendation-setup">' +
      '<input type="hidden" name="skills" value="' + html(draftSkills) + '">' +
      HappiUM1.renderInterestsField(student, { html }) +
      availabilityField(student.availability, {
        legend: "เวลาที่สะดวกทำงาน",
        helper: "เลือกวันและช่วงเวลาที่สะดวกทำงานได้หลายช่วง (ใช้ตัวเลือกวันและเวลาเท่านั้น)",
        required: true
      }) +
      '<div class="actions">' +
        button("← ย้อนกลับ","setup-step-back","secondary") +
        '<button class="primary" type="submit">บันทึกและดูงานแนะนำ</button>' +
      '</div>' +
      '<p class="helper" role="alert" data-form-error></p>' +
    '</form></section>';
}
const hiringStages = {
  review:["รอพิจารณา","wait"],
  interview:["นัดสัมภาษณ์","info"],
  training:["ฝึกงาน","info"],
  hired:["รับเข้าทำงาน","good"]
};

function hiringStage(app) {
  if (Object.hasOwn(hiringStages,app.hiringStage)) return app.hiringStage;
  return app.status === "accepted" ? "hired" : "review";
}

function hiringBadge(app) {
  return badge(app.status !== "pending" && Object.hasOwn(appStates,app.status)
    ? appStates[app.status] : hiringStages[hiringStage(app)]);
}

function hiringDetails(app) {
  const stage = hiringStages[app.hiringStage];
  const showStage = ["offered","accepted"].includes(app.status) &&
    Object.hasOwn(hiringStages,app.hiringStage) && app.hiringStage !== "review";
  const stageText = showStage ? '<p class="helper">ขั้นตอนคัดเลือก: ' + html(stage[0]) + '</p>' : "";
  const note = app.hiringNote ? '<p class="hiring-note"><strong>หมายเหตุจากผู้จ้าง</strong><br>' + html(app.hiringNote) + '</p>' : "";
  const interview = app.hiringStage === "interview" && ["pending","offered","accepted"].includes(app.status);
  const meeting = app.interview;
  const appointment = interview ? (meeting?.mode === "scheduled" ?
    dataList([["วันและเวลานัด",new Intl.DateTimeFormat("th-TH",{dateStyle:"long",timeStyle:"short"}).format(new Date(meeting.when))],
      ["สถานที่หรือช่องทาง",meeting.place]]) : callout("รอตกลงวัน เวลา และสถานที่สัมภาษณ์ในแชต","info")) : "";
  return stageText + appointment + note;
}

function canUpdateHiring(app) {
  return ownsApplication(app) && ["pending","offered","accepted"].includes(app.status);
}

function hiringButton(app) {
  return canUpdateHiring(app) ? button("อัปเดตสถานะการสมัคร","edit-hiring","primary",app.id) : "";
}

function syncInterviewFields() {
  const formEl = dialog.querySelector('form[data-form="update-hiring"]');
  if (!formEl) return;
  const interview = formEl.elements.stage.value === "interview";
  const scheduled = interview && formEl.elements.meetingMode.value === "scheduled";
  formEl.querySelector("[data-interview]").hidden = !interview;
  formEl.querySelector("[data-appointment]").hidden = !scheduled;
  for (const name of ["meetingTime","meetingPlace"]) {
    formEl.elements[name].disabled = !scheduled;
    formEl.elements[name].required = scheduled;
  }
}
function openHiringDialog(id) {
  const app = appBy(id);
  if (!canUpdateHiring(app)) return;
  const options = Object.entries(hiringStages).map(([value,[label]]) => [value,label]);
  dialog.innerHTML = '<h2 id="dialog-title">อัปเดตสถานะการสมัคร</h2><p>' + html(applicantName(app)) + '</p>' +
    form("update-hiring",'<input type="hidden" name="application" value="' + html(id) + '">' +
      selectField("สถานะการสมัคร","stage",options,hiringStage(app)) +
      '<div data-interview>' + selectField("รายละเอียดนัด","meetingMode",[["chat","ตกลงนัดในแชต"],["scheduled","ระบุวัน เวลา และสถานที่"]],app.interview?.mode || "chat") +
      '<div data-appointment>' + field("วันและเวลาสัมภาษณ์","meetingTime",app.interview?.when,"datetime-local") +
      field("สถานที่หรือลิงก์สัมภาษณ์","meetingPlace",app.interview?.place,"text","maxlength=180") + '</div></div>' +
      area("หมายเหตุถึงนิสิต (ถ้ามี)","note",app.hiringNote,false),"บันทึกสถานะ") +
    button("ยกเลิก","close-dialog","text-button");
  syncInterviewFields();
  HappiUUtils.openModal(dialog);
}

const appBtnSvg = {
  chat: '<svg class="app-btn-svg" viewBox="0 0 24 24" aria-hidden="true"><path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"/></svg>',
  doc: '<svg class="app-btn-svg" viewBox="0 0 24 24" aria-hidden="true"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><polyline points="14 2 14 8 20 8"/></svg>',
  decline: '<svg class="app-btn-svg" viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M15 9l-6 6M9 9l6 6"/></svg>',
  withdraw: '<svg class="app-btn-svg" viewBox="0 0 24 24" aria-hidden="true"><path d="M9 14L4 9l5-5"/><path d="M20 20v-7a4 4 0 0 0-4-4H4"/></svg>',
  resign: '<svg class="app-btn-svg" viewBox="0 0 24 24" aria-hidden="true"><path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4"/><polyline points="16 17 21 12 16 7"/><line x1="21" y1="12" x2="9" y2="12"/></svg>',
  menu: '<svg class="app-btn-svg" viewBox="0 0 24 24" aria-hidden="true"><line x1="4" y1="7" x2="20" y2="7"/><line x1="4" y1="12" x2="20" y2="12"/><line x1="4" y1="17" x2="20" y2="17"/></svg>'
};
function appActionBtn(item, extraClass = "") {
  const attr = item.route
    ? 'data-route="' + html(item.route) + '"'
    : 'data-action="' + html(item.action) + '" data-id="' + html(item.id || "") + '"';
  const cls = [item.cls || "secondary", extraClass].filter(Boolean).join(" ");
  return '<button type="button" class="' + cls + '" ' + attr + '>' +
    (item.svg || "") + '<span>' + html(item.label) + '</span></button>';
}
function studentAppActionBar(app, job) {
  let primaryItem = null;
  const secondaryItems = [];
  let dangerItem = null;

  if (app.status === "offered") {
    primaryItem = { label: "ดูข้อเสนอ", action: "offer", id: app.id, cls: "primary" };
    secondaryItems.push(
      { label: "ดูประกาศ", action: "detail", id: job.id, cls: "secondary", svg: appBtnSvg.doc },
      { label: "เปิดแชท", action: "chat", id: app.id, cls: "secondary", svg: appBtnSvg.chat }
    );
    dangerItem = { label: "ปฏิเสธข้อเสนอ", action: "decline-offer", id: app.id, cls: "app-danger-ghost", svg: appBtnSvg.decline };
  } else if (app.status === "pending") {
    primaryItem = { label: "เปิดแชท", action: "chat", id: app.id, cls: "primary", svg: appBtnSvg.chat };
    secondaryItems.push(
      { label: "ดูประกาศ", action: "detail", id: job.id, cls: "secondary", svg: appBtnSvg.doc }
    );
    dangerItem = { label: "ถอนใบสมัคร", action: "withdraw-app", id: app.id, cls: "app-danger-ghost", svg: appBtnSvg.withdraw };
  } else if (app.status === "accepted") {
    primaryItem = { label: "บันทึกเวลาทำงาน", route: "work", cls: "primary" };
    secondaryItems.push(
      { label: "ดูประกาศ", action: "detail", id: job.id, cls: "secondary", svg: appBtnSvg.doc },
      { label: "เปิดแชท", action: "chat", id: app.id, cls: "secondary", svg: appBtnSvg.chat }
    );
    dangerItem = { label: "ลาออก", action: "resign-job", id: app.id, cls: "app-danger-ghost", svg: appBtnSvg.resign };
  } else if (HappiUM3.isApplicationClosed(app.status)) {
    if (active(job) && !existing(job)) {
      primaryItem = { label: "สมัครใหม่", action: "apply-job", id: job.id, cls: "primary" };
      secondaryItems.push(
        { label: "ดูประกาศ", action: "detail", id: job.id, cls: "secondary", svg: appBtnSvg.doc },
        { label: "เปิดแชท", action: "chat", id: app.id, cls: "secondary", svg: appBtnSvg.chat }
      );
    } else {
      primaryItem = { label: "เปิดแชท", action: "chat", id: app.id, cls: "primary", svg: appBtnSvg.chat };
      secondaryItems.push(
        { label: "ดูประกาศ", action: "detail", id: job.id, cls: "secondary", svg: appBtnSvg.doc }
      );
    }
  } else {
    primaryItem = { label: "เปิดแชท", action: "chat", id: app.id, cls: "primary", svg: appBtnSvg.chat };
    secondaryItems.push(
      { label: "ดูประกาศ", action: "detail", id: job.id, cls: "secondary", svg: appBtnSvg.doc }
    );
  }

  const menuSecondaryHtml = secondaryItems.map(item =>
    appActionBtn({ ...item, cls: "app-menu-item" })
  ).join("");
  const menuDangerHtml = dangerItem
    ? (menuSecondaryHtml ? '<div class="app-menu-sep" aria-hidden="true"></div>' : '') +
      appActionBtn({ ...dangerItem, cls: "app-menu-item is-danger" })
    : "";
  const hasMobileMenu = !!(menuSecondaryHtml || menuDangerHtml);

  const mobileMenuHtml = hasMobileMenu
    ? '<div class="app-mobile-menu">' +
        '<button type="button" class="app-menu-trigger" data-app-menu-toggle aria-label="ตัวเลือกเพิ่มเติม" aria-expanded="false">' +
          appBtnSvg.menu +
        '</button>' +
        '<div class="app-menu-dropdown" role="menu">' + menuSecondaryHtml + menuDangerHtml + '</div>' +
      '</div>'
    : "";

  const desktopDangerHtml = dangerItem ? appActionBtn(dangerItem, "app-desktop-only") : "";
  const desktopSecondaryHtml = secondaryItems.map(item => appActionBtn(item, "app-desktop-only")).join("");
  const primaryHtml = primaryItem ? appActionBtn(primaryItem, "app-primary-cta") : "";

  return '<div class="actions app-card-actions">' +
    mobileMenuHtml +
    desktopDangerHtml +
    '<div class="app-actions-right">' + desktopSecondaryHtml + primaryHtml + '</div>' +
  '</div>';
}
function closeAppActionMenus() {
  document.querySelectorAll(".app-mobile-menu.is-open").forEach(menu => {
    menu.classList.remove("is-open");
    menu.querySelector("[data-app-menu-toggle]")?.setAttribute("aria-expanded", "false");
  });
}
function studentApps() {
  const list = studentApplications().slice().reverse();
  return header("ติดตามใบสมัคร","ดูสถานะความคืบหน้าและข้อเสนอเวลาทำงานของแต่ละร้าน") +
    (list.length ? '<div class="application-list">' + list.map(app => {
      const job = jobBy(app.job);
      if (!job) return "";
      const employer = state.employers[job.employer] || { name: "ร้านค้า/หน่วยงาน" };
      return '<article class="panel application-card">' + headingRow(employer.name,hiringBadge(app)) +
        '<p class="helper"><strong>ตำแหน่งที่สมัคร: ' + html(job.title) + '</strong> · ' + html(HappiUM2.formatJobPay(job, { currency })) + '</p>' +
        hiringDetails(app) + applicationTimeline(app) + studentAppActionBar(app, job) + '</article>';
    }).join("") + '</div>' : empty("ยังไม่มีใบสมัคร","เลือกประกาศที่สนใจเพื่อเริ่มสมัคร",navButton("ค้นหางาน","home","primary")));
}
function offer() {
  const app = appBy(selected.app);
  if (!app || app.student !== state.studentId || app.status !== "offered") return studentApps();
  const job = jobBy(app.job), shift = shiftBy(job, app.shift);
  const check = HappiUM3.canAcceptOffer(job, shift, state, app);
  const open = check.ok && !!shift && !busy(shift);
  const extra = HappiUM3.renderStudentAppExtraActions(app, { html, button });
  return navButton("กลับไปใบสมัคร","applications","text-button") + header("ตรวจข้อเสนอและยืนยันเวลาทำงาน") + panel(
    (job ? '<h2>' + html(job.title) + '</h2>' + jobFacts(job, shift) : callout("ไม่พบข้อมูลประกาศงาน","bad")) +
    (!shift && app.shift ? '<p class="helper">ไม่พบข้อมูลเวลาทำงาน · ' + html(app.shift) + '</p>' : '') +
    (open ? actions(button("ยืนยันเข้าทำงาน","accept","primary",app.id) + button("คุยกับผู้จ้าง","chat","secondary",app.id) + extra) :
      callout(check.error === "กะเต็ม" ? "ช่วงเวลาทำงานนี้เต็มแล้ว คุยกับผู้จ้างในแชทหรือปฏิเสธข้อเสนอนี้ได้" : "ช่วงเวลานี้ยืนยันไม่ได้แล้ว คุยกับผู้จ้างในแชทได้","bad") +
      actions(button("คุยกับผู้จ้างเรื่องเวลาทำงาน","chat","primary",app.id) + extra)));
}

const weekDays = ["จันทร์","อังคาร","พุธ","พฤหัสบดี","ศุกร์","เสาร์","อาทิตย์"];
const scheduleViews = {all:"ทั้งหมด",study:"ตารางเรียน",job:"เวลาทำงาน"};

function confirmedWork() {
  return studentApplications().filter(app => app.status === "accepted")
    .flatMap(app => {
      const job = jobBy(app.job);
      const shift = job && shiftBy(job,app.shift);
      return shift ? [{app,job,shift}] : [];
    });
}
function timetableClock(value) {
  return String(Math.floor(value/60)).padStart(2,"0") + ":" + String(value%60).padStart(2,"0");
}
function dailyTimetable(items, first, last) {
  const slots = [];
  let filledUntil = first;
  for (const item of items) {
    if (item.from > filledUntil) slots.push({from:filledUntil,to:item.from,type:"free",title:"ว่าง"});
    slots.push(item);
    filledUntil = Math.max(filledUntil,item.to);
  }
  if (filledUntil < last) slots.push({from:filledUntil,to:last,type:"free",title:"ว่าง"});
  return slots;
}
function scheduleSlot(item, rows) {
  const range = timetableClock(item.from) + "–" + timetableClock(item.to);
  const position = "--slot-rows:" + rows.get(item.from) + "/" + rows.get(item.to);
  return '<li class="schedule-event ' + item.type + (item.tone ? ' ' + item.tone : '') +
    '" style="' + position + '">' +
    '<span class="slot-time">' + range + '</span><div class="slot-content"><strong>' + html(item.title) + '</strong>' +
    (item.details ? '<span class="slot-details">' + html(item.details) + '</span>' : '') +
    (item.code ? '<span class="slot-details">' + html(item.code) + '</span>' : '') + '</div></li>';
}
// Phone agenda: one day at a time, with free windows that link to jobs that fit.
// The 7-column drag grid stays for tablet/desktop (and below the agenda on phones).
const weekDayShort = {"จันทร์":"จ.","อังคาร":"อ.","พุธ":"พ.","พฤหัสบดี":"พฤ.","ศุกร์":"ศ.","เสาร์":"ส.","อาทิตย์":"อา."};
const thaiToday = () => weekDays[(new Date().getDay() + 6) % 7];
function studentAgenda(student, work) {
  const day = weekDays.includes(selected.agendaDay) ? selected.agendaDay : thaiToday();
  const lessons = Array.isArray(student?.schedule) ? student.schedule : [];
  const strip = weekDays.map(d => {
    const study = lessons.some(l => l.day === d), job = work.some(w => w.shift.day === d);
    return '<button type="button" class="agenda-day" data-action="agenda-day" data-id="' + d + '" aria-pressed="' + (d === day) +
      '" aria-label="' + d + (study ? " มีเรียน" : "") + (job ? " มีงาน" : "") + '"><span aria-hidden="true">' + weekDayShort[d] + '</span>' +
      '<i aria-hidden="true">' + (study ? '<b class="dot-study"></b>' : '') + (job ? '<b class="dot-job"></b>' : '') + '</i></button>';
  }).join("");
  const items = [
    ...lessons.map((l, idx) => ({ l, idx })).filter(({ l }) => l.day === day).map(({ l, idx }) => ({
      from:minutes(l.start), to:minutes(l.end), type:"study", idx,
      title:[l.code, l.course].filter(Boolean).join(" "),
      meta:[l.room, l.section ? "ตอน " + l.section : ""].filter(Boolean).join(" · ")
    })),
    ...work.filter(w => w.shift.day === day).map(w => ({from:minutes(w.shift.start), to:minutes(w.shift.end), type:"job",
      title:w.job.title, meta:state.employers[w.job.employer]?.name || ""}))
  ].sort((a,b) => a.from - b.from);
  const DAY_START = 8*60, DAY_END = 21*60, MIN_GAP = 120;
  const slots = [];
  let cursor = DAY_START;
  for (const item of items) {
    if (item.from - cursor >= MIN_GAP) slots.push({from:cursor, to:item.from, type:"free"});
    slots.push(item);
    cursor = Math.max(cursor, item.to);
  }
  if (DAY_END - cursor >= MIN_GAP) slots.push({from:cursor, to:DAY_END, type:"free"});
  const openJobs = state.jobs.filter(job => active(job) && state.employers[job.employer]?.status === "verified" && !existing(job));
  const fits = (from, to) => openJobs.filter(job => job.shifts.some(sh => sh.day === day &&
    minutes(sh.start) >= from && minutes(sh.end) <= to && available(job, sh) > 0)).length;
  const range = (a, b) => timetableClock(a) + "–" + timetableClock(b);
  const list = slots.map(slot => {
    if (slot.type === "free") {
      const count = fits(slot.from, slot.to);
      const hrs = ((slot.to - slot.from) / 60).toLocaleString("th-TH", {maximumFractionDigits:1});
      return '<li class="agenda-item is-free"><span class="agenda-time">' + range(slot.from, slot.to) + '</span>' +
        '<div class="agenda-card"><div><strong>ว่าง ' + hrs + ' ชม.</strong><span>' +
        (count ? 'มี ' + count + ' งานที่ลงกะได้' : 'ยังไม่มีงานในช่วงนี้') + '</span></div>' +
        (count ? '<button type="button" class="primary" data-action="agenda-find" data-id="' + html(day + '|' + slot.from + '|' + slot.to) + '">ดูงาน</button>' : '') + '</div></li>';
    }
    if (slot.type === "study") {
      return '<li class="agenda-item is-study"><span class="agenda-time">' + range(slot.from, slot.to) + '</span>' +
        '<button type="button" class="agenda-card is-tappable" data-action="agenda-edit" data-id="' + slot.idx + '" aria-label="แก้ไขหรือลบวิชา ' + html(slot.title) + '">' +
        '<div><strong>' + html(slot.title) + '</strong>' + (slot.meta ? '<span>' + html(slot.meta) + '</span>' : '') + '</div>' +
        '<span class="agenda-kind">เรียน' + icon("chevron") + '</span></button></li>';
    }
    return '<li class="agenda-item is-' + slot.type + '"><span class="agenda-time">' + range(slot.from, slot.to) + '</span>' +
      '<div class="agenda-card"><div><strong>' + html(slot.title) + '</strong>' + (slot.meta ? '<span>' + html(slot.meta) + '</span>' : '') + '</div>' +
      '<span class="agenda-kind">งาน</span></div></li>';
  }).join("");
  return '<section class="schedule-agenda" aria-label="ตารางวัน' + day + '">' +
    '<div class="agenda-strip" role="group" aria-label="เลือกวัน">' + strip + '</div>' +
    '<h2 class="agenda-heading">วัน' + day + (day === thaiToday() ? ' · วันนี้' : '') + '</h2>' +
    '<ol class="agenda-list">' + list + '</ol>' +
    '<button type="button" class="agenda-fab" data-action="agenda-add" aria-label="เพิ่มวิชาเรียน">' + icon("plus") + '</button>' +
    '</section>';
}
function studentSchedule() {
  const mode = selected.mode || "all";
  const student = currentStudent();
  const work = confirmedWork();
  const studyCnt = Array.isArray(student?.schedule) ? student.schedule.length : 0;
  const jobCnt = work.length;
  const editMode = Boolean(selected.scheduleEditMode);
  const tabCounts = { all: studyCnt + jobCnt, study: studyCnt, job: jobCnt };
  const tabs = Object.entries(scheduleViews).map(([id,label]) =>
    '<button type="button" class="tt2d-u-tab" data-action="schedule-view" data-id="' +
    id + '" aria-pressed="' + (mode === id) + '">' + html(label) +
    '<span class="tt2d-u-cnt">' + tabCounts[id] + '</span></button>'
  ).join("");
  const editBtnIcon = editMode
    ? '<svg class="tt2d-edit-svg" viewBox="0 0 24 24" aria-hidden="true"><polyline points="20 6 9 17 4 12"/></svg>'
    : '<svg class="tt2d-edit-svg" viewBox="0 0 24 24" aria-hidden="true"><path d="M11 4H4a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7"/><path d="M18.5 2.5a2.121 2.121 0 0 1 3 3L12 15l-4 1 1-4 9.5-9.5z"/></svg>';
  const editBtnHtml =
    '<button type="button" class="tt2d-edit-toggle' + (editMode ? ' is-editing' : '') + '" data-action="toggle-schedule-edit" aria-pressed="' + editMode + '">' +
      editBtnIcon + '<span>' + (editMode ? 'เสร็จสิ้น<span class="tt2d-desk-only">การแก้ไข</span>' : 'แก้ไขตาราง') + '</span>' +
    '</button>';
  // Cancel = discard everything changed since "แก้ไขตาราง" was pressed (edits save immediately, so this restores the snapshot).
  const cancelEditHtml = editMode
    ? '<button type="button" class="tt2d-cancel-edit" data-action="cancel-schedule-edit" title="ย้อนตารางกลับเป็นเหมือนตอนเริ่มแก้ไข">ยกเลิก<span class="tt2d-desk-only">การแก้ไข</span></button>'
    : '';
  const controlsHtml =
    '<div class="tt2d-u-head">' +
      '<div class="schedule-tabs tt2d-u-tabs" role="group" aria-label="แสดงตาราง">' + tabs + '</div>' +
      '<div class="tt2d-u-right">' +
        '<div class="tt2d-u-legend">' +
          '<span class="tt2d-leg-pill is-study"><i class="tt2d-leg-dot" aria-hidden="true"></i>วิชาเรียน' + (editMode ? '<span class="tt2d-desk-only"> (ลากย้ายได้)</span>' : '') + '</span>' +
          '<span class="tt2d-leg-pill is-job"><i class="tt2d-leg-dot" aria-hidden="true"></i>เวลาทำงาน</span>' +
        '</div>' +
        cancelEditHtml + editBtnHtml +
      '</div>' +
    '</div>';
  return header("ตารางเรียนและงาน") +
    HappiUTimetable2D.render2DTimetable(student, work, { mode, controlsHtml, hideHint: Boolean(selected.hideScheduleHint), editMode, activeDay: selected.day || "" }) +
    (work.length ? actions(navButton("ไปหน้าลงเวลาทำงานและรายได้","work","primary")) : callout("เวลาทำงานจะขึ้นบนตารางอัตโนมัติเมื่อผู้จ้างรับเข้าทำงานหรือคุณยืนยันข้อเสนอแล้ว","info"));
}

const sessionStatusLabels = {
  checked_in: ["กำลังทำงาน (เช็กอินแล้ว)", "info"],
  pending_approval: ["รอผู้จ้างรับรอง", "wait"],
  approved: ["อนุมัติแล้ว · รอจ่าย", "info"],
  paid: ["จ่ายแล้ว", "good"]
};

// รายได้: big total card + 3 rows + list of jobs I took with amount and paid / unpaid state
// Headline amount: big digits, abbreviated unit (k / M) and "บาท" in small, lighter type.
function bigMoney(value) {
  const n = Math.max(0, Math.round(Number(value) || 0));
  const trim = x => String(Math.round(x * 10) / 10).replace(/\.0$/, "");
  let digits = n.toLocaleString("en-US"), unit = "";
  if (n >= 1000000) { digits = trim(n / 1000000); unit = "M"; }
  else if (n >= 1000) { digits = trim(n / 1000); unit = "k"; }
  return '<span class="inc-digits">' + html(digits) + '</span>' + (unit ? '<span class="inc-unit">' + unit + '</span>' : "") + '<span class="inc-unit inc-baht">บาท</span>';
}
function incomeSummary(myApps, allSessions) {
  const done = allSessions.filter(({ ws }) => ws.status !== "checked_in");
  const sum = list => list.reduce((total, { ws }) => total + Number(ws.amount || 0), 0);
  const jobPay = sum(done);
  const extra = done.reduce((total, { ws }) => total + (Number(ws.bonus) || 0) + (Number(ws.tip) || 0), 0);
  const paid = sum(done.filter(({ ws }) => ws.status === "paid"));
  const rows = [
    ["briefcase", "รายได้จากงาน", jobPay],
    ["fav", "โบนัส / ทิป", extra],
    ["wallet", "ได้รับเงินแล้ว", paid]
  ].map(([glyph, label, value], i) => '<li>' + icon(glyph) + '<span>' + label + '</span><strong class="t-number-pop-in" style="--t-i:' + (i + 1) + '">' + html(currency(value)) + '</strong></li>').join("");
  const jobRows = myApps.map((app, idx) => {
    const job = jobBy(app.job);
    const employer = job ? state.employers[job.employer] : null;
    const sessions = (app.workSessions || []).filter(ws => ws.status !== "checked_in");
    const amount = sessions.reduce((total, ws) => total + Number(ws.amount || 0), 0);
    const paidCount = sessions.filter(ws => ws.status === "paid").length;
    const state_ = !sessions.length ? ["none", "ยังไม่มีรอบทำงาน"]
      : paidCount === sessions.length ? ["paid", "ได้รับเงินแล้ว"]
      : paidCount ? ["part", "รับเงินบางส่วน"] : ["unpaid", "ยังไม่ได้รับเงิน"];
    return '<li class="inc-job"><div><strong>' + html(job?.title || "งานที่รับ") + '</strong><small>' + html(employer?.name || "") + '</small></div>' +
      '<span class="inc-state is-' + state_[0] + '">' + state_[1] + '</span><b class="t-number-pop-in" style="--t-i:' + (idx + 4) + '">' + html(currency(amount)) + '</b></li>';
  }).join("");
  return '<section class="inc-summary" aria-label="สรุปรายได้"><div class="inc-top">' +
    '<div class="inc-total"><span>รายได้รวม</span><strong class="t-number-pop-in" style="--t-i:0" aria-label="' + html(currency(jobPay + extra)) + '">' + bigMoney(jobPay + extra) + '</strong></div>' +
    '<ul class="inc-rows">' + rows + '</ul></div>' +
    '<div class="inc-list"><h2>' + icon("list") + 'งานที่รับ</h2>' +
    (jobRows ? '<ul>' + jobRows + '</ul>' : '<p class="helper">ยังไม่มีงานที่รับ เมื่อผู้จ้างรับเข้าทำงานแล้วจะแสดงที่นี่</p>') + '</div></section>';
}
function studentWork() {
  const myApps = studentApplications().filter(app => app.status === "accepted" || (app.status === "resigned" && (app.workSessions?.length || 0) > 0));
  const allSessions = myApps.flatMap(app => (app.workSessions || []).map(ws => ({ ws, app })));
  const sumByStatus = st => allSessions.filter(({ ws }) => ws.status === st).reduce((sum, { ws }) => sum + Number(ws.amount || 0), 0);

  return header("เวลาทำงานและรายได้","ถ่ายรูปเช็กอิน–เช็กเอาต์ และดูรายได้ทุกรอบ") +
    incomeSummary(myApps, allSessions) +
    (myApps.length ? myApps.map(app => {
      const job = jobBy(app.job);
      const employer = job ? state.employers[job.employer] : null;
      const s = shiftBy(job, app.shift);
      const shiftLabel = s ? time(s) + ' (' + hours(s).toLocaleString("th-TH",{maximumFractionDigits:1}) + ' ชม./วัน)' : "ตามตกลงกับผู้จ้าง";
      const sessions = app.workSessions || [];
      const activeSession = sessions.find(ws => ws.status === "checked_in");
      const isResigned = app.status === "resigned";

      let jobControls = "";
      if (isResigned) {
        jobControls = tag("แจ้งลาออกแล้ว (เก็บประวัติรายได้ครบ)", "bad");
      } else if (activeSession) {
        jobControls = '<button type="button" class="primary" data-action="photo-check-out" data-id="' + html(activeSession.id) + '"><img class="icon-3d-btn" src="img/icons-3d/camera-checkin.png" alt="">ถ่ายรูปเช็กเอาต์ (ออกงาน)</button>';
      } else {
        jobControls =
          '<button type="button" class="primary" data-action="photo-check-in" data-id="' + html(app.id) + '"><img class="icon-3d-btn" src="img/icons-3d/camera-checkin.png" alt="">ถ่ายรูปเช็กอินรอบใหม่ (เข้างาน)</button>' +
          button("แจ้งลาออก", "resign-job", "danger", app.id);
      }

      const sessionCardsHtml = sessions.length
        ? '<div class="work-session-list">' + sessions.map((ws, idx) => {
            const roundNo = sessions.length - idx;
            const hasSlip = validPhoto(ws.paymentProof);
            const photoThumbs =
              '<div class="work-session-photos">' +
                (validPhoto(ws.checkInPhotoUrl)
                  ? '<button type="button" class="work-photo-thumb" data-action="view-work-photo" data-id="' + html(ws.checkInPhotoUrl) + '"><img src="' + html(ws.checkInPhotoUrl) + '" alt="รูปเช็กอินรอบที่ ' + roundNo + '" loading="lazy"><span>เข้างาน: ' + html(formatSessionClock(ws.checkInAt)) + '</span></button>'
                  : '') +
                (validPhoto(ws.checkOutPhotoUrl)
                  ? '<button type="button" class="work-photo-thumb" data-action="view-work-photo" data-id="' + html(ws.checkOutPhotoUrl) + '"><img src="' + html(ws.checkOutPhotoUrl) + '" alt="รูปเช็กเอาต์รอบที่ ' + roundNo + '" loading="lazy"><span>ออกงาน: ' + html(formatSessionClock(ws.checkOutAt)) + '</span></button>'
                  : '') +
                (hasSlip
                  ? '<button type="button" class="work-photo-thumb work-slip-thumb" data-action="view-payment-slip" data-id="' + html(ws.paymentProof) + '" aria-label="ดูสลิปโอนเงินค่าจ้างรอบที่ ' + roundNo + '"><img src="' + html(ws.paymentProof) + '" alt="สลิปโอนเงินค่าจ้างรอบที่ ' + roundNo + '" loading="lazy"><span>สลิปโอนเงินค่าจ้าง</span></button>'
                  : '') +
              '</div>';

            return '<article class="work-session-item">' +
              '<div class="work-session-top"><strong>รอบที่ ' + roundNo + ' · เข้า ' + html(formatSessionClock(ws.checkInAt)) + (ws.checkOutAt ? ' → ออก ' + html(formatSessionClock(ws.checkOutAt)) : ' (กำลังทำงานอยู่)') + '</strong>' +
              badge(sessionStatusLabels[ws.status] || ["บันทึกแล้ว", ""]) + '</div>' +
              (ws.checkOutAt ? '<p class="helper">รวม ' + html(ws.hours) + ' ชม. · ยอดรอบนี้ <strong>' + html(currency(ws.amount)) + '</strong></p>' : '<p class="helper">เมื่อเลิกงานให้กดปุ่ม "ถ่ายรูปเช็กเอาต์" เพื่อสรุปชั่วโมงและส่งให้ผู้จ้างรับรอง</p>') +
              (ws.note ? '<p class="helper">หมายเหตุ: ' + html(ws.note) + '</p>' : '') +
              photoThumbs +
              (hasSlip ? '<div class="actions"><button type="button" class="secondary" data-action="view-payment-slip" data-id="' + html(ws.paymentProof) + '"><img class="icon-3d-btn" src="img/icons-3d/pay-wallet.png" alt="">ดูสลิปโอนเงิน</button></div>' : '') +
            '</article>';
          }).join("") + '</div>'
        : '<p class="helper">ยังไม่มีประวัติเช็กอิน กด "ถ่ายรูปเช็กอินรอบใหม่" เมื่อเริ่มงาน</p>';

      return '<section class="panel work-job-card">' +
        '<div class="work-job-header">' +
          '<div>' +
            headingRow((job?.title || "งานพาร์ตไทม์"), isResigned ? tag("ลาออกแล้ว","bad") : tag("กำลังทำงานอยู่","good")) +
            '<p class="helper">' + html(employer?.name || "") + ' · ' + html(shiftLabel) + ' · ' + html(job ? HappiUM2.formatJobPay(job, { currency }) : "") + '</p>' +
            (isResigned && app.resignReason ? '<p class="helper">เหตุผลการลาออก: ' + html(app.resignReason) + '</p>' : '') +
          '</div>' +
          '<div class="actions">' + jobControls + '</div>' +
        '</div>' +
        sessionCardsHtml +
        HappiUM4.renderShiftReviewsSummary(app, "student", { html }) +
        HappiUM4.renderReviewForm(app, "student", { html }) +
      '</section>';
    }).join("") : empty("ยังไม่มีงานที่กำลังทำอยู่","เมื่อผู้จ้างรับเข้าทำงานหรือคุณยืนยันข้อเสนอแล้ว ถ่ายรูปเช็กอิน–เช็กเอาต์ได้ที่นี่",navButton("ไปที่ใบสมัคร","applications","primary")));
}
const PROFILE_COVER_PRESETS = {
  orange: { label: "แสด มน. (เริ่มต้น)", css: "linear-gradient(135deg, #D95B0E 0%, #F58220 100%)" },
  blue: { label: "ฟ้าสดใส", css: "linear-gradient(135deg, #1A548A 0%, #4EA3E3 100%)" },
  sage: { label: "เขียวเสจ", css: "linear-gradient(135deg, #235A3E 0%, #4CA777 100%)" },
  purple: { label: "ม่วงดอกเสลา", css: "linear-gradient(135deg, #5B3A8A 0%, #A06CD5 100%)" }
};
const cameraBtnSvg = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M23 19a2 2 0 0 1-2 2H3a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h4l2-3h6l2 3h4a2 2 0 0 1 2 2z"/><circle cx="12" cy="13" r="4"/></svg>';
function getStudentCover(studentId) {
  try {
    const raw = localStorage.getItem("happiu:cover:" + String(studentId || ""));
    if (!raw) return { kind: "preset", value: "orange" };
    const parsed = JSON.parse(raw);
    if (parsed?.kind === "url" && validPhoto(parsed.value)) return parsed;
    if (parsed?.kind === "preset" && PROFILE_COVER_PRESETS[parsed.value]) return parsed;
  } catch {}
  return { kind: "preset", value: "orange" };
}
function saveStudentCover(studentId, cover) {
  try {
    localStorage.setItem("happiu:cover:" + String(studentId || ""), JSON.stringify(cover));
  } catch {}
}
function renderCoverInner(cover) {
  const hasPhoto = cover.kind === "url" && validPhoto(cover.value);
  const bgStyle = hasPhoto
    ? ""
    : ' style="background:' + (PROFILE_COVER_PRESETS[cover.value]?.css || PROFILE_COVER_PRESETS.orange.css) + '"';
  const imgHtml = hasPhoto
    ? '<img class="profile-cover-photo" src="' + html(cover.value) + '" alt="ภาพปกโปรไฟล์">'
    : '<svg class="profile-cover-wave" viewBox="0 0 400 136" preserveAspectRatio="none" aria-hidden="true"><path d="M160,136 C235,45 315,95 400,15 L400,136 Z" fill="#FFFFFF" opacity="0.14"/><path d="M250,136 C315,75 360,95 400,55 L400,136 Z" fill="#FFFFFF" opacity="0.12"/></svg>';
  return {
    bgStyle,
    hasPhotoClass: hasPhoto ? " has-photo" : "",
    innerHtml: imgHtml +
      '<button type="button" class="cover-cam-btn" data-action="open-cover-picker" aria-label="แก้ไขภาพปกโปรไฟล์" title="แก้ไขภาพปกโปรไฟล์">' +
        cameraBtnSvg +
      '</button>'
  };
}
function profileForm() {
  if (!state.signedIn) return login();
  const p = currentStudent();
  const work = confirmedWork();
  const myApps = studentApplications();
  const mySessions = myApps.flatMap(a => a.workSessions || []);
  const approvedSessions = mySessions.filter(ws => ["approved","paid"].includes(ws.status));
  const totalHours = approvedSessions.reduce((sum, ws) => sum + Number(ws.hours || 0), 0);
  const paid = mySessions.filter(ws => ws.status === "paid").reduce((sum, ws) => sum + Number(ws.amount || 0), 0);
  const skillList = Array.isArray(p.skills) ? p.skills : String(p.skills || "").split(/[,、\n]+/).map(s => s.trim()).filter(Boolean);
  const interestList = Array.isArray(p.interests) ? p.interests.filter(Boolean) : [];
  const confirmedJobCount = new Set(work.map(({job}) => job.id)).size;

  const completion = [p.nick, p.intro, skillList.length, interestList.length, p.availability, p.experience, p.photo];
  const pct = Math.round(completion.filter(Boolean).length / completion.length * 100);
  const myTutorCount = state.tutors.filter(t => t.owner === state.studentId).length;
  const classCount = Array.isArray(p.schedule) ? p.schedule.length : 0;
  const reportCount = studentReportsList().length;

  const hasNick = p.nick && p.nick.trim() && p.nick.trim() !== String(p.name || "").trim();
  const sideInfoRows = [
    hasNick ? ["ชื่อเล่น", p.nick] : null,
    ["คณะ", p.faculty],
    ["อีเมล", p.contact],
    ["เวลาที่สะดวก", p.availability || "ยังไม่ระบุ"]
  ].filter(Boolean).map(([k, v]) =>
    '<div class="ed-info-row"><span>' + html(k) + '</span><strong>' + html(v || "—") + '</strong></div>'
  ).join("");

  const skillsHtml = (skillList.length || interestList.length)
    ? '<div class="ed-skill-tags">' +
        skillList.map(s => '<span class="ed-skill-chip">' + html(s) + '</span>').join("") +
        interestList.map(i => '<span class="ed-interest-chip">' + html(i) + '</span>').join("") +
      '</div>'
    : '<p class="ed-empty-note">ยังไม่ได้เพิ่มทักษะ — กด "แก้ไขข้อมูลและรูป" เพื่อเพิ่มทักษะให้ระบบแนะนำงานตรงใจขึ้น</p>';

  // Build verified Work & Grow timeline from accepted/resigned applications + experience
  const workApps = myApps.filter(a => a.status === "accepted" || a.status === "resigned").slice().reverse();
  const timelineItems = workApps.map(app => {
    const job = jobBy(app.job);
    const emp = job ? state.employers[job.employer] : null;
    const sessions = Array.isArray(app.workSessions) ? app.workSessions : [];
    const appHrs = sessions.filter(s => s.status === "approved" || s.status === "paid").reduce((sum, s) => sum + Number(s.hours || 0), 0);
    const appPaid = sessions.filter(s => s.status === "paid").reduce((sum, s) => sum + Number(s.amount || 0), 0);
    const rev = app.employerReview;
    const ratingVal = rev ? Math.max(0, Math.min(5, Math.round(Number(rev.rating) || 0))) : 0;
    const rightBadge = rev
      ? '<span class="ed-stars" aria-label="คะแนน ' + ratingVal + ' จาก 5 ดาว">' + "★".repeat(ratingVal) + "☆".repeat(5 - ratingVal) + '</span>'
      : '<span class="ed-status-pill' + (app.status === "accepted" ? ' is-active' : '') + '">' + (app.status === "accepted" ? "กำลังทำงานอยู่" : "จบงานแล้ว") + '</span>';
    const subParts = [
      app.status === "accepted" ? "กำลังทำงานอยู่" : "เสร็จสิ้น",
      "รับรองแล้ว " + appHrs.toLocaleString("th-TH", { maximumFractionDigits: 1 }) + " ชม.",
      appPaid > 0 ? ("จ่ายแล้ว " + currency(appPaid)) : ""
    ].filter(Boolean).join(" · ");
    return '<div class="ed-tl-item">' +
      '<div class="ed-tl-head"><strong>' + html(job?.title || "งานพาร์ตไทม์") + (emp?.name ? " — " + html(emp.name) : "") + '</strong>' + rightBadge + '</div>' +
      '<div class="ed-tl-sub">' + html(subParts) + '</div>' +
      (rev?.comment ? '<div class="ed-tl-note">“' + html(rev.comment) + '”</div>' : '') +
    '</div>';
  });

  if (p.experience && String(p.experience).trim()) {
    timelineItems.push(
      '<div class="ed-tl-item is-exp">' +
        '<div class="ed-tl-head"><strong>ประสบการณ์และกิจกรรมเพิ่มเติม</strong></div>' +
        '<div class="ed-tl-sub">ข้อมูลประสบการณ์ส่วนตัวของนิสิต</div>' +
        '<div class="ed-tl-note">' + html(p.experience) + '</div>' +
      '</div>'
    );
  }

  const timelineHtml = timelineItems.length
    ? '<div class="ed-timeline">' + timelineItems.join("") + '</div>'
    : '<p class="ed-empty-note">ยังไม่มีประวัติการทำงานที่รับรองในระบบ — เมื่อทำงานและได้รับการรับรองชั่วโมง ผลงานและคำชมจากผู้จ้างจะแสดงที่นี่อัตโนมัติ</p>';

  const totalSkillTags = skillList.length + interestList.length;
  const skillPreviewText = totalSkillTags
    ? [...skillList, ...interestList].slice(0, 3).join(", ") + (totalSkillTags > 3 ? "..." : "")
    : "ยังไม่ได้เพิ่มทักษะ";
  const chevSvg = '<svg class="fb-acc-chev" viewBox="0 0 24 24" aria-hidden="true"><polyline points="6 9 12 15 18 9"/></svg>';
  const coverState = getStudentCover(state.studentId);
  const coverView = renderCoverInner(coverState);
  const avatarCamBtn = '<button type="button" class="avatar-cam-btn" data-action="quick-avatar-pick" aria-label="เปลี่ยนรูปโปรไฟล์" title="เปลี่ยนรูปโปรไฟล์">' + cameraBtnSvg + '</button>';
  const hiddenInputsHtml =
    '<input type="file" data-quick-cover-file accept="image/png,image/jpeg,image/webp" hidden>' +
    '<input type="file" data-quick-avatar-file accept="image/png,image/jpeg,image/webp" hidden>';
  const fbMobileHtml =
    '<div class="mob-fb-profile">' +
      '<section class="fb-card" aria-label="ข้อมูลโปรไฟล์นิสิต">' +
        '<div class="fb-cover' + coverView.hasPhotoClass + '"' + coverView.bgStyle + '>' +
          coverView.innerHtml +
        '</div>' +
        '<div class="fb-head-body">' +
          '<div class="fb-avatar-row">' +
            '<div class="fb-avatar-box">' +
              '<div class="fb-avatar">' + studentAvatar(p, "รูปโปรไฟล์ของ " + p.name) + '</div>' +
              avatarCamBtn +
            '</div>' +
            '<div class="fb-name-col">' +
              '<h2>' + html(p.name) + '</h2>' +
              '<p>' + (hasNick ? html(p.nick) + ' · ' : '') + html(p.major || "นิสิต มน.") + ' ปี ' + html(p.year) + ' · ' + html(p.code) + '</p>' +
            '</div>' +
          '</div>' +
          '<div class="fb-cta-row">' +
            button("แก้ไขโปรไฟล์", "open-profile-edit", "fb-btn fb-btn-primary") +
            navButton("ตารางเรียน", "schedule", "fb-btn fb-btn-soft") +
          '</div>' +
          '<div class="fb-stats">' +
            '<div><strong>' + confirmedJobCount + ' งาน</strong><span>งานที่รับรอง</span></div>' +
            '<div><strong>' + totalHours.toLocaleString("th-TH", { maximumFractionDigits: 1 }) + ' ชม.</strong><span>ชั่วโมงสะสม</span></div>' +
            '<div><strong>' + currency(paid) + '</strong><span>รายได้ที่จ่ายแล้ว</span></div>' +
          '</div>' +
          '<div class="fb-details">' +
            '<div class="fb-detail-line">' +
              '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M22 10v6M2 10l10-5 10 5-10 5z"/><path d="M6 12v5c3 3 9 3 12 0v-5"/></svg>' +
              '<span>เรียนที่ <strong>' + html(p.faculty || "มหาวิทยาลัยนเรศวร") + '</strong></span>' +
            '</div>' +
            '<div class="fb-detail-line">' +
              '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="10"/><polyline points="12 6 12 12 16 14"/></svg>' +
              '<span>เวลาสะดวก <strong>' + html(p.availability || "ยังไม่ระบุ") + '</strong></span>' +
            '</div>' +
            '<div class="fb-detail-line">' +
              '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 4h16c1.1 0 2 .9 2 2v12c0 1.1-.9 2-2 2H4c-1.1 0-2-.9-2-2V6c0-1.1.9-2 2-2z"/><polyline points="22,6 12,13 2,6"/></svg>' +
              '<span>อีเมล <strong>' + html(p.contact || "—") + '</strong></span>' +
            '</div>' +
          '</div>' +
          '<div class="fb-meter">' +
            '<div class="fb-meter-top"><span>ความครบของโปรไฟล์</span><b>' + pct + '%</b></div>' +
            '<div class="fb-meter-track" aria-hidden="true"><i style="width:' + pct + '%"></i></div>' +
          '</div>' +
        '</div>' +
      '</section>' +
      '<div class="fb-section-label">รายละเอียดพอร์ตโฟลิโอ (แตะเพื่อขยายดู)</div>' +
      '<details class="fb-acc">' +
        '<summary>' +
          '<span class="fb-acc-ic ic-orange" aria-hidden="true">' + icon("person") + '</span>' +
          '<span class="fb-acc-text"><strong>เกี่ยวกับฉัน</strong><small>' + (p.intro && String(p.intro).trim() ? html(String(p.intro).trim().slice(0, 46)) : 'แนะนำตัวและจุดเด่นสำหรับผู้จ้าง') + '</small></span>' +
          chevSvg +
        '</summary>' +
        '<div class="fb-acc-body">' +
          (p.intro && String(p.intro).trim()
            ? '<p class="ed-bio-quote">' + html(p.intro) + '</p>'
            : '<p class="ed-empty-note">ยังไม่ได้เขียนแนะนำตัว — กด "แก้ไขโปรไฟล์" ด้านบนเพื่อเล่าจุดเด่นให้ผู้จ้างรู้จักคุณมากขึ้น</p>') +
        '</div>' +
      '</details>' +
      '<details class="fb-acc">' +
        '<summary>' +
          '<span class="fb-acc-ic ic-amber" aria-hidden="true">' + icon("check") + '</span>' +
          '<span class="fb-acc-text"><strong>ทักษะและความถนัด</strong><small>' + html(skillPreviewText) + '</small></span>' +
          '<span class="fb-acc-badge">' + (totalSkillTags ? (totalSkillTags + ' รายการ') : 'ยังไม่ระบุ') + '</span>' +
          chevSvg +
        '</summary>' +
        '<div class="fb-acc-body">' + skillsHtml + '</div>' +
      '</details>' +
      '<details class="fb-acc" id="mobile-portfolio-acc">' +
        '<summary>' +
          '<span class="fb-acc-ic ic-green" aria-hidden="true">' + icon("briefcase") + '</span>' +
          '<span class="fb-acc-text"><strong>ประวัติงาน &amp; รีวิวจากผู้จ้าง</strong><small>พอร์ตโฟลิโอ Work &amp; Grow</small></span>' +
          '<span class="fb-acc-badge">' + workApps.length + ' งาน</span>' +
          chevSvg +
        '</summary>' +
        '<div class="fb-acc-body">' + timelineHtml + '</div>' +
      '</details>' +
      '<details class="fb-acc">' +
        '<summary>' +
          '<span class="fb-acc-ic ic-blue" aria-hidden="true">' + icon("calendar") + '</span>' +
          '<span class="fb-acc-text"><strong>กิจกรรมและทางลัด</strong><small>ประกาศติว · ตารางเรียน · เรื่องที่แจ้ง</small></span>' +
          chevSvg +
        '</summary>' +
        '<div class="fb-acc-body">' +
          '<div class="fb-shortcut-list">' +
            '<button type="button" class="fb-shortcut-btn" data-route="tutors"><span>ประกาศติวของฉัน</span><em>' + myTutorCount + ' ประกาศ</em></button>' +
            '<button type="button" class="fb-shortcut-btn" data-route="schedule"><span>ตารางเรียนและงาน</span><em>' + classCount + ' วิชา</em></button>' +
            '<button type="button" class="fb-shortcut-btn" data-route="reports"><span>ติดตามเรื่องที่แจ้ง</span><em>' + reportCount + ' เรื่อง</em></button>' +
          '</div>' +
        '</div>' +
      '</details>' +
    '</div>';

  const sidebarHtml =
    '<aside class="ed-sidebar" aria-label="บัตรพอร์ตโฟลิโอนิสิต">' +
      '<div class="ed-id-top' + coverView.hasPhotoClass + '"' + coverView.bgStyle + '>' +
        coverView.innerHtml +
      '</div>' +
      '<div class="ed-avatar-box">' +
        '<div class="ed-avatar-wrap">' + studentAvatar(p, "รูปโปรไฟล์ของ " + p.name) + '</div>' +
        avatarCamBtn +
      '</div>' +
      '<div class="ed-side-body">' +
        '<div class="ed-name-block">' +
          '<h1>' + html(p.name) + '</h1>' +
          '<p class="nu-id-sub">' + html(p.major || "นิสิต มน.") + ' · ชั้นปีที่ ' + html(p.year) + ' · ' + html(p.code) + '</p>' +
        '</div>' +
        '<div class="ed-info-rows">' +
          sideInfoRows +
          '<div class="ed-info-row"><span>โปรไฟล์ครบ</span><strong class="ed-pct-val">' + pct + '%</strong></div>' +
        '</div>' +
        '<div class="ed-side-meter" aria-hidden="true"><i style="width:' + pct + '%"></i></div>' +
        '<div class="ed-side-actions">' +
          button("แก้ไขข้อมูลและรูป", "open-profile-edit", "primary") +
          navButton("ดูตารางเรียนและงาน", "schedule", "secondary") +
          navButton("ติดตามเรื่องที่แจ้ง", "reports", "secondary") +
        '</div>' +
      '</div>' +
    '</aside>';

  const mainColHtml =
    '<div class="ed-main-col">' +
      '<section class="ed-main" aria-label="พอร์ตโฟลิโอนิสิต">' +
        '<div class="ed-stat-strip">' +
          '<div><strong>' + confirmedJobCount + ' งาน</strong><span>งานที่ผู้จ้างรับรอง</span></div>' +
          '<div><strong>' + totalHours.toLocaleString("th-TH", { maximumFractionDigits: 1 }) + ' ชม.</strong><span>ชั่วโมงทำงานสะสม</span></div>' +
          '<div><strong>' + currency(paid) + '</strong><span>รายได้ที่จ่ายแล้ว</span></div>' +
        '</div>' +
        '<div class="ed-sec">' +
          '<h2 class="ed-sec-title">เกี่ยวกับฉัน</h2>' +
          (p.intro && String(p.intro).trim()
            ? '<p class="ed-bio-quote">' + html(p.intro) + '</p>'
            : '<p class="ed-empty-note">ยังไม่ได้เขียนแนะนำตัว — กด "แก้ไขข้อมูลและรูป" เพื่อเล่าจุดเด่นให้ผู้จ้างรู้จักคุณมากขึ้น</p>') +
        '</div>' +
        '<div class="ed-sec">' +
          '<h2 class="ed-sec-title">ทักษะและความถนัด</h2>' +
          skillsHtml +
        '</div>' +
        '<div class="ed-sec" id="profile-portfolio-timeline">' +
          '<h2 class="ed-sec-title">ประวัติงาน &amp; รีวิวจากผู้จ้าง (Work &amp; Grow)</h2>' +
          timelineHtml +
        '</div>' +
      '</section>' +
      '<details class="profile-section panel ed-edit-details"' + (selected.returnTo ? ' open' : '') + '><summary>' + icon("person") +
      '<span><strong>แก้ไขโปรไฟล์และอัปโหลดรูปจริง</strong><small>อัปโหลดรูปจริงเพื่อให้ผู้จ้างเห็น ทักษะ ประเภทงานที่สนใจ และประสบการณ์</small></span></summary>' +
        form("student-profile",
          field("ชื่อเล่น","nick",p.nick,"text","maxlength=30") +
          HappiUFaculties.renderFacultyMajorFields({
            facultyValue: p.faculty,
            majorValue: p.major,
            facultyLabel: "คณะ (พิมพ์ค้นหาหรือเลือก)",
            majorLabel: "สาขาวิชา (พิมพ์ค้นหาหรือเลือก)"
          }) +
          area("แนะนำตัว","intro",p.intro,false) +
          skillPicker("ทักษะที่ทำได้","skills",p.skills) +
          availabilityField(p.availability) +
          HappiUM1.renderInterestsField(p, { html }) +
          area("ประสบการณ์","experience",p.experience,false) +
          '<label class="field">รูปโปรไฟล์จริง (แสดงให้ผู้จ้างเห็นตอนสมัครงาน)<input type="file" name="photo" accept="image/png,image/jpeg,image/webp"><small>รองรับไฟล์ JPG, PNG หรือ WebP ขนาดไม่เกิน 5 MB (บันทึกลงเซิร์ฟเวอร์จริง)</small></label>' +
          (p.photo ? '<label class="share-option"><input type="checkbox" name="remove-photo"> นำรูปปัจจุบันออก</label>' : ""),"บันทึกโปรไฟล์") +
      '</details>' +
      '<div class="ed-account-footer">' +
        '<div class="profile-links">' + button("ออกจากระบบ","sign-out","text-button") + '</div>' +
        '<button type="button" class="fb-logout-btn" data-action="sign-out">ออกจากระบบ</button>' +
        deleteAccountSection() +
      '</div>' +
    '</div>';

  return '<div class="ed-profile-layout">' + hiddenInputsHtml + fbMobileHtml + sidebarHtml + mainColHtml + '</div>';
}
function dashBars(rows) {
  const maxVal = Math.max(1, ...rows.map(r => r.value));
  return '<ul class="dash-bar-list">' + rows.map(r => {
    const pct = Math.round((r.value / maxVal) * 100);
    return '<li class="dash-bar-row">' +
      '<div class="dash-bar-meta"><span>' + html(r.label) + '</span><strong>' + html(r.display ?? r.value) + '</strong></div>' +
      '<div class="dash-bar-track" aria-hidden="true"><span class="dash-bar-fill' + (r.tone ? ' is-' + r.tone : '') + '" style="width:' + pct + '%"></span></div>' +
    '</li>';
  }).join("") + '</ul>';
}

function employerOverview(applications, jobs) {
  const totals = {review:0,interview:0,training:0,hired:0,closed:0};
  const allSessions = [];
  for (const app of applications) {
    const closed = ["declined","withdrawn","offer_declined"].includes(app.status);
    totals[closed ? "closed" : hiringStage(app)] += 1;
    if (Array.isArray(app.workSessions)) allSessions.push(...app.workSessions);
  }
  const pendingSessions = allSessions.filter(ws => ws.status === "pending_approval").length;
  const approvedSessions = allSessions.filter(ws => ws.status === "approved");
  const paidSessions = allSessions.filter(ws => ws.status === "paid");
  const unpaidAmount = approvedSessions.reduce((sum, ws) => sum + Number(ws.amount || 0), 0);
  const paidAmount = paidSessions.reduce((sum, ws) => sum + Number(ws.amount || 0), 0);
  const totalHours = [...approvedSessions, ...paidSessions].reduce((sum, ws) => sum + Number(ws.hours || 0), 0);
  const applicants = new Set(applications.map(app => app.student)).size;
  const liveJobs = jobs.filter(active).length;
  const reviewJobs = jobs.filter(job => job.status === "review").length;

  const actionQueue =
    '<section class="dash-queue-grid" aria-label="งานที่ต้องจัดการตอนนี้">' +
      '<button type="button" class="dash-queue-card' + (totals.review ? ' is-attention' : '') + '" data-route="applications">' +
        '<span class="dash-queue-label">ผู้สมัครรอพิจารณา</span>' +
        '<strong>' + html(totals.review) + ' <small>รายการ</small></strong>' +
        '<span class="dash-queue-cta">' + (totals.review ? 'ไปดูรายชื่อผู้สมัคร →' : 'ตรวจครบแล้ว') + '</span>' +
      '</button>' +
      '<button type="button" class="dash-queue-card' + (pendingSessions ? ' is-attention' : '') + '" data-route="work">' +
        '<span class="dash-queue-label">ชั่วโมงรอรับรอง</span>' +
        '<strong>' + html(pendingSessions) + ' <small>รอบ</small></strong>' +
        '<span class="dash-queue-cta">' + (pendingSessions ? 'ไปตรวจรูปเช็กอิน →' : 'ไม่มีรอบค้าง') + '</span>' +
      '</button>' +
      '<button type="button" class="dash-queue-card' + (unpaidAmount > 0 ? ' is-attention' : '') + '" data-route="work">' +
        '<span class="dash-queue-label">ยอดรอจ่ายค่าจ้าง</span>' +
        '<strong>' + html(currency(unpaidAmount)) + '</strong>' +
        '<span class="dash-queue-cta">' + (unpaidAmount > 0 ? 'ไปบันทึกการจ่าย →' : 'จ่ายครบทุกรอบแล้ว') + '</span>' +
      '</button>' +
    '</section>';

  const stageRows = [
    { label: "รอพิจารณา", value: totals.review, tone: "orange" },
    { label: "นัดสัมภาษณ์", value: totals.interview, tone: "info" },
    { label: "ทดลองงาน", value: totals.training, tone: "info" },
    { label: "รับเข้าทำงาน", value: totals.hired, tone: "good" },
    { label: "ปิดใบสมัคร", value: totals.closed, tone: "muted" }
  ];

  const summaryGrid =
    '<div class="dash-charts-grid">' +
      '<section class="panel dash-card" aria-labelledby="employer-overview-title">' +
        '<div class="dash-card-head"><h2 id="employer-overview-title">ภาพรวมผู้สมัคร</h2><span class="dash-card-sub">' + html(applicants) + ' คน · ' + html(applications.length) + ' ใบสมัคร</span></div>' +
        dashBars(stageRows) +
      '</section>' +
      '<section class="panel dash-card" aria-labelledby="employer-pay-title">' +
        '<div class="dash-card-head"><h2 id="employer-pay-title">สรุปประกาศและค่าจ้าง</h2><span class="dash-card-sub">เปิดรับ ' + html(liveJobs) + '/' + html(jobs.length) + ' งาน</span></div>' +
        '<div class="dash-mini-kpis">' +
          '<div><span>จ่ายค่าจ้างแล้ว</span><strong>' + html(currency(paidAmount)) + '</strong></div>' +
          '<div><span>ชั่วโมงที่รับรอง</span><strong>' + html(totalHours.toLocaleString("th-TH", { maximumFractionDigits: 1 })) + ' ชม.</strong></div>' +
          '<div><span>ประกาศรอตรวจ</span><strong>' + html(reviewJobs) + ' งาน</strong></div>' +
          '<div><span>เปิดรับอยู่</span><strong>' + html(liveJobs) + ' งาน</strong></div>' +
        '</div>' +
      '</section>' +
    '</div>';

  return actionQueue + summaryGrid;
}

function employerHome() {
  const jobs = state.jobs.filter(job => job.employer === employerId);
  const applications = state.applications.filter(ownsApplication);
  const applicantsByJob = new Map();
  for (const app of applications) {
    if (!applicantsByJob.has(app.job)) applicantsByJob.set(app.job,new Set());
    applicantsByJob.get(app.job).add(app.student);
  }
  return header("ประกาศของฉัน","จัดการประกาศ ดูผู้สมัคร และสรุปยอดค่าจ้าง · " + (state.employers[employerId]?.name || "")) +
    employerOverview(applications, jobs) +
    '<div class="workspace-tools">' + button("สร้างประกาศใหม่","edit-job","primary") + navButton("เปิดห้องแชท","chat","secondary") + '</div>' +
    (state.employers[employerId].status !== "verified" ?
      panel(callout(state.employers[employerId].reason || "ร้านอยู่ระหว่างการรับรอง คุณเตรียมฉบับร่างไว้ก่อนได้","wait") +
        navButton("ดูข้อมูลและเอกสารรับรองร้าน","profile","secondary")) : "") +
    '<div class="section-head"><h2>รายการประกาศ (' + jobs.length + ')</h2></div>' +
    jobs.map(job => row(headingRow(job.title,badge(jobStates[job.status])) +
      '<p>' + html(state.employers[job.employer].name) + ' · ' + job.shifts.length + ' ช่วงเวลาทำงาน · ' + html(HappiUM2.formatJobPay(job, { currency })) + '</p>' +
      '<p class="job-applicant-count">ผู้สมัคร ' + (applicantsByJob.get(job.id)?.size || 0) + ' คน</p>' +
      (job.reason ? '<p class="approval-note">' + html(job.reason) + '</p>' : ''),
      button("ดูผู้สมัคร","job-applicants","secondary",job.id) + (job.status === "edits" ? button("แก้ตามข้อเสนอแนะ","edit-job","primary",job.id) : ["draft","rejected"].includes(job.status) ? button("แก้ประกาศ","edit-job","secondary",job.id) + button("ส่งตรวจ","submit-job","primary",job.id) : ""))).join("");
}
function revisionData(job) {
  const keys = ["title","kind","category","location","payType","rate","distance","description","skills","requiredSkills","requiredMajor","deadline","doc"];
  const values = keys.map(key => String(job[key] ?? (key === "payType" ? "hourly" : "")).trim());
  values.push(job.shifts.map(({day,start,end,capacity}) => [day,start,end,Number(capacity)]));
  return JSON.stringify(values);
}
function editor() {
  const job = jobBy(selected.job);
  const categoryOptions = Array.from(new Set([...HappiUM1.JOB_CATEGORIES, ...(job?.category ? [job.category] : [])]));
  const majors = [...new Set([...Object.values(state.students).map(student => student.major),job?.requiredMajor].filter(Boolean))];
  return header(job ? "แก้ประกาศ" : "สร้างประกาศ") + '<div class="guided-layout">' +
    '<section class="panel guided-main"><h2>' + icon("list") + 'รายละเอียดประกาศ</h2>' +
    form("job-editor",
    '<div class="field-grid">' +
    '<input type="hidden" name="employer" value="' + html(job?.employer || employerId) + '"><p class="field">ผู้จ้าง<strong>' + html(state.employers[job?.employer || employerId].name) + '</strong></p>'  +
    field("ชื่องาน","title",job?.title,"text","required maxlength=80") +
    selectField("ประเภทงาน","kind",Object.entries(groups),job?.kind || state.employers[employerId]?.type) +
    field("หมวดงาน","category",job?.category || "","text",'list="job-category-list" required maxlength=60') +
    (job?.reason ? callout("ข้อเสนอแนะจากมหาวิทยาลัย: " + job.reason,"wait") : "") +
    field("สถานที่หรือจุดนัดพบ (งานออนไลน์ระบุช่องทาง)","location",job?.location,"text","required maxlength=85") +
    selectField("สาขาที่รับ","requiredMajor",[["","ทุกสาขา"],...majors.map(major => [major,major])],job?.requiredMajor || "") +
    field("ระยะทางจาก มน. (กม.)","distance",job?.distance ?? 0,"number","required min=0 max=99 step=0.1") +
    field("วันปิดรับ","deadline",job?.deadline || "30 พ.ย. 2569","text","required maxlength=35") +
    selectField("เอกสารประกอบ","doc",[["no","ใช้โปรไฟล์"],["yes","ต้องแนบเอกสาร"]],job?.doc ? "yes" : "no") +
    HappiUM2.renderPayTypeField(job, { html }) +
    '</div>' +
    '<datalist id="job-category-list">' + categoryOptions.map(c => '<option value="' + html(c) + '"></option>').join("") + '</datalist>' +
    skillPicker("ทักษะจำเป็น","requiredSkills",job?.requiredSkills,"เลือกเฉพาะทักษะที่ต้องใช้ตั้งแต่เริ่มงาน") +
    skillPicker("ทักษะเสริม","skills",job?.skills,"เลือกทักษะที่มีแล้วได้เปรียบ") +
    HappiUM2.renderMultiShiftSection(job?.shifts, { html }) +
    area("หน้าที่", "description",job?.description),"บันทึกฉบับร่าง") + '</section>' +
    '<aside class="panel guided-summary"><h2>' + icon("info") + 'หลังบันทึก</h2><ol class="editor-steps">' +
    '<li>' + icon("list") + '<div><strong>ตรวจฉบับร่าง</strong><small>กลับมาแก้ไขได้จากหน้า «ประกาศของฉัน»</small></div></li>' +
    '<li>' + icon("check") + '<div><strong>ส่งตรวจเมื่อพร้อม</strong><small>ประกาศจะแสดงในหน้าหางานเมื่อเจ้าหน้าที่อนุมัติ</small></div></li>' +
    '</ol></aside></div>';
}
function employerSelector(label = "สลับบัญชีผู้จ้าง") {
  return '<div class="employer-switch employer-brand-row">' + employerEmblemHtml(employerId) + '<div style="flex:1;min-width:0">' + selectField(label,"demo-employer",
    Object.entries(state.employers).map(([id,employer])=>[id,employer.name]),employerId) + '</div></div>';
}
function canOffer(app) {
  return ownsApplication(app) && (app.status === "pending" || app.status === "offered") && active(jobBy(app.job));
}
function offerableShifts(app) {
  const job = jobBy(app.job), student = state.students[app.student];
  return job.shifts.filter(shift => !classConflictFor(student,shift) && available(job,shift,app.id)>0);
}
function employerApps() {
  const jobFilter = jobBy(selected.job);
  const list = state.applications.filter(app => ownsApplication(app) && (!jobFilter || app.job === jobFilter.id));
  const byJob = new Map();
  for (const app of list) {
    if (!byJob.has(app.job)) byJob.set(app.job,[]);
    byJob.get(app.job).push(app);
  }
  return header("ผู้สมัครตามประกาศ","อัปเดตสถานะการสมัคร คุยกับนิสิต และส่งข้อเสนอเวลาทำงาน · " + (state.employers[employerId]?.name || "")) +
    '<div class="workspace-tools">' + navButton("ไปที่หน้าแชท","chat","secondary") + '</div>' +
    (jobFilter ? panel(headingRow(jobFilter.title,navButton("ดูทุกประกาศ","applications","text-button"))) : "") +
    (list.length ? [...byJob].map(([id,items]) => {
      const job=jobBy(id);
      return '<div class="section-head"><h2>' + html(job.title) + '</h2><span>' + items.length + ' ใบสมัคร</span></div>' +
        items.map(app => {
          const shift = shiftBy(job,app.shift);
          const open = offerableShifts(app);
          const applicantStudent = state.students[app.student];
          const matchHtml = applicantStudent
            ? HappiUM1.renderEmployerApplicantMatch(applicantStudent, job, state, { available, classConflict: classConflictFor, hours, html })
            : "";
          const shiftLine = shift ? "เวลาทำงาน: " + time(shift)
            : app.status === "withdrawn" ? "นิสิตถอนใบสมัครแล้ว"
            : app.status === "resigned" ? "นิสิตแจ้งลาออกแล้ว" + (app.resignReason ? " (" + app.resignReason + ")" : "")
            : app.status === "offer_declined" ? "นิสิตปฏิเสธข้อเสนอเวลาทำงานแล้ว"
            : app.status === "declined" ? "แจ้งผลไม่ผ่านแล้ว"
            : "รอตกลงเวลาทำงานกับนิสิต";
          const controls = hiringButton(app) + button("เปิดแชท","chat","secondary",app.id) +
            (app.status === "pending" ? button("ส่งข้อเสนอเวลาทำงาน","review-offer","secondary",app.id) +
              button("แจ้งไม่ผ่าน","decline","danger",app.id) : "");
          return '<article class="panel employer-applicant-card">' +
            '<div>' +
              headingRow(applicantName(app),hiringBadge(app)) + hiringDetails(app) +
              matchHtml +
              applicationProfileDetails(app.profile) +
              (app.status === "accepted" && applicantStudent?.contact
                ? '<p><strong>ติดต่อนิสิต:</strong> ' + html(applicantStudent.contact) + '</p>'
                : '<p class="helper">ข้อมูลติดต่อ: ปลดล็อกหลังตกลงจ้าง</p>') +
              '<p>' + html(shiftLine) + '</p>' +
              (!HappiUM3.isApplicationClosed(app.status) && app.status !== "accepted"
                ? '<p class="helper">' + html(open.length ? "เทียบจากตารางเรียน · ช่วงที่ไม่ชนเรียน: " + open.map(time).join(" / ") : "ยังไม่มีเวลาทำงานว่างที่ตรงกับตารางเรียน") + '</p>'
                : '') +
              (app.doc ? '<p>เอกสาร ' + html(app.doc) + '</p>' : '') +
            '</div>' +
            '<div class="employer-applicant-card-footer">' + controls + '</div>' +
          '</article>';
        }).join("");
    }).join("") : empty("ยังไม่มีผู้สมัคร","ใบสมัครจะปรากฏเมื่อมีนิสิตสมัครประกาศของร้านคุณ"));
}
const chatTimeFormat = new Intl.DateTimeFormat("th-TH", {hour:"2-digit", minute:"2-digit"});
const chatGlyph = '<span class="icon" aria-hidden="true"><svg viewBox="0 0 24 24"><path d="M20 11.5a7.8 7.8 0 0 1-8 7.6H5l1.3-3.6A7 7 0 0 1 4 11.5a8 8 0 0 1 16 0Z"/><path d="M8.5 11.5h7"/></svg></span>';

function chatContact(app) {
  if (role === "employer") {
    return { name:applicantName(app), photo:validPhoto(app.profile?.photo) ? app.profile.photo : (validPhoto(state.students[app.student]?.photo) ? state.students[app.student].photo : ""), glyph:"person" };
  }
  const id = jobBy(app.job).employer;
  const employer = state.employers[id];
  const artKind = employerArtKind(id);
  return { name:employer.name, photo:jobArt[artKind], artKind, glyph:employer.type === "campus" ? "campus" : "briefcase" };
}

function chatAvatar(contact) {
  return '<span class="chat-avatar" data-art="' + (contact.artKind || "") + '">' +
    (contact.photo ? '<img src="' + html(contact.photo) + '" alt="">' : icon(contact.glyph)) + '</span>';
}

function chatRooms(current) {
  // Deduplicate rooms by peer thread (student::employer) so applying twice NEVER shows duplicate chat rooms!
  const byThread = new Map();
  const eligible = state.applications.filter(canChat).slice().reverse().sort((a,b) =>
    (Date.parse(b.messages?.at(-1)?.at) || 0) - (Date.parse(a.messages?.at(-1)?.at) || 0));
  for (const app of eligible) {
    const empId = app.employer || jobBy(app.job)?.employer || "";
    const threadKey = app.student + "::" + empId;
    if (!byThread.has(threadKey) || app.id === current?.id) {
      byThread.set(threadKey, app);
    }
  }
  const rooms = [...byThread.values()];
  return rooms.map(app => {
    const peer = chatContact(app);
    const last = app.messages?.at(-1);
    const preview = last ? (last.from === role ? "คุณ: " : "") + (last.text || (last.photo ? "ส่งรูปภาพ" : "")) : "ยังไม่มีข้อความ";
    const statusText = last && last.from === role ? (last.status === "sending" ? "กำลังส่ง..." : "อ่านแล้ว") : "";
    const roomKey = app.student + "::" + (app.employer || jobBy(app.job)?.employer || "");
    const unread = Boolean(last && last.from !== role && (Date.parse(last.at) || 0) > (Date.parse(state.chatReads?.[roomKey] || "") || 0));
    const isCurrent = current && (current.id === app.id || ((current.employer || jobBy(current.job)?.employer) === (app.employer || jobBy(app.job)?.employer) && current.student === app.student));
    return '<button type="button" class="chat-room' + (unread ? ' is-unread' : '') + '" data-action="chat" data-id="' + html(app.id) +
      '" data-room-search="' + html(String(peer.name || "").toLowerCase()) + '"' + (isCurrent ? ' aria-current="true"' : '') +
      '>' + chatAvatar(peer) + '<span class="chat-room-copy"><strong>' + html(peer.name) +
      '</strong><span class="chat-room-meta-row"><small class="chat-room-preview">' + html(preview) + '</small>' +
      (unread ? '<small class="chat-room-new">ยังไม่ได้อ่าน</small>' : '') +
      (statusText ? '<small class="chat-room-status' + (statusText === "อ่านแล้ว" ? ' is-read' : '') + '">' + html(statusText) + '</small>' : '') +
      '</span></span>' + (unread ? '<span class="chat-room-dot" aria-label="ข้อความที่ยังไม่ได้อ่าน"></span>' : '') + '</button>';
  }).join("");
}

function chatText(text) {
  const source = String(text || "");
  const pieces = [];
  let end = 0;
  for (const link of source.matchAll(/https?:\/\/[^\s<>]+|\bwww\.[^\s<>]+/gi)) {
    const target = link[0].replace(/[.,!?;:)\]}]+$/u,"");
    const href = /^www\./i.test(target) ? "https://" + target : target;
    try {
      const address = new URL(href);
      if (!["http:","https:"].includes(address.protocol) || address.username || address.password) continue;
      pieces.push(html(source.slice(end,link.index)),
        '<a href="' + html(address.href) + '" target="_blank" rel="noopener noreferrer">' + html(target) + '</a>');
      end = link.index + target.length;
    } catch {}
  }
  pieces.push(html(source.slice(end)));
  return pieces.join("");
}

const chatAttachmentTypes = ["image/jpeg","image/png","image/webp"];
let chatAttachmentPreview = "";

function releaseChatAttachmentPreview() {
  if (!chatAttachmentPreview) return;
  URL.revokeObjectURL(chatAttachmentPreview);
  chatAttachmentPreview = "";
}

function refreshChatAttachment(formEl) {
  const fileInput = formEl.querySelector('input[name="attachment"]');
  const preview = formEl.querySelector("[data-chat-pending-photo]");
  const image = preview.querySelector("img");
  const error = formEl.querySelector("[data-form-error]");
  let file = fileInput.files[0];
  releaseChatAttachmentPreview();
  image.removeAttribute("src");
  error.textContent = "";
  if (file && (!chatAttachmentTypes.includes(file.type) || file.size > 10_000_000)) {
    fileInput.value = "";
    error.textContent = "เลือกภาพ JPG, PNG หรือ WebP ขนาดไม่เกิน 10 MB";
    file = null;
  }
  preview.hidden = !file;
  if (!file) return;
  chatAttachmentPreview = URL.createObjectURL(file);
  image.src = chatAttachmentPreview;
}

function addChatLink(formEl) {
  const field = formEl.querySelector("[data-chat-link]");
  const error = formEl.querySelector("[data-chat-link-error]");
  const message = formEl.querySelector('textarea[name="message"]');
  const link = field.value.trim();
  try {
    const address = new URL(/^www\./i.test(link) ? "https://" + link : link);
    if (!["http:","https:"].includes(address.protocol) || address.username || address.password || /\s/.test(link)) {
      throw new Error();
    }
    const composed = [message.value.trimEnd(),address.href].filter(Boolean).join("\n");
    if (composed.length > message.maxLength) {
      error.textContent = "ข้อความพร้อมลิงก์ยาวเกิน 1,000 ตัวอักษร";
      return;
    }
    message.value = composed;
    field.value = "";
    error.textContent = "";
    formEl.querySelector("[data-chat-link-panel]").hidden = true;
    message.focus();
  } catch {
    error.textContent = "กรอกลิงก์ที่ขึ้นต้นด้วย https:// หรือ www.";
    field.focus();
  }
}

function chatAttachmentAction(buttonEl) {
  const formEl = buttonEl.closest(".chat-composer");
  if (!formEl) return;
  switch (buttonEl.dataset.chatAttach) {
    case "image":
      formEl.querySelector('input[name="attachment"]')?.click();
      break;
    case "remove-image":
      const input = formEl.querySelector('input[name="attachment"]');
      if (input) input.value = "";
      refreshChatAttachment(formEl);
      break;
  }
}

async function chatPhoto(file) {
  if (!chatAttachmentTypes.includes(file.type) || file.size > 10_000_000) {
    throw new Error("เลือกภาพ JPG, PNG หรือ WebP ขนาดไม่เกิน 10 MB");
  }
  const image = await createImageBitmap(file).catch(() => { throw new Error("เปิดรูปนี้ไม่ได้"); });
  try {
    const canvas = document.createElement("canvas");
    const scale = Math.min(1,1280 / Math.max(image.width,image.height));
    canvas.width = Math.max(1,Math.round(image.width * scale));
    canvas.height = Math.max(1,Math.round(image.height * scale));
    canvas.getContext("2d").drawImage(image,0,0,canvas.width,canvas.height);
    let photo = canvas.toDataURL("image/webp",.8);
    if (photo.length > 390000) photo = canvas.toDataURL("image/jpeg",.55);
    if (!validPhoto(photo) || photo.length > 390000) throw new Error("รูปยังใหญ่เกินไป ลองเลือกรูปที่เล็กลง");
    return photo;
  } finally {
    image.close();
  }
}

function showChatPhoto(id) {
  const app = appBy(selected.app);
  if (!canChat(app)) return;
  const photo = app.messages?.[Number(id)]?.photo;
  if (validPhoto(photo)) showDialog("รูปจากแชท",'<img class="chat-photo-full" src="' + html(photo) + '" alt="รูปที่แนบในแชท">');
}

function chatPage() {
  let app = appBy(selected.app);
  if (!canChat(app)) {
    const fallback = state.applications.filter(canChat).slice().reverse()[0];
    if (fallback) {
      app = fallback;
      selected.app = fallback.id;
    } else {
      return header("ข้อความแชท") + '<button type="button" class="chat-exit" data-action="chat-exit"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="m15 6-6 6 6 6"/></svg>ออกจากแชท</button>' + empty("ยังไม่มีห้องสนทนา","เมื่อมีการสมัครงาน ห้องแชทกับร้านหรือผู้สมัครจะแสดงที่นี่",navButton(role === "employer" ? "ดูผู้สมัคร" : "ไปหางาน", role === "employer" ? "applications" : "jobs","primary"));
    }
  }
  const job = jobBy(app.job);
  const peer = chatContact(app);
  const isPhoneChat = typeof window !== "undefined" && window.matchMedia?.("(max-width: 720px)")?.matches;
  if (!isPhoneChat || mobileChatView === "thread") {
    markChatThreadRead(app);
  }
  const messages = (app.messages || []).map((message,index) => {
    const own = message.from === role;
    const date = new Date(message.at);
    const stamp = Number.isNaN(date.getTime()) ? "" : '<time datetime="' + date.toISOString() + '">' +
      chatTimeFormat.format(date) + '</time>';
    const readBadge = own ? '<span class="chat-msg-status">' + (message.status === "sending" ? "กำลังส่ง..." : "อ่านแล้ว") + '</span>' : '';
    return '<li class="chat-message' + (own ? ' own' : '') + '"><p class="helper">' +
      html(own ? "คุณ" : peer.name) + '</p>' +
      (message.text ? (window.__happiuChatEmoji ? window.__happiuChatEmoji.renderBubble(message.text, chatText) : '<p class="chat-message-text">' + chatText(message.text) + '</p>') : "") +
      (validPhoto(message.photo) ? '<button type="button" class="chat-photo-button" data-action="chat-photo" data-id="' + index +
        '" aria-label="เปิดรูปที่แนบในแชท"><img src="' + html(message.photo) + '" alt="" loading="lazy"></button>' : "") +
      '<div class="chat-msg-meta">' + stamp + readBadge + '</div></li>';
  }).join("");
  const composer = '<form class="chat-composer" data-form="chat-message">' +
    (window.__happiuChatEmoji ? window.__happiuChatEmoji.renderQuickBar() : '') +
    '<div class="chat-pending-photo" data-chat-pending-photo hidden><img alt="รูปที่เลือกไว้">' +
    '<button class="quiet" type="button" data-chat-attach="remove-image" aria-label="เอารูปออก">×</button></div>' +
    '<div class="chat-compose-controls">' +
    '<button type="button" class="chat-plus" data-chat-attach="image" aria-label="แนบรูปภาพ" title="แนบรูปภาพ">+</button>' +
    (window.__happiuChatEmoji ? window.__happiuChatEmoji.renderPicker() : '') +
    '<input type="file" name="attachment" accept="image/jpeg,image/png,image/webp" hidden>' +
    '<textarea aria-label="ข้อความ" name="message" placeholder="พิมพ์ข้อความ…" maxlength="1000" rows="1"></textarea>' +
    '<button class="primary" type="submit">ส่ง</button></div><p class="helper" role="alert" data-form-error></p></form>';
  return (selected.submitted ? callout("ส่งใบสมัครแล้ว คุยกับผู้จ้างเพื่อตกลงเวลาทำงานได้ที่นี่","good") : "") +
    '<div class="chat-shell is-mobile-' + mobileChatView + '">' +
      '<aside class="chat-rooms-pane" aria-label="รายชื่อห้องแชท">' +
        '<button type="button" class="chat-exit" data-action="chat-exit"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="m15 6-6 6 6 6"/></svg>ออกจากแชท</button>' +
        '<div class="chat-title-label">' + chatGlyph + '<strong>ห้องสนทนา</strong></div>' +
        '<label class="chat-room-search">' + icon("search") +
        '<input type="search" data-chat-search aria-label="ค้นหาชื่อร้านหรือผู้ติดต่อ" placeholder="' + (role === "employer" ? "ค้นหาชื่อนิสิต..." : "ค้นหาชื่อร้าน...") + '"></label>' +
        '<div class="chat-room-list">' + chatRooms(app) + '</div>' +
        '<p class="helper" data-chat-empty hidden>ไม่พบห้องสนทนา</p>' +
      '</aside>' +
      '<section class="chat-pane chat-thread" aria-label="ข้อความสนทนา">' +
        '<header class="chat-peer">' +
          '<button type="button" class="quiet chat-back-btn" data-action="chat-back" aria-label="กลับไปรายชื่อห้องสนทนา">← ห้องสนทนา</button>' +
          chatAvatar(peer) +
          '<div class="chat-peer-info"><h2>' + html(peer.name) + '</h2><p>' + html(job?.title || "") + '</p></div>' +
        '</header>' +
        '<ol class="chat-log" role="log" aria-live="polite" aria-relevant="additions" aria-label="ประวัติการสนทนา" tabindex="0">' +
        (messages || '<li class="chat-empty">' + chatGlyph + 'เริ่มคุยเรื่องเวลาทำงานหรือรายละเอียดงานได้เลย</li>') +
        '</ol>' + composer +
      '</section>' +
    '</div>';
}

function employerWork() {
  const apps = state.applications.filter(app => ownsApplication(app) && (app.status === "accepted" || (app.status === "resigned" && (app.workSessions?.length || 0) > 0)));
  return header("รับรองชั่วโมงและตรวจรูปเช็กอิน","ตรวจรูปถ่ายพร้อมเวลาเข้า–ออกงานของนิสิต รับรองชั่วโมง และบันทึกการจ่ายเงินแต่ละรอบ · " + (state.employers[employerId]?.name || "")) +
    (apps.length ? apps.map(app => {
      const job = jobBy(app.job), shift = shiftBy(job, app.shift);
      const shiftLabel = shift ? time(shift) : "ตามตกลง";
      const sessions = app.workSessions || [];

      const sessionsHtml = sessions.length
        ? '<div class="work-session-list">' + sessions.map((ws, idx) => {
            const roundNo = sessions.length - idx;
            const hasSlip = validPhoto(ws.paymentProof);
            let controls = "";
            if (ws.status === "pending_approval") controls = '<button type="button" class="primary" data-action="approve-session" data-id="' + html(ws.id) + '"><img class="icon-3d-btn" src="img/icons-3d/step-verified.png" alt="">รับรองชั่วโมงรอบนี้</button>';
            if (ws.status === "approved") controls = '<button type="button" class="secondary" data-action="pay-session" data-id="' + html(ws.id) + '"><img class="icon-3d-btn" src="img/icons-3d/pay-wallet.png" alt="">บันทึกการจ่ายรอบนี้</button>';
            if (ws.status === "paid" && hasSlip) controls = '<button type="button" class="secondary" data-action="view-payment-slip" data-id="' + html(ws.paymentProof) + '"><img class="icon-3d-btn" src="img/icons-3d/pay-wallet.png" alt="">ดูสลิปโอนเงิน</button>';
            return '<article class="work-session-item">' +
              '<div class="work-session-top"><strong>รอบที่ ' + roundNo + ' · เข้า ' + html(formatSessionClock(ws.checkInAt)) + (ws.checkOutAt ? ' → ออก ' + html(formatSessionClock(ws.checkOutAt)) : ' (กำลังทำงานอยู่)') + '</strong>' +
              badge(sessionStatusLabels[ws.status] || ["บันทึกแล้ว",""]) + '</div>' +
              (ws.checkOutAt ? '<p class="helper">รวม ' + html(ws.hours) + ' ชม. · ค่าตอบแทนรอบนี้ <strong>' + html(currency(ws.amount)) + '</strong></p>' : '<p class="helper">นิสิตกำลังทำงานอยู่ ยังไม่เช็กเอาต์</p>') +
              (ws.note ? '<p class="helper">หมายเหตุนิสิต: ' + html(ws.note) + '</p>' : '') +
              '<div class="work-session-photos">' +
                (validPhoto(ws.checkInPhotoUrl) ? '<button type="button" class="work-photo-thumb" data-action="view-work-photo" data-id="' + html(ws.checkInPhotoUrl) + '"><img src="' + html(ws.checkInPhotoUrl) + '" alt="รูปเข้างาน" loading="lazy"><span>รูปเข้างาน · ' + html(formatSessionClock(ws.checkInAt)) + '</span></button>' : '') +
                (validPhoto(ws.checkOutPhotoUrl) ? '<button type="button" class="work-photo-thumb" data-action="view-work-photo" data-id="' + html(ws.checkOutPhotoUrl) + '"><img src="' + html(ws.checkOutPhotoUrl) + '" alt="รูปออกงาน" loading="lazy"><span>รูปออกงาน · ' + html(formatSessionClock(ws.checkOutAt)) + '</span></button>' : '') +
                (hasSlip ? '<button type="button" class="work-photo-thumb work-slip-thumb" data-action="view-payment-slip" data-id="' + html(ws.paymentProof) + '" aria-label="ดูสลิปโอนเงินค่าจ้างรอบที่ ' + roundNo + '"><img src="' + html(ws.paymentProof) + '" alt="สลิปโอนเงินค่าจ้างรอบที่ ' + roundNo + '" loading="lazy"><span>สลิปโอนเงินค่าจ้าง</span></button>' : '') +
              '</div>' +
              (controls ? '<div class="actions">' + controls + '</div>' : '') +
            '</article>';
          }).join("") + '</div>'
        : '<p class="helper">นิสิตยังไม่ได้กดเช็กอินรอบแรก</p>';

      return '<section class="panel work-job-card">' +
        headingRow(applicantName(app) + " · " + (job?.title || "ประกาศงาน"), app.status === "resigned" ? tag("นิสิตลาออกแล้ว","bad") : tag("กำลังทำงาน","good")) +
        '<p class="helper">เวลาทำงาน: ' + html(shiftLabel) + '</p>' +
        sessionsHtml +
        HappiUM4.renderShiftReviewsSummary(app, "employer", { html }) +
        HappiUM4.renderReviewForm(app, "employer", { html }) +
      '</section>';
    }).join("") : empty("ยังไม่มีนิสิตที่รับเข้าทำงาน","เมื่อรับนิสิตเข้าทำงานและนิสิตถ่ายรูปลงเวลา รายการจะปรากฏในหน้านี้"));
}
function employerProfile() {
  const opts = {verified:["ผ่านการรับรอง","good"], pending:["รอตรวจ","wait"], update:["ขอข้อมูลเพิ่ม","bad"]};
  const openReportCount = state.reports.filter(r => jobBy(r.job)?.employer === employerId && r.status !== "closed").length;
  const empPhoneMenu =
    '<section class="me-menu" aria-label="เมนูผู้จ้างบนมือถือ">' +
      '<div class="me-group">' +
        '<button type="button" class="me-row" data-route="reports"><span class="me-ic tone-o">' + icon("flag") + '</span><span class="me-label">ชี้แจงเรื่องร้องเรียน</span>' +
          (openReportCount ? '<em>' + openReportCount + ' ค้าง</em>' : '') + icon("chevron") + '</button>' +
        '<button type="button" class="me-row" data-route="privacy"><span class="me-ic tone-g">' + icon("info") + '</span><span class="me-label">นโยบายความเป็นส่วนตัว</span>' + icon("chevron") + '</button>' +
      '</div>' +
      '<div class="me-group">' +
        '<button type="button" class="me-row is-danger" data-action="sign-out"><span class="me-ic">' + icon("logout") + '</span><span class="me-label">ออกจากระบบ</span></button>' +
      '</div>' +
    '</section>';
  return header("ข้อมูลผู้จ้าง","หน่วยงานใน มน. และผู้จ้างรอบมหาวิทยาลัย") + empPhoneMenu +
    [[employerId,state.employers[employerId]]].map(([id,e]) => panel('<div class="employer-brand-row">'  + employerEmblemHtml(id) + '<div style="flex:1;min-width:0">' + headingRow(e.name,badge(opts[e.status])) + '</div></div>' +
      (e.reason ? callout(e.reason,"wait") : "") +
      form("employer-profile",
        '<input type="hidden" name="employer" value="' + id + '">' + field("ผู้ติดต่อ","contact",e.contact,"email","required") +
        '<label class="field">เอกสารประกอบ<input type="file" name="document"></label>',"บันทึกและส่งตรวจ"))).join("") + deleteAccountSection();
}
function adminJobEmployer(id) {
  const employer = state.employers[id];
  const artwork = employerArtKind(id);
  const image = jobArt[artwork];
  const glyph = employer.type === "campus" ? "campus" : "briefcase";
  const emblem = image ? '<img src="' + image + '" alt="">' : icon(glyph);
  const status = employer.status === "verified" ? tag("ผ่านการรับรอง","good") : tag("รอตรวจข้อมูล","wait");
  return '<div class="admin-job-employer"><span class="job-emblem" data-art="' + artwork + '">' +
    emblem + '</span><div class="admin-job-employer-name"><span class="helper">ผู้จ้าง</span><strong>' +
    html(employer.name) + '</strong></div>' + status + '</div>';
}
function adminDashboard() {
  const jobs = state.jobs || [];
  const employers = Object.values(state.employers || {});
  const students = Object.values(state.students || {});
  const applications = state.applications || [];
  const reports = state.reports || [];
  const tutors = state.tutors || [];

  const reviewJobs = jobs.filter(j => j.status === "review");
  const liveJobs = jobs.filter(active);
  const pendingEmployers = employers.filter(e => e.status !== "verified");
  const verifiedEmployers = employers.filter(e => e.status === "verified");
  const openReports = reports.filter(r => r.status !== "closed");

  const allSessions = applications.flatMap(app => Array.isArray(app.workSessions) ? app.workSessions : []);
  const verifiedSessions = allSessions.filter(ws => ws.status === "approved" || ws.status === "paid");
  const totalWages = verifiedSessions.reduce((sum, ws) => sum + Number(ws.amount || 0), 0);
  const totalHours = verifiedSessions.reduce((sum, ws) => sum + Number(ws.hours || 0), 0);

  const kindRows = Object.entries(groups).map(([id, label]) => {
    const count = liveJobs.filter(j => j.kind === id).length;
    const pct = liveJobs.length ? Math.round((count / liveJobs.length) * 100) : 0;
    return {
      label,
      value: count,
      display: count + " งาน (" + pct + "%)",
      tone: id === "campus" ? "good" : id === "near" ? "orange" : "info"
    };
  });

  const appTotals = { review: 0, process: 0, hired: 0, closed: 0 };
  for (const app of applications) {
    if (["declined", "withdrawn", "offer_declined"].includes(app.status)) appTotals.closed += 1;
    else if (hiringStage(app) === "hired") appTotals.hired += 1;
    else if (hiringStage(app) === "review") appTotals.review += 1;
    else appTotals.process += 1;
  }
  const appRows = [
    { label: "รอผู้จ้างพิจารณา", value: appTotals.review, tone: "orange" },
    { label: "สัมภาษณ์ / ทดลองงาน", value: appTotals.process, tone: "info" },
    { label: "รับเข้าทำงานแล้ว", value: appTotals.hired, tone: "good" },
    { label: "ปิดใบสมัคร", value: appTotals.closed, tone: "muted" }
  ];

  const queueHtml =
    '<section class="dash-queue-grid" aria-label="คิวงานที่ต้องตรวจ">' +
      '<button type="button" class="dash-queue-card' + (reviewJobs.length ? ' is-attention' : '') + '" data-route="jobs">' +
        '<span class="dash-queue-label">ประกาศรอตรวจ</span>' +
        '<strong>' + html(reviewJobs.length) + ' <small>ประกาศ</small></strong>' +
        '<span class="dash-queue-cta">' + (reviewJobs.length ? 'ไปตรวจประกาศ →' : 'ไม่มีประกาศค้าง') + '</span>' +
      '</button>' +
      '<button type="button" class="dash-queue-card' + (pendingEmployers.length ? ' is-attention' : '') + '" data-route="profile">' +
        '<span class="dash-queue-label">ผู้จ้างรอรับรอง</span>' +
        '<strong>' + html(pendingEmployers.length) + ' <small>ราย</small></strong>' +
        '<span class="dash-queue-cta">' + (pendingEmployers.length ? 'ไปตรวจผู้จ้าง →' : 'รับรองครบแล้ว') + '</span>' +
      '</button>' +
      '<button type="button" class="dash-queue-card' + (openReports.length ? ' is-attention' : '') + '" data-route="reports">' +
        '<span class="dash-queue-label">เรื่องร้องเรียนค้างตรวจ</span>' +
        '<strong>' + html(openReports.length) + ' <small>เรื่อง</small></strong>' +
        '<span class="dash-queue-cta">' + (openReports.length ? 'ไปตรวจเรื่องร้องเรียน →' : 'ไม่มีเรื่องค้าง') + '</span>' +
      '</button>' +
    '</section>';

  const kpiHtml =
    '<section class="dash-kpi-grid" aria-label="สถิติภาพรวมมหาวิทยาลัย">' +
      '<div class="panel dash-kpi"><span>นิสิตในระบบ</span><strong>' + html(students.length) + ' <small>คน</small></strong><em>รวมประกาศติวเตอร์ ' + html(tutors.length) + ' รายการ</em></div>' +
      '<div class="panel dash-kpi"><span>ผู้จ้างที่รับรองแล้ว</span><strong>' + html(verifiedEmployers.length) + ' <small>/ ' + html(employers.length) + '</small></strong><em>ผ่านตรวจเอกสาร มน.</em></div>' +
      '<div class="panel dash-kpi"><span>งานเปิดรับอยู่</span><strong>' + html(liveJobs.length) + ' <small>/ ' + html(jobs.length) + '</small></strong><em>ระงับ ' + html(jobs.filter(j => j.status === "paused").length) + ' ประกาศ</em></div>' +
      '<div class="panel dash-kpi is-highlight"><span>ค่าจ้างหมุนเวียนนิสิต</span><strong>' + html(currency(totalWages)) + '</strong><em>สะสม ' + html(totalHours.toLocaleString("th-TH", { maximumFractionDigits: 1 })) + ' ชม. ที่รับรองแล้ว</em></div>' +
    '</section>';

  const chartsHtml =
    '<div class="dash-charts-grid">' +
      '<section class="panel dash-card">' +
        '<div class="dash-card-head"><h2>สัดส่วนงานที่เปิดรับ</h2><span class="dash-card-sub">' + html(liveJobs.length) + ' งาน</span></div>' +
        dashBars(kindRows) +
      '</section>' +
      '<section class="panel dash-card">' +
        '<div class="dash-card-head"><h2>สถานะการสมัครงานทั้งหมด</h2><span class="dash-card-sub">' + html(applications.length) + ' ใบสมัคร</span></div>' +
        dashBars(appRows) +
      '</section>' +
    '</div>';

  const adminPhoneMenu =
    '<section class="me-menu" aria-label="บัญชีเจ้าหน้าที่">' +
      '<div class="me-group">' +
        '<button type="button" class="me-row" data-route="privacy"><span class="me-ic tone-g">' + icon("info") + '</span><span class="me-label">นโยบายความเป็นส่วนตัว</span>' + icon("chevron") + '</button>' +
        '<button type="button" class="me-row is-danger" data-action="sign-out"><span class="me-ic">' + icon("logout") + '</span><span class="me-label">ออกจากระบบ</span></button>' +
      '</div>' +
    '</section>';

  return header("ภาพรวมระบบ", "สรุปคิวงานที่ต้องตรวจ สถิติผู้ใช้งาน และมูลค่าการจ้างงานของมหาวิทยาลัยนเรศวร") +
    queueHtml + kpiHtml + chartsHtml + adminPhoneMenu;
}

function adminJobs() {
  const ordered = [...state.jobs].sort((a,b)=> Number(b.status === "review") - Number(a.status === "review"));
  return header("ตรวจประกาศงาน","ประกาศจะปรากฏในหน้าหางานหลังเจ้าหน้าที่อนุมัติ") +
    '<div class="stats workspace-stats"><div><span>รอตรวจ</span><strong>' + ordered.filter(job => job.status === "review").length +
      '</strong></div><div><span>เปิดรับอยู่</span><strong>' + ordered.filter(active).length +
      '</strong></div><div><span>ระงับประกาศ</span><strong>' + ordered.filter(job => job.status === "paused").length + '</strong></div></div>' +
    ordered.map(job => panel(headingRow(job.title,badge(jobStates[job.status])) +
      adminJobEmployer(job.employer) +
      dataList([["หน้าที่",job.description],["สถานที่",job.location],["กะ",job.shifts.map(time).join(" / ")],["ค่าจ้าง",HappiUM2.formatJobPay(job, { currency })]]) +
      (job.reason ? callout(job.reason, "info") : "") +
      (job.status === "review" ? callout(state.employers[job.employer].status === "verified"
        ? "ตรวจค่าจ้าง หน้าที่ และเงื่อนไขก่อนเผยแพร่"
        : "รับรองผู้จ้างในเมนูตรวจผู้จ้างก่อนเผยแพร่ประกาศนี้","info") + actions(
        (state.employers[job.employer].status !== "verified" ? button("ไปตรวจผู้จ้างรายนี้","review-company","primary",job.employer) : "") +
        button("อนุมัติเผยแพร่","publish","primary",job.id,state.employers[job.employer].status !== "verified") +
        button("ส่งกลับให้แก้","job-edits","secondary",job.id) + button("ปฏิเสธ","job-reject","danger",job.id)) : ""))).join("");
}
function adminEmployers() {
  const labels={verified:["ผ่านการรับรอง","good"],pending:["รอตรวจ","wait"],update:["ขอข้อมูลเพิ่ม","bad"]};
  const verified = selected.queue === "verified";
  const entries = Object.entries(state.employers);
  const queue = entries.filter(([id,e]) => selected.company ? id === selected.company : (e.status === "verified") === verified);
  const queues = [["pending","รอตรวจและติดตาม"],["verified","รับรองแล้ว"]];
  return header("ตรวจผู้จ้าง") + (selected.company ? navButton("กลับไปตรวจประกาศ","jobs","text-button") :
    '<div class="filters" aria-label="คิวผู้จ้าง">' + queues.map(([id,label]) =>
      '<button class="chip" type="button" data-action="company-queue" data-id="' + id + '" aria-pressed="' + ((id === "verified") === verified) + '">' +
      label + ' (' + entries.filter(([,e]) => (e.status === "verified") === (id === "verified")).length + ')</button>').join("") + '</div>') +
    (queue.length ? "" : empty("ไม่มีผู้จ้างในคิวนี้","เลือกรายการอีกฝั่งเพื่อดูข้อมูลผู้จ้าง")) +
    queue.map(([id,e]) => panel('<div class="employer-brand-row">' + employerEmblemHtml(id) + '<div style="flex:1;min-width:0">' + headingRow(e.name,badge(labels[e.status])) + '</div></div>' +
      dataList([["ประเภท",groups[e.type]],["ผู้ติดต่อ",e.contact],["เอกสาร",e.document || "ยังไม่มีเอกสารแนบ"]]) +
      (e.reason ? callout(e.reason,"info") : "") +
      (e.status !== "verified" ? actions(button("รับรองผู้จ้าง","verify-employer","primary",id) + button("ขอข้อมูลเพิ่ม","employer-update","secondary",id)) : ""))).join("");
}
function reportForm() {
  const job=jobBy(selected.job);
  if (!job) return studentReports();
  if (!state.signedIn) return login();
  return header("แจ้งงานเสี่ยง",job.title) + panel(form("new-report",
    selectField("เหตุที่แจ้ง","reason",[["ขอเงินล่วงหน้า","ขอเงินล่วงหน้า"],["ข้อมูลไม่ตรงประกาศ","ข้อมูลไม่ตรงประกาศ"],["อื่น ๆ","อื่น ๆ"]],"") +
    area("รายละเอียด","detail") + '<label class="field">ไฟล์ประกอบ (ถ้ามี)<input type="file" name="attachment"></label>',"ส่งเรื่องให้มหาวิทยาลัย"));
}
function studentReports() {
  return header("เรื่องที่แจ้ง","ติดตามผลจากเจ้าหน้าที่มหาวิทยาลัย") +
    (studentReportsList().length ? studentReportsList().map(r=>panel(headingRow(jobBy(r.job).title,badge(reportStates[r.status])) +
      dataList([["เหตุที่แจ้ง",r.reason],["รายละเอียด",r.detail],["ผลจากเจ้าหน้าที่",r.result || "รอการพิจารณา"]]))).join("") :
      empty("ยังไม่มีเรื่องที่แจ้ง","เปิดรายละเอียดของประกาศเพื่อส่งเรื่อง",navButton("กลับไปหางาน","home")));
}
function employerReports() {
  const list = state.reports.filter(r => r.request && jobBy(r.job)?.employer === employerId);
  return header("ชี้แจงเรื่องร้องเรียน") +
    (list.length ? list.map(r=>panel(headingRow(jobBy(r.job).title,badge(reportStates[r.status])) +
      dataList([["คำขอข้อมูล",r.request],["คำชี้แจง",r.reply || "ยังไม่ส่งคำชี้แจง"]]) +
      (r.status !== "closed" ? form("reply-report",'<input type="hidden" name="report" value="' + html(r.id) + '">' + area("คำชี้แจง","reply",r.reply),"ส่งคำชี้แจง") : ""))).join("") :
      empty("ยังไม่มีเรื่องที่ต้องชี้แจง","รายการจะแสดงเมื่อเจ้าหน้าที่ส่งคำขอข้อมูล"));
}
function adminReports() {
  return header("เรื่องร้องเรียน","ตรวจรายละเอียด ขอคำชี้แจง และแจ้งผลกลับให้นิสิต") +
    (state.reports.length ? state.reports.map(r=>panel(headingRow(jobBy(r.job).title,badge(reportStates[r.status])) +
      dataList([["เหตุ",r.reason],["รายละเอียด",r.detail],["ไฟล์",r.attachment || "ไม่มี"],["คำขอข้อมูล",r.request || "ยังไม่ส่ง"],["คำชี้แจง",r.reply || "ยังไม่มี"],["ผล",r.result || "ยังไม่สรุป"]]) +
      (r.status !== "closed" ? actions((r.status === "new" ? button("เริ่มตรวจ","start-report","primary",r.id) : "") +
        button("ขอคำชี้แจง","request-reply","secondary",r.id) + button("สรุปผล","close-report","primary",r.id) +
        button("ระงับประกาศ","pause-report","danger",r.id)) : ""))).join("") :
      empty("ยังไม่มีเรื่องร้องเรียน","ลองส่งเรื่องจากหน้าประกาศฝั่งนิสิต"));
}
function privacyPage() {
  const sec = (t, items) => '<h2>' + html(t) + '</h2><ul>' + items.map(i => '<li>' + html(i) + '</li>').join("") + '</ul>';
  return header("ประกาศความเป็นส่วนตัว","HappiU เก็บข้อมูลเท่าที่จำเป็นต่อการหางานพาร์ตไทม์ (พ.ร.บ.คุ้มครองข้อมูลส่วนบุคคล พ.ศ. 2562)") +
    panel('<div class="privacy-notice">' +
      sec("ข้อมูลที่เราเก็บ", [
        "นิสิต: อีเมล @nu.ac.th, ชื่อ–นามสกุล, คณะ, สาขา, ชั้นปี และรหัสผ่าน (เก็บแบบเข้ารหัสทางเดียว)",
        "ผู้จ้าง: อีเมล, ชื่อร้านหรือหน่วยงาน, ประเภทสถานที่ และเอกสารที่ส่งให้เจ้าหน้าที่ตรวจสอบ",
        "ข้อมูลที่คุณเลือกใส่เอง: รูปโปรไฟล์, ทักษะ, ตารางเรียน, ประสบการณ์",
        "ข้อมูลการทำงาน: ใบสมัคร, แชต, เวลาเข้า–ออกงาน, รูปถ่ายเช็กอิน และหลักฐานการจ่ายเงิน"]) +
      sec("เราไม่เก็บ", ["เลขบัตรประชาชน, ที่อยู่บ้าน, วันเกิด, เลขบัญชีธนาคาร, ข้อมูลสุขภาพ ศาสนา หรือข้อมูลชีวมิติ (ไม่ใช้รูปเช็กอินจดจำใบหน้า)"]) +
      sec("ใช้เพื่ออะไร", [
        "จับคู่งานกับนิสิต แสดงข้อมูลให้ผู้จ้างเมื่อคุณสมัครงาน และยืนยันชั่วโมงทำงานกับค่าจ้าง",
        "ฐานทางกฎหมาย: จำเป็นต่อการให้บริการตามที่คุณขอ (มาตรา 24(3)) เราไม่ใช้ข้อมูลเพื่อโฆษณา"]) +
      sec("ใครเห็นข้อมูล", [
        "ผู้จ้างเห็นโปรไฟล์ของคุณเฉพาะงานที่คุณสมัคร",
        "เจ้าหน้าที่มหาวิทยาลัยที่ดูแลระบบ เพื่อตรวจสอบผู้จ้างและเรื่องที่แจ้ง"]) +
      sec("เก็บนานเท่าไร", [
        "รูปเช็กอิน/เช็กเอาต์และหลักฐานการจ่ายเงิน ลบอัตโนมัติ 90 วันหลังจ่ายค่าจ้างแล้ว",
        "รหัสยืนยันอีเมลหมดอายุใน 10 นาที",
        "ข้อมูลบัญชีเก็บจนกว่าคุณจะลบบัญชี"]) +
      sec("สิทธิของคุณ", [
        "ดูและแก้ไขข้อมูลได้ที่หน้าโปรไฟล์",
        "ลบบัญชีและข้อมูลทั้งหมดได้เองที่หน้าโปรไฟล์ › ลบบัญชี",
        "สอบถามหรือร้องเรียนผ่านเมนูแจ้งเรื่อง หรือติดต่อเจ้าหน้าที่คุ้มครองข้อมูลส่วนบุคคลของมหาวิทยาลัย"]) +
      sec("ข้อตกลงการใช้งานโดยย่อ", [
        "HappiU เป็นพื้นที่กลางให้ผู้จ้างกับนิสิตติดต่อกัน ไม่ใช่นายจ้างหรือตัวแทนของฝ่ายใด",
        "ผู้จ้างกับนิสิตตกลงงาน เวลา และค่าจ้างกันโดยตรง ผู้จ้างเป็นผู้จ่ายค่าจ้างและต้องทำตามกฎหมายแรงงาน",
        "ระบบจับคู่เป็นเพียงคำแนะนำ ทั้งสองฝ่ายตัดสินใจเอง",
        "นิสิตใช้งานฟรี และห้ามผู้จ้างเรียกเก็บเงินจากผู้สมัคร",
        "พบประกาศหลอกลวงหรือไม่ปลอดภัย แจ้งได้ที่เมนูแจ้งเรื่อง"]) +
    '</div>') + '<div class="actions">' + navButton("กลับ", state.signedIn ? "home" : "login") + '</div>';
}
function deleteAccountSection() {
  return '<details class="profile-section panel"><summary>' + icon("x") +
    '<span><strong>ลบบัญชี</strong><small>ลบบัญชีและข้อมูลทั้งหมดของคุณออกจากระบบถาวร</small></span></summary>' +
    callout("ลบแล้วกู้คืนไม่ได้ ใบสมัคร ประวัติงาน แชต และรูปที่อัปโหลดจะถูกลบทั้งหมด","bad") +
    form("delete-account",
      field("ยืนยันด้วยรหัสผ่าน","password","","password",'required autocomplete="current-password"') +
      '<label class="share-option"><input type="checkbox" name="confirm" required> ฉันเข้าใจว่าการลบบัญชีกู้คืนไม่ได้</label>',
      "ลบบัญชีถาวร") +
  '</details>';
}
function wellbeingPage() {
  return '<div class="back"><button type="button" class="text-button" data-route="home">← กลับหน้าแรก</button></div>' +
    '<section class="wb-soon" aria-labelledby="wb-title"><img src="img/mascot/elephant-rest.webp" alt="" width="180" height="180" loading="lazy">' +
    '<span class="wb-chip">กำลังพัฒนา</span><h1 id="wb-title">สุขภาวะนิสิต <small>(Happy Life)</small></h1>' +
    '<p>ส่วนนี้กำลังอยู่ระหว่างพัฒนา และยังไม่เปิดให้ใช้งาน<br>เราจะแจ้งให้ทราบเมื่อพร้อมให้บริการ</p>' +
    '<button type="button" class="primary" data-route="home">กลับหน้าแรก</button></section>';
}
const pages = {
  student:{wellbeing:wellbeingPage,landing,home:studentHome, jobs:studentHome, detail, login, apply, schedule:studentSchedule, applications:studentApps, offer, chat:chatPage, work:studentWork, reports:studentReports, report:reportForm, profile:profileForm, privacy:privacyPage,
    "application-sent":applicationSent,"recommendation-setup":recommendationSetup},
  employer:{home:employerHome, editor, applications:employerApps, chat:chatPage, work:employerWork, reports:employerReports, profile:employerProfile, privacy:privacyPage},
  admin:{home:adminDashboard, jobs:adminJobs, profile:adminEmployers, reports:adminReports, privacy:privacyPage}
};
let stopLandingCarousel = () => {};
let stopLandingDock = () => {};
let mascotObserver = null;
function observeAnimatedMascots() {
  if (mascotObserver) {
    mascotObserver.disconnect();
    mascotObserver = null;
  }
  if (typeof IntersectionObserver !== "function") return;
  const targets = main.querySelectorAll(".landing-elephant, .home-hero-art, .pagehead-art");
  if (!targets.length) return;
  mascotObserver = new IntersectionObserver(entries => {
    for (const entry of entries) {
      entry.target.classList.toggle("is-offscreen", !entry.isIntersecting);
    }
  }, { rootMargin: "40px" });
  targets.forEach(el => mascotObserver.observe(el));
}
function observePoseMascots() {
  if (window.HappiUMascot) HappiUMascot.observe(main);
}
function filterChatRooms(pane, rawTerm) {
  if (!pane) return;
  const term = String(rawTerm || "").trim().toLowerCase();
  let found = false;
  for (const room of pane.querySelectorAll("[data-room-search]")) {
    room.hidden = !room.dataset.roomSearch.includes(term);
    found ||= !room.hidden;
  }
  const emptyEl = pane.querySelector("[data-chat-empty]");
  if (emptyEl) emptyEl.hidden = found;
}
// Phone-only segment switchers that stand in for the tabs the phone bar drops
const phoneSegmentGroups = [
  {pages:["jobs","tutors"], label:"หางานหรือติวเตอร์", items:[["jobs","งานพาร์ตไทม์"],["tutors","ติวเตอร์"]]},
  {pages:["applications","work"], label:"งานของฉัน", items:[["applications","ใบสมัคร"],["work","กะงานและรายได้"]]}
];
function phoneSegment() {
  if (!state.signedIn || role !== "student") return "";
  const group = phoneSegmentGroups.find(g => g.pages.includes(page));
  if (!group) return "";
  return '<nav class="phone-seg" aria-label="' + html(group.label) + '">' + group.items.map(([to,label]) =>
    '<button type="button" data-route="' + to + '"' + (page === to ? ' aria-current="page"' : '') + '>' + html(label) + '</button>').join("") + '</nav>';
}
// Segment switcher (หางาน | ติวเตอร์ …): the white pill slides from the old tab to the new one
let lastSeg = null;
function mountSegmentSlider() {
  const seg = main.querySelector(".phone-seg");
  if (!seg) { lastSeg = null; return; }
  const btns = [...seg.querySelectorAll("button")];
  const idx = btns.findIndex(btn => btn.getAttribute("aria-current") === "page");
  if (idx < 0) return;
  const key = btns.map(btn => btn.dataset.route).join("|");
  const slider = document.createElement("span");
  slider.className = "phone-seg-slider";
  slider.setAttribute("aria-hidden", "true");
  seg.prepend(slider);
  const place = i => {
    const btn = btns[i];
    slider.style.width = btn.offsetWidth + "px";
    slider.style.height = btn.offsetHeight + "px";
    slider.style.transform = "translate(" + btn.offsetLeft + "px," + btn.offsetTop + "px)";
  };
  const from = lastSeg && lastSeg.key === key ? lastSeg.idx : idx;
  slider.style.transition = "none";
  place(from);
  void slider.offsetWidth;
  slider.style.transition = "";
  if (from !== idx) requestAnimationFrame(() => place(idx)); else place(idx);
  lastSeg = { key, idx };
}
// Generic sliding indicator for horizontal option groups (auth tabs, day strip, schedule tabs).
const slideState = {};
function mountSlidingGroups() {
  main.querySelectorAll(".auth-mode-tabs, .tt2d-u-tabs, .agenda-strip, .tt2d-mob-daybar").forEach(group => {
    if (group.querySelector(":scope > .slide-ind")) return;
    const btns = [...group.querySelectorAll(":scope > button")];
    const idx = btns.findIndex(btn => btn.getAttribute("aria-pressed") === "true");
    if (btns.length < 2 || idx < 0) return;
    const cs = getComputedStyle(btns[idx]);
    const hasBg = cs.backgroundImage !== "none" || !/^(rgba\(0, 0, 0, 0\)|transparent)$/.test(cs.backgroundColor);
    const line = group.classList.contains("tt2d-u-tabs");
    if (!hasBg && !line) return;
    const ind = document.createElement("span");
    ind.className = "slide-ind"; ind.setAttribute("aria-hidden", "true");
    if (line) { ind.classList.add("is-line"); }
    else {
      ind.style.backgroundColor = cs.backgroundColor; ind.style.backgroundImage = cs.backgroundImage;
      ind.style.boxShadow = cs.boxShadow; ind.style.borderRadius = cs.borderRadius;
      ind.style.border = cs.borderTopWidth + " " + cs.borderTopStyle + " " + cs.borderTopColor;
    }
    group.classList.add("has-slide"); group.prepend(ind);
    const key = group.className.replace(/\s*has-slide/, "") + "|" + btns.map(btn => btn.dataset.id || btn.textContent.trim()).join(",");
    const place = i => {
      const btn = btns[i];
      if (line) {
        ind.style.width = Math.max(0, btn.offsetWidth - 20) + "px"; ind.style.height = "3px";
        ind.style.transform = "translate(" + (btn.offsetLeft + 10) + "px," + (btn.offsetTop + btn.offsetHeight - 3) + "px)";
      } else {
        ind.style.width = btn.offsetWidth + "px"; ind.style.height = btn.offsetHeight + "px";
        ind.style.transform = "translate(" + btn.offsetLeft + "px," + btn.offsetTop + "px)";
      }
    };
    const from = slideState[key] ?? idx;
    ind.style.transition = "none"; place(from); void ind.offsetWidth; ind.style.transition = "";
    if (from !== idx) requestAnimationFrame(() => place(idx)); else place(idx);
    slideState[key] = idx;
    if (group.scrollWidth > group.clientWidth + 2) {
      const btn = btns[idx];
      group.scrollTo({ left: btn.offsetLeft - (group.clientWidth - btn.offsetWidth) / 2, behavior: from === idx ? "auto" : "smooth" });
    }
  });
}
function render(focus) {
  clearTimeout(routeSkelTimer);
  main.removeAttribute("aria-busy");
  const prevChatSearch = (!focus && page === "chat")
    ? (main.querySelector("[data-chat-search]")?.value || "")
    : "";
  stopLandingCarousel();
  stopLandingDock();
  releaseChatAttachmentPreview();
  mainNav();
  const fromSkeleton = Boolean(main.querySelector(":scope > .sk-page"));
  main.innerHTML = (page === "login" ? login : tutorPages[page] || pages[role][page] || pages[role].home)();
  if (fromSkeleton || focus) { main.classList.remove("page-fade"); void main.offsetWidth; main.classList.add("page-fade"); }
  const segHtml = phoneSegment();
  if (segHtml) {
    const head = main.querySelector(":scope > .pagehead") || main.querySelector(".jl-section .jf-banner");
    head ? head.insertAdjacentHTML("afterend", segHtml) : main.insertAdjacentHTML("afterbegin", segHtml);
  }
  mountSegmentSlider();
  mountSlidingGroups();
  const pageHeading = main.querySelector("h1")?.textContent?.trim();
  document.title = pageHeading ? `${pageHeading} | HappiU` : "HappiU | งานพาร์ตไทม์สำหรับนิสิต มน.";
  stopLandingCarousel = attachLandingCarousel(main.querySelector("#landing-jobs-track"));
  stopLandingDock = attachLandingDock();
  observeAnimatedMascots();
  observePoseMascots();
  if (window.HappiUScrollAnim) {
    window.HappiUScrollAnim.mount(main, { page, isRouteChange: Boolean(focus) });
  }
  if (page === "schedule" && state.signedIn && role === "student") {
    const ttRoot = main.querySelector("[data-tt2d-root]");
    if (ttRoot && window.HappiUTimetable2D) {
      HappiUTimetable2D.bind2DEvents(
        ttRoot,
        () => currentStudent()?.schedule || [],
        async (nextSchedule, msg) => {
          try {
            const res = await HappiUApi.saveStudentSchedule(nextSchedule);
            applyServerState(res.state);
            render(false);
            announce(msg || "บันทึกตารางเรียนแล้ว");
          } catch (err) {
            announce(err.message || "บันทึกตารางเรียนไม่สำเร็จ");
          }
        }
      );
    }
  }
  if (page === "chat") {
    const log = main.querySelector(".chat-log");
    if (log) log.scrollTop = log.scrollHeight;
    if (prevChatSearch) {
      const searchEl = main.querySelector("[data-chat-search]");
      if (searchEl) {
        searchEl.value = prevChatSearch;
        filterChatRooms(searchEl.closest(".chat-rooms-pane"), prevChatSearch);
      }
    }
  }
  if (focus && page === "detail" && selected.showWorkplace) {
    const workplace = main.querySelector("#job-workplace");
    if (workplace) {
      workplace.focus({preventScroll:true});
      workplace.scrollIntoView({block:"start"});
      return;
    }
  }
  if (focus && page === "home" && selected.showRecommendations) {
    const heading = main.querySelector("#recommendations-heading");
    heading?.focus({preventScroll:true});
    heading?.scrollIntoView({block:"start"});
    return;
  }
  if (focus) {
    main.focus({preventScroll:true});
    window.scrollTo({top:0});
  }
}

function commit(next, message, params) {
  save();
  go(next,params);
  announce(message);
}

function signIn() {
  const {after, showStudentChoices, ...params} = selected;
  role = after ? "student" : loginRole;
  if (!after && role === "student") filters = emptyFilters();
  state.signedIn = true;
  state.demoRole = role;
  if (after === "apply" && !active(jobBy(params.job) || {})) {
    persist();
    go("detail",{job:params.job});
    return announce("ประกาศนี้ปิดรับแล้ว");
  }
  commit(after || "home","เข้าสู่ระบบแล้ว",params);
}

async function submitApplication(data,error) {
  const job=jobBy(selected.job);
  if (role !== "student" || !state.signedIn || !job || !active(job)) return error("ประกาศนี้ไม่สามารถส่งใบสมัครเพิ่มได้");
  const already = existing(job);
  if (already) {
    go("chat", { app: already.id });
    return announce("คุณสมัครงานนี้ไปแล้ว เปิดห้องแชทเดิมให้แล้วครับ");
  }
  const doc=data.get("document")?.name || "";
  if (job.doc && !doc) return error("แนบเอกสารก่อนส่งใบสมัคร");
  const showSetup = !studentApplications().length && !HappiUM1.hasRecommendationProfile(currentStudent());
  try {
    const res = await HappiUApi.applyJob({ jobId: job.id, doc, shared: data.getAll("share") });
    applyServerState(res.state);
    if (res.duplicate) {
      go("chat", { app: res.applicationId });
      return announce("คุณสมัครงานนี้ไปแล้ว เปิดห้องแชทเดิมให้แล้วครับ");
    }
    go(showSetup ? "application-sent" : "chat",{app:res.applicationId,submitted:true});
    announce("ส่งใบสมัครแล้ว");
  } catch (err) {
    error(err.message || "บันทึกใบสมัครไม่ได้ กรุณาลองใหม่");
  }
}
async function submitEditor(data,error,formEl) {
  const shiftErr = formEl?.querySelector("[data-shift-error]");
  if (shiftErr) shiftErr.textContent = "";
  const vals=Object.fromEntries(data);
  const old=jobBy(selected.job);
  const id=old?.id || "";
  const payType = data.get("payType") === "fixed" ? "fixed" : "hourly";
  const rate = Number(vals.rate);
  if (!Number.isFinite(rate) || rate <= 0) return error("กรอกค่าตอบแทนมากกว่า 0 บาท");
  const distance = Number(vals.distance);
  if (!Number.isFinite(distance) || distance < 0) return error("กรอกระยะทางให้ถูกต้อง");
  const title = String(vals.title || "").trim();
  const description = String(vals.description || "").trim();
  const location = String(vals.location || "").trim();
  const category = String(vals.category || "").trim();
  const required = HappiUM1.skillList(vals.requiredSkills);
  const requiredKeys = new Set(required.map(HappiUM1.skillKey));
  const skills = HappiUM1.skillList(vals.skills).filter(skill => !requiredKeys.has(HappiUM1.skillKey(skill))).join(", ");
  const requiredSkills = required.join(", ");
  const requiredMajor = String(vals.requiredMajor || "").trim();
  const deadline = String(vals.deadline || "").trim();
  if (!title || !description || !location || !category || !deadline) {
    return error("กรอกชื่องาน หน้าที่ สถานที่ หมวดงาน และวันปิดรับก่อนบันทึก");
  }
  const shiftResult = HappiUM2.parseAndValidateShifts(formEl || data, id || newId("job"), old?.shifts);
  if (!shiftResult.ok) {
    if (shiftErr) shiftErr.textContent = shiftResult.error;
    return error(shiftResult.error);
  }
  try {
    const res = await HappiUApi.saveJob({
      id,
      title,
      kind: vals.kind,
      jobType: vals.kind === "online" ? "online" : "part-time",
      category,
      location,
      payType,
      rate,
      distance,
      description,
      skills,
      requiredSkills,
      requiredMajor,
      deadline,
      doc: vals.doc === "yes",
      shifts: shiftResult.shifts
    });
    applyServerState(res.state);
    go("home");
    announce("บันทึกฉบับร่างแล้ว");
  } catch (err) {
    error(err.message || "บันทึกประกาศไม่สำเร็จ");
  }
}
function actionForm(title, explanation, action, id, label) {
  dialog.innerHTML = '<h2 id="dialog-title">' + html(title) + '</h2><p>' + html(explanation) + '</p>' +
    form("decision",'<input type="hidden" name="command" value="' + html(action) + '"><input type="hidden" name="id" value="' + html(id) + '">' + (action === "job-edits" ?
      selectField("ส่วนที่ต้องแก้","reviewField",[["general","รายละเอียดประกาศ"],["location","สถานที่หรือจุดนัดพบ"]],"general") : "") + area(label,"reason"),"ยืนยัน") +
    button("ยกเลิก","close-dialog","text-button");
  HappiUUtils.openModal(dialog);
}
async function performUnifiedLogin(identifier, password, error) {
  if (!identifier || !password) return error("กรอกรหัสประจำตัวหรืออีเมล และรหัสผ่านให้ครบ");
  try {
    const res = await HappiUApi.login(identifier, password);
    HappiUApi.setToken(res.token);
    applyServerState(res.state, res.user);
    const { after, ...params } = selected;
    if (res.user.role === "student" && after) {
      if (after === "apply" && !active(jobBy(params.job) || {})) {
        go("detail", { job: params.job });
        return announce("ประกาศนี้ปิดรับแล้ว");
      }
      go(after, params);
    } else {
      filters = emptyFilters();
      go("home");
    }
    announce("เข้าสู่ระบบในฐานะ " + names[res.user.role] + " แล้ว");
  } catch (err) {
    if (err.data?.verificationRequired) {
      pendingEmail = err.data.email || identifier;
      demoMail = err.data.devMail || null;
      loginMode = "verify";
      render(false);
      return announce(err.message);
    }
    error(err.message || "เข้าสู่ระบบไม่สำเร็จ");
  }
}
async function fileToDataUrl(file, maxBytes = 5 * 1024 * 1024) {
  if (!file || !file.name) return "";
  if (!["image/jpeg","image/png","image/webp"].includes(file.type) || file.size > maxBytes) {
    throw new Error("รองรับเฉพาะรูป JPG, PNG หรือ WebP ขนาดไม่เกิน " + Math.round(maxBytes / (1024 * 1024)) + " MB");
  }
  return await new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result);
    reader.onerror = () => reject(new Error("ไม่สามารถอ่านไฟล์รูปได้"));
    reader.readAsDataURL(file);
  });
}

async function saveTutor(data, error) {
  if (!canPostTutor()) return error("เข้าสู่ระบบด้วยรหัสนิสิตก่อนลงประกาศ");
  const old = tutorBy(selected.tutor);
  if (selected.tutor && old?.owner !== state.studentId) return error("แก้ได้เฉพาะประกาศของตัวเอง");
  const values = tutorFields(data, ["subject", "level", "rate", "format", "experience", "bannerText"]);
  const availability = HappiUM1.selectedAvailability(data);
  if (availability === null) {
    return error("เลือกวันและช่วงเวลาว่างให้ครบ โดยให้เวลาสิ้นสุดอยู่หลังเวลาเริ่ม");
  }
  if (!availability) {
    return error("กรุณาเลือกวันและช่วงเวลาว่างอย่างน้อย 1 ช่วงเวลา");
  }
  const category = data.get("category") || tutorCategory(old || {});
  const rate = Number(values.rate);
  if (!values.subject || !values.experience || !Object.hasOwn(tutorSubjects, category) || !tutorLevels.includes(values.level) ||
      !Object.hasOwn(tutorFormats, values.format) || !Number.isInteger(rate) || rate < 0 || rate > 10000) {
    return error("กรอกข้อมูลการสอนและราคาต่อชั่วโมงให้ครบ");
  }
  try {
    const bannerFile = data.get("bannerPhoto");
    const bannerDataUrl = bannerFile?.name ? await fileToDataUrl(bannerFile, 5 * 1024 * 1024) : "";
    const res = await HappiUApi.saveTutor({
      id: old?.id || "",
      ...values,
      availability,
      category,
      rate,
      bannerDataUrl,
      removeBanner: data.get("removeBanner") === "on"
    });
    applyServerState(res.state);
    go("tutor-detail", { tutor: res.tutorId });
    announce(old ? "บันทึกการแก้ไขประกาศรับสอนแล้ว" : "เผยแพร่ประกาศรับสอนแล้ว");
  } catch (err) {
    error(err.message || "บันทึกประกาศไม่ได้ กรุณาลองใหม่");
  }
}

async function requestTutor(data, error, formEl) {
  const tutor = tutorBy(selected.tutor);
  if (!tutor || (canPostTutor() && tutor.owner === state.studentId)) return error("เปิดประกาศของติวเตอร์ที่ต้องการติดต่อ");
  const fields = tutorFields(data, ["name", "contact", "message"]);
  const availability = HappiUM1.selectedAvailability(data);
  if (availability === null) {
    return error("เลือกวันและช่วงเวลาที่สะดวกเรียนให้ครบ โดยให้เวลาสิ้นสุดอยู่หลังเวลาเริ่ม");
  }
  if (!availability) {
    return error("กรุณาเลือกวันและช่วงเวลาที่สะดวกเรียนอย่างน้อย 1 ช่วงเวลา");
  }
  if (Object.values(fields).some(value => !value)) return error("กรอกชื่อ ช่องทางติดต่อ และหัวข้อที่อยากเรียนให้ครบ");
  const payload = {
    ...fields,
    message: ("วันเวลาที่สะดวก: " + availability + "\n" + fields.message).slice(0, 600)
  };
  try {
    const res = await HappiUApi.requestTutor(tutor.id, payload);
    applyServerState(res.state);
    formEl.reset();
    const receipt = document.createElement("p");
    receipt.className = "callout good";
    receipt.tabIndex = -1;
    receipt.textContent = "ส่งคำขอติดต่อติวเตอร์แล้ว ติวเตอร์จะเห็นข้อความในระบบ";
    formEl.replaceWith(receipt);
    receipt.focus();
  } catch (err) {
    error(err.message || "ส่งคำขอไม่ได้ กรุณาลองใหม่");
  }
}

async function submitTutorReview(data, error) {
  const tutorId = String(data.get("tutorId") || selected.tutor || "").trim();
  const reviewerName = String(data.get("reviewerName") || "").trim();
  const rating = Number(data.get("rating"));
  const comment = String(data.get("comment") || "").trim();
  if (!reviewerName || !comment) return error("กรอกชื่อและข้อความรีวิวให้ครบ");
  try {
    const res = await HappiUApi.reviewTutor(tutorId, { reviewerName, rating, comment });
    applyServerState(res.state);
    render(false);
    announce("ส่งรีวิวให้ติวเตอร์แล้ว");
  } catch (err) {
    error(err.message || "ส่งรีวิวไม่สำเร็จ");
  }
}

const forms = {
  async "unified-login"(data, error) {
    const identifier = String(data.get("identifier") || "").trim();
    const password = String(data.get("password") || "");
    await performUnifiedLogin(identifier, password, error);
  },
  async "unified-register"(data, error) {
    const payload = {
      accountType: String(data.get("accountType") || "student"),
      email: String(data.get("email") || "").trim().toLowerCase(),
      name: String(data.get("name") || "").trim(),
      password: String(data.get("password") || ""),
      faculty: String(data.get("faculty") || "").trim(),
      major: String(data.get("major") || "").trim(),
      year: Number(data.get("year") || 1),
      type: String(data.get("type") || "near"),
      acceptPrivacy: data.get("acceptPrivacy") === "on"
    };
    if (!payload.email || !payload.name || !payload.password) return error("กรอกข้อมูลให้ครบถ้วน");
    if (payload.accountType === "student" && !/@nu\.ac\.th$/i.test(payload.email)) return error("นิสิตต้องใช้อีเมล @nu.ac.th");
    if (!payload.acceptPrivacy) return error("กรุณารับทราบประกาศความเป็นส่วนตัว");
    try {
      const res = await HappiUApi.register(payload);
      pendingEmail = res.email || payload.email;
      demoMail = res.devMail || null;
      loginMode = "verify";
      render(false);
      announce("ส่งรหัสยืนยันไปที่อีเมลแล้ว");
    } catch (err) {
      error(err.message || "สมัครสมาชิกไม่สำเร็จ");
    }
  },
  async "verify-email"(data, error) {
    const code = String(data.get("code") || "").replace(/\D/g, "");
    if (code.length !== 6) return error("กรอกรหัส 6 หลัก");
    try {
      const res = await HappiUApi.verifyEmail(pendingEmail, code);
      HappiUApi.setToken(res.token);
      pendingEmail = "";
      demoMail = null;
      loginMode = "login";
      applyServerState(res.state, res.user);
      filters = emptyFilters();
      go("home");
      announce(res.user.role === "employer" ? "ยืนยันอีเมลแล้ว บัญชีผู้จ้างรอเจ้าหน้าที่ตรวจสอบ" : "ยืนยันอีเมลและเข้าสู่ระบบแล้ว");
    } catch (err) {
      error(err.message || "ยืนยันไม่สำเร็จ");
    }
  },
  async "delete-account"(data, error) {
    if (data.get("confirm") !== "on") return error("กรุณายืนยันว่าเข้าใจว่าลบแล้วกู้คืนไม่ได้");
    try {
      await HappiUApi.deleteAccount(String(data.get("password") || ""));
      HappiUApi.setToken("");
      resetAuthSessionState();
      go("landing");
      announce("ลบบัญชีและข้อมูลของคุณแล้ว");
    } catch (err) {
      error(err.message || "ลบบัญชีไม่สำเร็จ");
    }
  },
  "recommendation-step1"(data, error) {
    const skills = HappiUM1.skillList(data.get("skills")).join(", ");
    if (!skills) return error("กรุณาเลือกหรือเพิ่มทักษะอย่างน้อย 1 อย่างก่อนกดถัดไป");
    go("recommendation-setup", { ...selected, setupStep: 2, draftSkills: skills });
  },
  async "recommendation-setup"(data,error) {
    if (role !== "student" || !state.signedIn) return;
    const skills = HappiUM1.skillList(data.get("skills") || selected.draftSkills || currentStudent()?.skills).join(", ");
    const interests = data.getAll("interests");
    const availability = selectedAvailability(data);
    if (!skills) return error("เลือกทักษะอย่างน้อย 1 อย่าง");
    if (!availability) return error("กรุณาเลือกวันและช่วงเวลาที่สะดวกอย่างน้อย 1 ช่วงเวลา โดยให้เวลาสิ้นสุดอยู่หลังเวลาเริ่ม");
    try {
      const res = await HappiUApi.updateStudentProfile({ skills, interests, availability, hideSkillsBanner: false });
      applyServerState(res.state);
      go("home",{showRecommendations:true});
      announce("บันทึกข้อมูลทักษะและความสนใจสำหรับแนะนำงานแล้ว");
    } catch (err) {
      error(err.message || "บันทึกข้อมูลไม่ได้ กรุณาลองใหม่");
    }
  },
  "tutor-search": filterTutors,
  "tutor-editor": saveTutor,
  "tutor-contact": requestTutor,
  "tutor-review": submitTutorReview,
  async "ai-schedule"(data, error, formEl) {
    if (role !== "student" || !state.signedIn) return;
    const text = String(data.get("text") || "").trim();
    const mode = String(data.get("mode") || "merge");
    const imgFile = data.get("scheduleImage");
    const submitBtn = formEl?.querySelector('button[type="submit"]');
    if (submitBtn) { submitBtn.disabled = true; submitBtn.textContent = "AI กำลังวิเคราะห์..."; }
    try {
      const imageDataUrl = imgFile?.name ? await fileToDataUrl(imgFile, 6 * 1024 * 1024) : "";
      const res = await HappiUApi.aiParseSchedule({ text, imageDataUrl, mode });
      applyServerState(res.state);
      render(false);
      announce("AI เพิ่ม " + res.addedCount + " วิชาลงตารางแล้ว (ลากวางจัดใหม่ได้)");
    } catch (err) {
      error(err.message || "AI วิเคราะห์ตารางเรียนไม่สำเร็จ");
    } finally {
      if (submitBtn) { submitBtn.disabled = false; submitBtn.innerHTML = '<img class="icon-3d-btn" src="img/icons-3d/ai-sparkle.png" alt="">ให้ AI สร้างตารางเรียน'; }
    }
  },
  async "add-schedule-class"(data, error) {
    if (role !== "student" || !state.signedIn) return;
    const day = String(data.get("day") || "").trim();
    const course = String(data.get("course") || "").trim();
    const start = String(data.get("start") || "").trim();
    const end = String(data.get("end") || "").trim();
    const code = String(data.get("code") || "").trim() || "COURSE";
    const room = String(data.get("room") || "").trim();
    if (!day || !course || !start || !end || start >= end) {
      return error("กรุณากรอกวัน ชื่อวิชา และเวลาสิ้นสุดต้องอยู่หลังเวลาเริ่ม");
    }
    try {
      const current = Array.isArray(currentStudent()?.schedule) ? currentStudent().schedule : [];
      const next = [...current, { id: newId("cls"), day, start, end, course, code, room, section: "1" }];
      const res = await HappiUApi.saveStudentSchedule(next);
      applyServerState(res.state);
      render(false);
      announce("เพิ่มวิชา " + course + " ลงในตารางเรียนแล้ว");
    } catch (err) {
      error(err.message || "เพิ่มวิชาเรียนไม่สำเร็จ");
    }
  },
  "landing-search"(data) {
    const q = String(data.get("q") || "").trim();
    filters = {...emptyFilters(), q};
    go("home");
  },
  async "update-hiring"(data,error) {
    const app = appBy(data.get("application"));
    if (!canUpdateHiring(app)) return error("เปลี่ยนสถานะใบสมัครนี้ไม่ได้");
    const stage = data.get("stage");
    if (!Object.hasOwn(hiringStages,stage)) return error("เลือกสถานะการสมัคร");
    const note = String(data.get("note") || "").trim();
    if (note.length > 600) return error("หมายเหตุต้องยาวไม่เกิน 600 ตัวอักษร");
    let interview = null;
    if (stage === "interview") {
      interview = {mode:"chat"};
      if (data.get("meetingMode") === "scheduled") {
        const when = String(data.get("meetingTime") || "");
        const place = String(data.get("meetingPlace") || "").trim();
        if (!when || !Number.isFinite(Date.parse(when)) || !place) return error("ระบุวัน เวลา และสถานที่สัมภาษณ์ให้ครบ");
        interview = {mode:"scheduled",when,place};
      }
    }
    try {
      const res = await HappiUApi.updateHiring(app.id, { stage, note, interview });
      applyServerState(res.state);
      dialog.close();
      render(false);
      announce(stage === "hired" ? "รับเข้าทำงานแล้ว ตารางงานและหน้าเช็กอินฝั่งนิสิตอัปเดตแล้ว" : "บันทึกสถานะการสมัครแล้ว");
    } catch (err) {
      error(err.message || "อัปเดตสถานะไม่สำเร็จ");
    }
  },
  search(data) { filters.q=String(data.get("q")).trim(); render(false); main.querySelector('input[type=search]')?.focus(); },
  application:submitApplication,
  "job-editor":submitEditor,
  "chat-message"(data, error, formEl) {
    const app = appBy(selected.app);
    if (!canChat(app)) return error("เปิดห้องนี้จากใบสมัครของคุณ");
    const rawText = String(data.get("message") || "");
    const message = rawText.trim();
    const file = data.get("attachment");
    if ((!message && !file?.name) || message.length > 1000) return error("พิมพ์ข้อความไม่เกิน 1,000 ตัวอักษร หรือเลือกรูป");
    return sendChatPayload(app, { text: message, file }, formEl, { error, preserveDraft: false });
  },
  async "shift-offer"(data,error) {
    const app=appBy(data.get("application"));
    if (!canOffer(app)) return error("ส่งข้อเสนอสำหรับใบสมัครนี้ไม่ได้");
    const shift=offerableShifts(app).find(shift=>shift.id===data.get("shift"));
    if (!shift) return error("เลือกเวลาทำงานว่างที่ไม่ชนตารางเรียนของนิสิต");
    try {
      const res = await HappiUApi.sendOffer(app.id, shift.id);
      applyServerState(res.state);
      dialog.close();
      render(false);
      announce("ส่งข้อเสนอเวลาทำงานให้นิสิตแล้ว");
    } catch (err) {
      error(err.message || "ส่งข้อเสนอไม่สำเร็จ");
    }
  },
  async "student-profile"(data,error) {
    if (role !== "student" || !state.signedIn) return;
    const availability = selectedAvailability(data);
    if (availability === null) return error("เลือกวันและเวลาให้ครบ โดยให้เวลาสิ้นสุดอยู่หลังเวลาเริ่ม");
    const payload = {
      nick: String(data.get("nick") || "").trim(),
      faculty: String(data.get("faculty") || "").trim(),
      major: String(data.get("major") || "").trim(),
      intro: String(data.get("intro") || "").trim(),
      experience: String(data.get("experience") || "").trim(),
      availability,
      skills: HappiUM1.skillList(data.get("skills")).join(", "),
      interests: data.getAll("interests").map(item => String(item).trim()).filter(Boolean),
      removePhoto: data.get("remove-photo") === "on"
    };
    try {
      const image = data.get("photo");
      if (image?.name) {
        payload.photoDataUrl = await fileToDataUrl(image, 5 * 1024 * 1024);
      }
      const res = await HappiUApi.updateStudentProfile(payload);
      applyServerState(res.state);
      render(false);
      announce("บันทึกโปรไฟล์และรูปแล้ว");
    } catch (err) {
      error(err.message || "บันทึกโปรไฟล์ไม่สำเร็จ");
    }
  },
  async "shift-review"(data,error) {
    const appId = String(data.get("appId") || "").trim();
    const rating = Number(data.get("rating"));
    const comment = String(data.get("comment") || "").trim();
    try {
      const res = await HappiUApi.submitReview(appId, rating, comment);
      applyServerState(res.state);
      render(false);
      announce(role === "student" ? "ส่งผลประเมินงานแล้ว" : "ส่งผลประเมินนิสิตแล้ว");
    } catch (err) {
      error(err.message || "ส่งผลประเมินไม่สำเร็จ");
    }
  },
  async "employer-profile"(data, error) {
    if (role !== "employer") return;
    try {
      const res = await HappiUApi.updateEmployerProfile({
        contact: String(data.get("contact") || "").trim(),
        document: data.get("document")?.name || ""
      });
      applyServerState(res.state);
      render(false);
      announce("ส่งข้อมูลให้เจ้าหน้าที่ตรวจแล้ว");
    } catch (err) {
      error(err.message || "บันทึกข้อมูลผู้จ้างไม่สำเร็จ");
    }
  },
  async "new-report"(data,error) {
    const detail=String(data.get("detail") || "").trim();
    if (!detail) return error("ระบุรายละเอียดก่อนส่งเรื่อง");
    try {
      const res = await HappiUApi.createReport({
        jobId: selected.job,
        reason: data.get("reason"),
        detail,
        attachment: data.get("attachment")?.name || ""
      });
      applyServerState(res.state);
      go("reports");
      announce("ส่งเรื่องให้มหาวิทยาลัยแล้ว");
    } catch (err) {
      error(err.message || "ส่งเรื่องไม่สำเร็จ");
    }
  },
  async "reply-report"(data,error) {
    const reply=String(data.get("reply") || "").trim();
    if (!reply) return error("กรอกคำชี้แจงก่อนส่ง");
    try {
      const res = await HappiUApi.replyReport(data.get("report"), reply);
      applyServerState(res.state);
      render(false);
      announce("ส่งคำชี้แจงแล้ว");
    } catch (err) {
      error(err.message || "ส่งคำชี้แจงไม่สำเร็จ");
    }
  },
  async "pay-session"(data, error, formEl) {
    const sessionId = String(data.get("sessionId") || "").trim();
    const fileInput = formEl?.querySelector('input[name="slip"]');
    const file = fileInput?.files?.[0] || data.get("slip");
    if (!sessionId) return error("ไม่พบรหัสรอบการทำงาน");
    if (!file || !file.size) {
      return error("กรุณาอัปโหลดรูปภาพสลิปโอนเงิน (JPG, PNG หรือ WebP)");
    }
    if (!["image/jpeg", "image/png", "image/webp"].includes(file.type)) {
      return error("รองรับเฉพาะรูปภาพสลิป JPG, PNG หรือ WebP เท่านั้น");
    }
    if (file.size > 8 * 1024 * 1024) {
      return error("ไฟล์สลิปต้องมีขนาดไม่เกิน 8 MB");
    }
    const submitBtn = formEl?.querySelector('button[type="submit"]');
    const origText = submitBtn ? submitBtn.textContent : "";
    if (submitBtn) {
      submitBtn.disabled = true;
      submitBtn.textContent = "กำลังอัปโหลดสลิป...";
    }
    try {
      const res = await HappiUApi.paySession(sessionId, file);
      if (res?.state) applyServerState(res.state);
      dialog.close();
      render(false);
      announce("บันทึกการจ่ายเงินและอัปโหลดสลิปแล้ว");
    } catch (err) {
      error(err.message || "อัปโหลดสลิปโอนเงินไม่สำเร็จ");
    } finally {
      if (submitBtn) {
        submitBtn.disabled = false;
        submitBtn.textContent = origText;
      }
    }
  },
  async decision(data,error) {
    const id=data.get("id"), reason=String(data.get("reason") || "").trim();
    const command=data.get("command");
    if (!reason && command !== "resign-confirm") return error("กรอกข้อมูลก่อนยืนยัน");
    try {
      let res;
      if (command === "job-edits" || command === "job-reject") {
        res = await HappiUApi.adminJobDecision(id, command === "job-edits" ? "edits" : "reject", reason);
      } else if (command === "employer-update") {
        res = await HappiUApi.adminEmployerDecision(id, "update", reason);
      } else if (command === "resign-confirm") {
        res = await HappiUApi.resignJob(id, reason);
      } else if (command === "request-reply" || command === "close-report" || command === "pause-report") {
        const mapped = command === "request-reply" ? "request-reply" : command === "pause-report" ? "pause" : "close";
        res = await HappiUApi.adminReportDecision(id, mapped, reason);
      }
      if (res?.state) applyServerState(res.state);
      dialog.close();
      render(false);
      announce(command === "resign-confirm" ? "แจ้งลาออกจากงานแล้ว ประวัติและรายได้รอบเดิมยังอยู่ครบ" : "บันทึกผลแล้ว");
    } catch (err) {
      error(err.message || "ดำเนินการไม่สำเร็จ");
    }
  }
};
function syncShiftEditorRows(listEl) {
  if (!listEl) return;
  const rows = Array.from(listEl.querySelectorAll("[data-shift-row]"));
  rows.forEach((rowEl, idx) => {
    rowEl.dataset.shiftIndex = String(idx);
    const titleEl = rowEl.querySelector(".shift-editor-header strong");
    if (titleEl) titleEl.textContent = "กะที่ " + (idx + 1);
    const rmBtn = rowEl.querySelector('[data-action="remove-shift-row"]');
    if (rmBtn) {
      rmBtn.dataset.shiftIndex = String(idx);
      rmBtn.disabled = rows.length <= 1;
      if (rows.length <= 1) rmBtn.setAttribute("aria-disabled", "true");
      else rmBtn.removeAttribute("aria-disabled");
    }
  });
}
function openProfileSection(index) {
  const section = main.querySelectorAll("details.profile-section")[index];
  if (!section) return;
  section.open = true;
  section.scrollIntoView({ block: "start" });
  section.querySelector("summary")?.focus({ preventScroll: true });
}
function setFilterSheet(open) {
  filterSheetOpen = open;
  document.body.classList.toggle("filter-sheet-open", open);
  const sheet = main.querySelector("#filter-sheet");
  main.querySelector(".filter-open")?.setAttribute("aria-expanded", String(open));
  if (open) {
    const extra = sheet?.querySelector(".extra-filters");
    if (extra) extra.open = true;
    sheet?.querySelector(".period-choice, select")?.focus({ preventScroll: true });
  } else {
    main.querySelector(".filter-open")?.focus({ preventScroll: true });
  }
}
const operations = {
  "toggle-nav"() {
    if (page === "chat") {
      chatNavOpen = !chatNavOpen;
    } else {
      navCollapsed = !navCollapsed;
    }
    mainNav();
  },
  "auth-mode"(mode) {
    if (mode !== "login" && mode !== "register") return;
    loginMode = mode;
    render(false);
  },
  "register-type"(type) {
    if (type !== "student" && type !== "employer") return;
    registerType = type;
    render(false);
  },
  "toggle-demo-picker"() {
    const body = document.querySelector("[data-demo-picker-body]");
    const btn = document.querySelector('[data-action="toggle-demo-picker"]');
    if (!body || !btn) return;
    const open = body.hidden; // currently hidden -> open it
    body.hidden = !open;
    btn.setAttribute("aria-expanded", String(open));
    btn.textContent = open ? "ซ่อนตัวเลือก" : "แสดงตัวเลือก";
    try { localStorage.setItem("happiu.demoPickerOpen", open ? "1" : "0"); } catch { /* private mode: state just won't persist */ }
  },
  async "demo-timetable"(id) {
    if (role !== "student" || !state.signedIn) return announce("เข้าสู่ระบบเป็นนิสิตก่อนใช้งานตารางเรียน");
    const mode = document.querySelector('form[data-form="ai-schedule"] select[name="mode"]')?.value === "replace" ? "replace" : "merge";
    const buttons = [...document.querySelectorAll('[data-action="demo-timetable"]')];
    buttons.forEach(b => { b.disabled = true; });
    try {
      const res = await HappiUApi.aiParseSchedule({ demoId: id, mode });
      applyServerState(res.state);
      render(false);
      // The schedule is already saved to the account; bring the grid into view so the result is visible.
      const board = document.querySelector("[data-tt2d-root]");
      if (board) {
        board.scrollIntoView({ behavior: "smooth", block: "start" });
        board.classList.add("is-flash");
        setTimeout(() => board.classList.remove("is-flash"), 1800);
      }
      announce(res.addedCount
        ? "สร้างตารางเรียนในบัญชีของคุณตามรูปที่เลือกแล้ว เพิ่ม " + res.addedCount + " วิชา (ลากวางจัดใหม่ได้)"
        : "ตารางนี้มีอยู่ในบัญชีของคุณครบแล้ว ไม่มีวิชาเพิ่ม");
    } catch (err) {
      buttons.forEach(b => { b.disabled = false; });
      announce("สร้างตารางจากรูปตัวอย่างไม่สำเร็จ: " + (err.message || "ลองใหม่อีกครั้ง"));
    }
  },
  async "resend-code"() {
    if (!pendingEmail) return;
    try {
      const res = await HappiUApi.resendCode(pendingEmail);
      if (res.devMail) { demoMail = res.devMail; render(false); }
      announce(res.message || "ส่งรหัสใหม่แล้ว");
    } catch (err) {
      announce(err.message || "ส่งรหัสใหม่ไม่สำเร็จ");
    }
  },
  async "quick-login"(roleKey) {
    const account = QUICK_LOGIN_ACCOUNTS.find(item => item.role === roleKey);
    if (!account) return;
    const formEl = main.querySelector('form[data-form="unified-login"]');
    const idInput = formEl?.querySelector('input[name="identifier"]');
    const pwInput = formEl?.querySelector('input[name="password"]');
    if (idInput) idInput.value = account.identifier;
    if (pwInput) pwInput.value = account.password;
    const errorEl = formEl?.querySelector("[data-form-error]");
    const setError = msg => {
      if (errorEl) errorEl.textContent = msg;
      announce(msg);
    };
    if (errorEl) errorEl.textContent = "";
    const controls = main.querySelectorAll('.quick-login-card, form[data-form="unified-login"] button[type="submit"]');
    controls.forEach(btn => { btn.disabled = true; });
    try {
      await performUnifiedLogin(account.identifier, account.password, setError);
    } finally {
      if (page === "login") {
        controls.forEach(btn => { btn.disabled = false; });
      }
    }
  },
  "setup-step-back"() {
    go("recommendation-setup", { ...selected, setupStep: 1 });
  },
  async "dismiss-skills-banner"() {
    if (role !== "student" || !state.signedIn) return;
    try {
      const res = await HappiUApi.updateStudentProfile({ hideSkillsBanner: true });
      applyServerState(res.state);
      render(false);
      announce("ซ่อนส่วนเพิ่มทักษะแล้ว (แก้ไขได้ตลอดที่หน้าโปรไฟล์)");
    } catch (err) {
      announce(err.message || "ดำเนินการไม่สำเร็จ");
    }
  },
  "delete-tutor"(id) {
    const tutor = tutorBy(id);
    if (!tutor || !canPostTutor() || tutor.owner !== state.studentId) return;
    showDialog(
      "ยืนยันการลบประกาศรับสอน",
      "<p>ต้องการลบประกาศ <strong>" + html(tutor.subject) + "</strong> ออกจากระบบใช่หรือไม่? การลบไม่สามารถย้อนกลับได้</p>",
      button("ยืนยันลบประกาศ", "confirm-delete-tutor", "danger", tutor.id)
    );
  },
  async "confirm-delete-tutor"(id) {
    try {
      const res = await HappiUApi.deleteTutor(id);
      applyServerState(res.state);
      dialog.close();
      go("tutors");
      announce("ลบประกาศรับสอนแล้ว");
    } catch (err) {
      dialog.close();
      announce(err.message || "ลบประกาศไม่สำเร็จ");
    }
  },
  "photo-check-in"(appId) {
    const app = appBy(appId);
    if (!studentOwns(app) || app.status !== "accepted") return;
    const job = jobBy(app.job);
    HappiUPhotoCheckin.openPhotoCheckinModal(dialog, {
      mode: "check-in",
      jobTitle: job?.title || "งานพาร์ตไทม์",
      location: job?.location || "มหาวิทยาลัยนเรศวร",
      studentName: currentStudent()?.name || "นิสิต มน.",
      onConfirm: async (photoDataUrl, note) => {
        const res = await HappiUApi.checkIn(app.id, photoDataUrl, note);
        applyServerState(res.state);
        render(false);
        announce("เช็กอินเข้างานแล้ว");
      }
    });
  },
  "photo-check-out"(sessionId) {
    const ws = (state.workSessions || []).find(s => s.id === sessionId);
    const app = ws ? appBy(ws.applicationId) : null;
    if (!ws || !app || !studentOwns(app)) return;
    const job = jobBy(app.job);
    HappiUPhotoCheckin.openPhotoCheckinModal(dialog, {
      mode: "check-out",
      jobTitle: job?.title || "งานพาร์ตไทม์",
      location: job?.location || "มหาวิทยาลัยนเรศวร",
      studentName: currentStudent()?.name || "นิสิต มน.",
      onConfirm: async (photoDataUrl, note) => {
        const res = await HappiUApi.checkOut(ws.id, photoDataUrl, note);
        applyServerState(res.state);
        render(false);
        announce("เช็กเอาต์ออกงานแล้ว ส่งชั่วโมงให้ผู้จ้างรับรองแล้ว");
      }
    });
  },
  "view-work-photo"(url) {
    if (!validPhoto(url)) return;
    showDialog("ภาพยืนยันเวลาเข้า–ออกงาน", '<img class="chat-photo-full" src="' + html(url) + '" alt="ภาพถ่ายพร้อมลายน้ำวันเวลา">');
  },
  "view-payment-slip"(url) {
    if (!validPhoto(url)) return;
    showDialog("สลิปโอนเงินค่าจ้าง", '<img class="chat-photo-full" src="' + html(url) + '" alt="สลิปโอนเงินค่าจ้าง">');
  },
  async "approve-session"(sessionId) {
    try {
      const res = await HappiUApi.approveSession(sessionId);
      applyServerState(res.state);
      render(false);
      announce("รับรองชั่วโมงทำงานรอบนี้แล้ว");
    } catch (err) {
      announce(err.message || "รับรองชั่วโมงไม่สำเร็จ");
    }
  },
  "pay-session"(sessionId) {
    const ws = (state.workSessions || []).find(s => s.id === sessionId);
    const app = ws ? appBy(ws.applicationId) : null;
    if (!ws || !app || !ownsApplication(app) || ws.status !== "approved") return;
    const job = jobBy(app.job);
    const summaryHtml =
      '<div class="pay-slip-summary">' +
        '<div><span>นิสิต</span><strong>' + html(applicantName(app)) + '</strong></div>' +
        '<div><span>งาน</span><strong>' + html(job?.title || "งานพาร์ตไทม์") + '</strong></div>' +
        '<div><span>ชั่วโมงทำงาน</span><strong>' + html(ws.hours) + ' ชม.</strong></div>' +
        '<div><span>ยอดค่าจ้างที่จ่าย</span><strong class="pay-slip-amount">' + html(currency(ws.amount)) + '</strong></div>' +
      '</div>';
    const slipInputHtml =
      '<div class="pay-slip-upload-box">' +
        '<label class="field pay-slip-file-label" for="pay-slip-file-input">' +
          '<span class="pay-slip-file-title">แนบรูปภาพสลิปโอนเงิน (จำเป็น)</span>' +
          '<input id="pay-slip-file-input" type="file" name="slip" accept="image/jpeg,image/png,image/webp" required>' +
          '<small class="helper">รองรับเฉพาะไฟล์ JPG, PNG หรือ WebP ขนาดไม่เกิน 8 MB</small>' +
        '</label>' +
        '<p class="helper pay-slip-file-meta" data-slip-meta hidden></p>' +
        '<div class="pay-slip-preview-wrap" data-slip-preview-wrap hidden>' +
          '<img class="slip-upload-preview" data-slip-preview alt="ตัวอย่างสลิปโอนเงินที่เลือก">' +
        '</div>' +
      '</div>';
    dialog.innerHTML =
      '<div class="pay-slip-modal">' +
        '<h2 id="dialog-title">อัปโหลดสลิปโอนเงินค่าจ้าง</h2>' +
        '<p class="helper">แนบรูปภาพสลิปการโอนเงินเพื่อยืนยันการจ่ายค่าตอบแทนให้แก่นิสิต (ไม่ต้องกรอกเลขอ้างอิง)</p>' +
        summaryHtml +
        form("pay-session",
          '<input type="hidden" name="sessionId" value="' + html(ws.id) + '">' +
          slipInputHtml,
          "ยืนยันการจ่ายเงินและส่งสลิป") +
        button("ยกเลิก", "close-dialog", "text-button") +
      '</div>';
    HappiUUtils.openModal(dialog);
  },
  "resign-job"(appId) {
    const app = appBy(appId);
    if (!studentOwns(app) || app.status !== "accepted") return;
    const job = jobBy(app.job);
    dialog.innerHTML = '<h2 id="dialog-title">ยืนยันการแจ้งลาออก</h2>' +
      '<p>ต้องการแจ้งลาออกจากงาน <strong>' + html(job?.title || "งานนี้") + '</strong> ใช่หรือไม่? ระบบจะหยุดการเช็กอินรอบใหม่ แต่ยังเก็บประวัติการทำงานและยอดเงินที่รอรับรอง/จ่ายแล้วไว้ครบถ้วน</p>' +
      form("decision",
        '<input type="hidden" name="command" value="resign-confirm">' +
        '<input type="hidden" name="id" value="' + html(app.id) + '">' +
        area("เหตุผลการลาออก (แจ้งให้ผู้จ้างทราบในแชท)", "reason", "", false),
        "ยืนยันแจ้งลาออก") +
      button("ยกเลิก", "close-dialog", "text-button");
    HappiUUtils.openModal(dialog);
  },
  "landing-browse"() {
    filters = emptyFilters();
    go("home");
  },
  "landing-step-go"(target) {
    if (target === "home") {
      filters = emptyFilters();
      go("home");
      return;
    }
    if (target === "schedule" || target === "work") {
      if (state.signedIn && role === "student") {
        go(target);
      } else {
        go("login");
        announce(target === "schedule"
          ? "เข้าสู่ระบบนิสิตเพื่อใส่ตารางเรียนและดูงานที่ไม่ชนคาบ"
          : "เข้าสู่ระบบนิสิตเพื่อสมัครงานและเช็กอินบันทึกเวลาทำงาน");
      }
    }
  },
  "landing-browse-kind"(kind) {
    if (!Object.hasOwn(groups,kind)) return;
    filters = {...emptyFilters(), kind};
    go("home");
  },
  "landing-kind"(kind) {
    if (page !== "landing" || (kind !== "all" && !Object.hasOwn(groups,kind))) return;
    selected.landingKind = kind;
    render(false);
    main.querySelector('.landing-pin-filters [aria-pressed="true"]')?.focus();
  },
  "review-company"(id) { if(role === "admin" && state.employers[id]) go("profile",{company:id}); },
  "company-queue"(id) { if(role === "admin") go("profile",{queue:id}); },
  "chat-photo":showChatPhoto,
  "edit-hiring":openHiringDialog,
  detail:id=>go("detail",{job:id}),
  "job-location":id=>go("detail",{job:id,showWorkplace:true}),
  "tutor-detail":id=>go("tutor-detail",{tutor:id}),
  "edit-tutor":id=>go("tutor-editor",{tutor:id}),
  "tutor-scope"(id) {
    if (page !== "tutors") return;
    selected.tutorScope = id === "mine" ? "mine" : "all";
    render(false);
  },
  "tutor-quick-cat":id=>go("tutors",{criteria:{...(selected.criteria||{q:"",category:"",level:"",format:"",max:""}),category:id}}),
  "schedule-view"(id) {
    if (page !== "schedule" || !Object.hasOwn(scheduleViews,id)) return;
    selected.mode = id;
    render(false);
    main.querySelector(".schedule-tabs [aria-pressed=true]")?.focus();
  },
  "dismiss-schedule-hint"() {
    if (page !== "schedule") return;
    selected.hideScheduleHint = true;
    render(false);
  },
  "toggle-schedule-edit"() {
    if (page !== "schedule") return;
    selected.scheduleEditMode = !selected.scheduleEditMode;
    if (selected.scheduleEditMode) {
      selected.hideScheduleHint = false;
      selected.scheduleEditBackup = JSON.parse(JSON.stringify(currentStudent()?.schedule || []));
    } else {
      selected.scheduleEditBackup = null; // "เสร็จสิ้น" keeps the changes
    }
    render(false);
    announce(selected.scheduleEditMode ? "เปิดโหมดแก้ไขตารางเรียนแล้ว — ลากย้ายหรือลบวิชาได้" : "ล็อกตารางเรียนกลับสู่โหมดดูปกติแล้ว");
  },
  async "cancel-schedule-edit"() {
    if (page !== "schedule" || !selected.scheduleEditMode) return;
    const backup = selected.scheduleEditBackup;
    const current = currentStudent()?.schedule || [];
    const changed = Array.isArray(backup) && JSON.stringify(backup) !== JSON.stringify(current);
    if (changed) {
      try {
        const res = await HappiUApi.saveStudentSchedule(backup);
        applyServerState(res.state);
      } catch (err) {
        return announce("ยกเลิกการแก้ไขไม่สำเร็จ: " + (err.message || "ลองใหม่อีกครั้ง"));
      }
    }
    selected.scheduleEditMode = false;
    selected.scheduleEditBackup = null;
    render(false);
    announce(changed ? "ยกเลิกการแก้ไขแล้ว ตารางกลับเป็นเหมือนก่อนแก้ไข" : "ไม่มีการแก้ไขให้ยกเลิก ออกจากโหมดแก้ไขแล้ว");
  },
  "schedule-day"(day) {
    if (page !== "schedule" || !weekDays.includes(day)) return;
    selected.day = day;
    render(false);
    main.querySelector(".schedule-days [aria-pressed=true]")?.focus({ preventScroll: true });
  },
  "return-to-apply"() {
    if (selected.returnTo) go("apply",selected.returnTo);
  },
  "apply-job":id=>go("apply",{job:id}),
  offer:id=>go("offer",{app:id}),
  chat(id) {
    const target = appBy(id);
    if (canChat(target)) {
      mobileChatView = "thread";
      markChatThreadRead(target);
      go("chat",{app:id});
    }
  },
  "chat-exit"() {
    const back = chatReturn && chatReturn.page !== "chat" ? chatReturn : null;
    chatReturn = null;
    go(back ? back.page : "home", back ? back.params : {});
  },
  "chat-back"() {
    mobileChatView = "list";
    render(false);
    const targetRoom = main.querySelector('.chat-room[aria-current="true"]:not([hidden])')
      || main.querySelector('.chat-room:not([hidden])');
    targetRoom?.focus({ preventScroll: true });
  },
  "filter-period"(id) {
    filters.period = filters.period === id ? "" : id;
    render(false);
    main.querySelector('[data-action="filter-period"][data-id="'+id+'"]')?.focus();
  },
  "agenda-day"(id) {
    if (!weekDays.includes(id)) return;
    selected.agendaDay = id;
    render(false);
    main.querySelector('.agenda-day[data-id="' + id + '"]')?.focus({ preventScroll: true });
  },
  "agenda-find"(id) {
    filters = emptyFilters();
    filters.duration = "free";
    if (id && id.includes("|")) {
      const [day, fromRaw, toRaw] = id.split("|");
      const from = Number(fromRaw), to = Number(toRaw);
      if (weekDays.includes(day) && Number.isFinite(from) && Number.isFinite(to) && to > from) {
        filters.day = day;
        filters.slotFrom = from;
        filters.slotTo = to;
      }
    }
    go("jobs");
    requestAnimationFrame(() => main.querySelector("#all-jobs")?.scrollIntoView({ block: "start" }));
  },
  "clear-slot-filter"() {
    filters.day = "";
    filters.slotFrom = null;
    filters.slotTo = null;
    render(false);
  },
  "hero-free-jobs"() {
    filters.duration = filters.duration === "free" ? "" : "free";
    filters.day = "";
    filters.slotFrom = null;
    filters.slotTo = null;
    go("jobs");
  },
  "agenda-edit"(id) {
    const idx = Number(id);
    const student = currentStudent();
    const schedule = Array.isArray(student?.schedule) ? student.schedule : [];
    const item = schedule[idx];
    if (!item || !dialog) return;
    const dayOptions = weekDays.map(d => '<option value="' + html(d) + '"' + (d === item.day ? ' selected' : '') + '>วัน' + html(d) + '</option>').join("");
    dialog.innerHTML =
      '<div class="dialog-head"><h2 id="dialog-title">แก้ไขวิชาเรียน</h2>' +
        '<button type="button" class="quiet" data-agenda-cancel>ปิด</button></div>' +
      '<form class="form" data-agenda-edit-form>' +
        '<label class="field">ชื่อวิชา<input type="text" name="course" value="' + html(item.course || "") + '" required maxlength="80"></label>' +
        '<label class="field">วันเรียน<select name="day">' + dayOptions + '</select></label>' +
        '<div class="field-grid">' +
          '<label class="field">เวลาเริ่ม<input type="time" name="start" value="' + html(item.start || "09:00") + '" required></label>' +
          '<label class="field">เวลาสิ้นสุด<input type="time" name="end" value="' + html(item.end || "11:00") + '" required></label>' +
        '</div>' +
        '<label class="field">ห้องเรียน (ถ้ามี)<input type="text" name="room" value="' + html(item.room || "") + '" maxlength="40"></label>' +
        '<p class="helper" role="alert" data-agenda-edit-error></p>' +
        '<div class="actions">' +
          '<button type="submit" class="primary">บันทึกการแก้ไข</button>' +
          '<button type="button" class="danger" data-agenda-delete>ลบวิชานี้</button>' +
          '<button type="button" class="secondary" data-agenda-cancel>ยกเลิก</button>' +
        '</div>' +
      '</form>';
    HappiUUtils.openModal(dialog);
    dialog.querySelectorAll("[data-agenda-cancel]").forEach(btn => btn.addEventListener("click", () => dialog.close()));
    dialog.querySelector("[data-agenda-delete]")?.addEventListener("click", async () => {
      try {
        const next = schedule.filter((_, i) => i !== idx);
        const res = await HappiUApi.saveStudentSchedule(next);
        applyServerState(res.state);
        dialog.close();
        render(false);
        announce("ลบวิชา " + item.course + " ออกจากตารางเรียนแล้ว");
      } catch (err) {
        const errEl = dialog.querySelector("[data-agenda-edit-error]");
        if (errEl) errEl.textContent = err.message || "ลบวิชาไม่สำเร็จ";
      }
    });
    dialog.querySelector("[data-agenda-edit-form]")?.addEventListener("submit", async e => {
      e.preventDefault();
      const fd = new FormData(e.target);
      const course = String(fd.get("course") || "").trim();
      const day = String(fd.get("day") || item.day);
      const start = String(fd.get("start") || "");
      const end = String(fd.get("end") || "");
      const room = String(fd.get("room") || "").trim();
      const errEl = dialog.querySelector("[data-agenda-edit-error]");
      if (!course || !start || !end || start >= end) {
        if (errEl) errEl.textContent = !course ? "กรุณาระบุชื่อวิชา" : "เวลาสิ้นสุดต้องมากกว่าเวลาเริ่ม";
        return;
      }
      try {
        const next = schedule.map((entry, i) => (i === idx ? { ...entry, course, day, start, end, room } : entry));
        const res = await HappiUApi.saveStudentSchedule(next);
        applyServerState(res.state);
        selected.agendaDay = day;
        dialog.close();
        render(false);
        announce("บันทึกเวลาวิชา " + course + " แล้ว");
      } catch (err) {
        if (errEl) errEl.textContent = err.message || "บันทึกตารางเรียนไม่สำเร็จ";
      }
    });
  },
  "agenda-add"() {
    const panel = main.querySelector(".tt2d-manual-panel");
    panel?.scrollIntoView({ block: "start", behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" });
    panel?.querySelector("select, input")?.focus({ preventScroll: true });
  },
  "open-profile-edit"() { openProfileSection(0); },
  "open-cover-picker"() {
    if (role !== "student" || !state.signedIn) return;
    const presetBtns = Object.entries(PROFILE_COVER_PRESETS).map(([key, item]) =>
      '<button type="button" class="cover-preset-chip" data-action="set-cover-preset" data-id="' + html(key) + '">' +
        '<span class="cover-preset-swatch" style="background:' + item.css + '" aria-hidden="true"></span>' +
        '<span>' + html(item.label) + '</span>' +
      '</button>'
    ).join("");
    dialog.innerHTML =
      '<h2 id="dialog-title">แก้ไขภาพปกโปรไฟล์</h2>' +
      '<p class="helper">อัปโหลดรูปภาพปกจากเครื่อง หรือเลือกโทนสีที่ชอบได้ทันที</p>' +
      '<div class="cover-dialog-actions">' +
        '<button type="button" class="primary" data-action="pick-cover-file">อัปโหลดรูปภาพจากเครื่อง (JPG / PNG / WebP)</button>' +
        '<div class="cover-preset-grid">' + presetBtns + '</div>' +
        '<button type="button" class="secondary" data-action="close-dialog">ปิด</button>' +
      '</div>';
    HappiUUtils.openModal(dialog);
  },
  "pick-cover-file"() {
    dialog.close();
    main.querySelector("[data-quick-cover-file]")?.click();
  },
  "set-cover-preset"(presetKey) {
    if (!PROFILE_COVER_PRESETS[presetKey]) return;
    saveStudentCover(state.studentId, { kind: "preset", value: presetKey });
    dialog.close();
    render(false);
    announce("เปลี่ยนสีภาพปกโปรไฟล์แล้ว");
  },
  "quick-avatar-pick"() {
    if (role !== "student" || !state.signedIn) return;
    main.querySelector("[data-quick-avatar-file]")?.click();
  },
  "open-portfolio"() {
    const timeline = main.querySelector("#profile-portfolio-timeline");
    if (timeline) {
      timeline.scrollIntoView({ behavior: "smooth", block: "start" });
      return;
    }
    openProfileSection(1);
  },
  "open-filter-sheet"() { setFilterSheet(true); },
  "close-filter-sheet"() { setFilterSheet(false); },
  "toggle-fav-job":(id,btn)=>{
    const set=favoriteJobs(); const on=!set.has(id); on ? set.add(id) : set.delete(id); saveFavoriteJobs(set);
    if(filters.fav){ render(false); return; }
    if(btn){ btn.setAttribute("aria-pressed",String(on)); const t=btn.getAttribute("aria-label")||""; btn.setAttribute("aria-label",(on?"เอาออกจากรายการโปรด":"เพิ่มในรายการโปรด")+t.replace(/^(เอาออกจากรายการโปรด|เพิ่มในรายการโปรด)/,"")); }
    const fb=main.querySelector(".jl-fav-filter"); if(fb) fb.lastChild.textContent="รายการโปรด"+(set.size?" ("+set.size+")":"");
  },
  "ai-match"() {
    if (aiMatching) return;
    aiPickSeed = (Date.now() % 100000) + 1;
    aiMatching = true;
    if (page !== "home") go("home"); else render(false);
    setTimeout(() => {
      aiMatching = false;
      if (page === "home") { render(false); main.querySelector("#home-picks")?.scrollIntoView({ block: "start", behavior: "smooth" }); }
    }, 900);
  },
  "toggle-fav-filter":()=>{filters.fav=!filters.fav; render(false); main.querySelector(".jl-fav-filter")?.focus();},
  "filter-kind":id=>{filters.kind=id; render(false); main.querySelector('[aria-pressed=true]')?.focus();},
  "clear-filters":()=>{filters=emptyFilters(); render(false); main.querySelector('input[type=search]')?.focus();},
  async "sign-out"() {
    HappiUApi.setToken("");
    try { await HappiUApi.logout(); } catch {}
    resetAuthSessionState();
    go("landing");
    announce("ออกจากระบบแล้ว");
  },
  "reset-demo"() {
    showDialog("เริ่มเดโมใหม่",
      '<p>ข้อมูลในฐานข้อมูลทดสอบจะถูกรีเซ็ตกลับเป็นค่าเริ่มต้น</p>',
      button("ยืนยันเริ่มเดโมใหม่","confirm-reset","danger"));
  },
  async "confirm-reset"() {
    try {
      const res = await HappiUApi.resetDemo();
      HappiUApi.setToken("");
      state.signedIn = false;
      applyServerState(res.state);
      role = "student";
      loginRole = "student";
      employerId = "cafe";
      filters = emptyFilters();
      dialog.close();
      go("landing");
      announce("เริ่มเดโมใหม่แล้ว");
    } catch (err) {
      dialog.close();
      announce(err.message || "ล้างข้อมูลเดโมไม่ได้");
    }
  },
  "edit-recommendation-profile":id=>go("recommendation-setup",id ? {app:id, setupStep: 1} : {setupStep: 1}),
  "add-availability"(_id, buttonEl) {
    const rows = buttonEl.closest("fieldset").querySelector("[data-availability-rows]");
    const last = rows.lastElementChild;
    if (last && [...last.querySelectorAll("select")].every(select => !select.value)) {
      last.querySelector("select").focus();
      return;
    }
    rows.insertAdjacentHTML("beforeend",availabilityRow());
    rows.lastElementChild.querySelector("select").focus();
  },
  "remove-availability"(_id, buttonEl) {
    const row = buttonEl.closest("[data-availability-row]");
    const rows = row.parentElement;
    row.remove();
    if (!rows.firstElementChild) rows.insertAdjacentHTML("beforeend",availabilityRow());
    rows.lastElementChild.querySelector("select").focus();
  },
  "add-shift-row"(_id, buttonEl) {
    const sectionEl = buttonEl?.closest("[data-shift-section]") || main.querySelector("[data-shift-section]");
    const listEl = sectionEl?.querySelector("[data-shift-list]");
    if (!listEl) return;
    const errEl = sectionEl.querySelector("[data-shift-error]");
    if (errEl) errEl.textContent = "";
    const count = listEl.querySelectorAll("[data-shift-row]").length;
    const tpl = document.createElement("div");
    tpl.innerHTML = HappiUM2.renderShiftEditorRow({ day:"จันทร์", start:"17:00", end:"20:00", capacity:2 }, count, count + 1, { html });
    const newRow = tpl.firstElementChild;
    if (!newRow) return;
    listEl.appendChild(newRow);
    syncShiftEditorRows(listEl);
    newRow.querySelector('select[name="day"]')?.focus();
  },
  "remove-shift-row"(_id, buttonEl) {
    const rowEl = buttonEl?.closest("[data-shift-row]");
    const listEl = rowEl?.closest("[data-shift-list]") || main.querySelector("[data-shift-list]");
    if (!rowEl || !listEl) return;
    const rows = listEl.querySelectorAll("[data-shift-row]");
    const sectionEl = listEl.closest("[data-shift-section]");
    const errEl = sectionEl?.querySelector("[data-shift-error]");
    if (rows.length <= 1) {
      if (errEl) errEl.textContent = "ต้องระบุอย่างน้อย 1 ช่วงเวลาทำงาน";
      return;
    }
    if (errEl) errEl.textContent = "";
    rowEl.remove();
    syncShiftEditorRows(listEl);
  },
  "withdraw-app"(id) {
    const app = appBy(id);
    if (!studentOwns(app) || app.status !== "pending") return;
    const job = jobBy(app.job);
    dialog.innerHTML = HappiUM3.renderConfirmDialogHtml("withdraw-app", app, job, null, { html, time, button });
    HappiUUtils.openModal(dialog);
  },
  async "confirm-withdraw"(id) {
    try {
      const res = await HappiUApi.withdrawApp(id);
      applyServerState(res.state);
      dialog.close();
      go("applications");
      announce("ถอนใบสมัครแล้ว");
    } catch (err) {
      dialog.close();
      announce(err.message || "ถอนใบสมัครไม่สำเร็จ");
    }
  },
  "decline-offer"(id) {
    const app = appBy(id);
    if (!studentOwns(app) || app.status !== "offered") return;
    const job = jobBy(app.job);
    const shift = job ? shiftBy(job, app.shift) : null;
    dialog.innerHTML = HappiUM3.renderConfirmDialogHtml("decline-offer", app, job, shift, { html, time, button });
    HappiUUtils.openModal(dialog);
  },
  async "confirm-decline-offer"(id) {
    try {
      const res = await HappiUApi.declineOffer(id);
      applyServerState(res.state);
      dialog.close();
      go("applications");
      announce("ปฏิเสธข้อเสนอและคืนที่ว่างแล้ว");
    } catch (err) {
      dialog.close();
      announce(err.message || "ปฏิเสธข้อเสนอไม่สำเร็จ");
    }
  },
  async accept(id) {
    const a=appBy(id);
    if (!studentOwns(a) || a.status!=="offered") return;
    const job=jobBy(a.job), s=job ? shiftBy(job,a.shift) : null;
    const check = HappiUM3.canAcceptOffer(job, s, state, a);
    if (!check.ok || busy(s)) {render(false);return announce(check.error || "ช่วงเวลานี้ไม่เปิดให้ยืนยันแล้ว");}
    try {
      const res = await HappiUApi.acceptOffer(id);
      applyServerState(res.state);
      go("work");
      announce("ยืนยันเข้าทำงานแล้ว ถ่ายรูปเช็กอินเมื่อเริ่มงานได้เลย");
    } catch (err) {
      announce(err.message || "ยืนยันข้อเสนอไม่สำเร็จ");
    }
  },
  "job-applicants":id=>go("applications",{job:id}),
  "edit-job":id=>go("editor",{job:id}),
  async "submit-job"(id) {
    try {
      const res = await HappiUApi.submitJob(id);
      applyServerState(res.state);
      render(false);
      announce("ส่งประกาศเข้าคิวตรวจแล้ว");
    } catch (err) {
      announce(err.message || "ส่งตรวจประกาศไม่สำเร็จ");
    }
  },
  "review-offer"(id) {
    const app=appBy(id);
    if (!canOffer(app)) return;
    const shifts=offerableShifts(app);
    if (!shifts.length) return announce("ยังไม่มีเวลาทำงานว่างที่ไม่ชนตารางเรียนของนิสิต");
    dialog.innerHTML = '<h2 id="dialog-title">ส่งข้อเสนอเวลาทำงาน</h2><p>เลือกเวลาทำงานที่คุยกับนิสิตไว้ นิสิตจะเห็นข้อเสนอในหน้าใบสมัคร</p>' +
      form("shift-offer",'<input type="hidden" name="application" value="' + html(id) + '">' +
        selectField("เวลาทำงานที่เสนอ","shift",[["","เลือกเวลาทำงาน"],...shifts.map(shift=>[shift.id,time(shift)])],""),"ยืนยันส่งข้อเสนอ") +
      button("ยกเลิก","close-dialog","text-button");
    HappiUUtils.openModal(dialog);
  },
  async decline(id) {
    try {
      const res = await HappiUApi.declineApplicant(id);
      applyServerState(res.state);
      render(false);
      announce("แจ้งผลไม่ผ่านแล้ว");
    } catch (err) {
      announce(err.message || "ดำเนินการไม่สำเร็จ");
    }
  },
  async publish(id) {
    try {
      const res = await HappiUApi.adminJobDecision(id, "publish");
      applyServerState(res.state);
      render(false);
      announce("ประกาศเผยแพร่ในหน้าหางานแล้ว");
    } catch (err) {
      announce(err.message || "อนุมัติประกาศไม่สำเร็จ");
    }
  },
  "job-edits":id=>actionForm("ส่งกลับให้แก้","ผู้จ้างจะเห็นเหตุผลในหน้าประกาศของฉัน","job-edits",id,"สิ่งที่ต้องแก้"),
  "job-reject":id=>actionForm("ปฏิเสธประกาศ","ผู้จ้างจะเห็นเหตุผลในหน้าประกาศของฉัน","job-reject",id,"เหตุผล"),
  async "verify-employer"(id) {
    try {
      const res = await HappiUApi.adminEmployerDecision(id, "verify");
      applyServerState(res.state);
      render(false);
      announce("รับรองผู้จ้างแล้ว");
    } catch (err) {
      announce(err.message || "รับรองผู้จ้างไม่สำเร็จ");
    }
  },
  "employer-update":id=>actionForm("ขอข้อมูลเพิ่ม","ผู้จ้างจะเห็นข้อความในหน้าข้อมูลผู้จ้าง","employer-update",id,"ข้อมูลที่ต้องการ"),
  "report-job":id=>go("report",{job:id}),
  async "start-report"(id) {
    try {
      const res = await HappiUApi.adminReportDecision(id, "start");
      applyServerState(res.state);
      render(false);
      announce("เริ่มตรวจเรื่องร้องเรียนแล้ว");
    } catch (err) {
      announce(err.message || "ดำเนินการไม่สำเร็จ");
    }
  },
  "request-reply":id=>actionForm("ขอคำชี้แจง","ข้อความนี้จะแสดงในหน้าของผู้จ้าง","request-reply",id,"คำถามสำหรับผู้จ้าง"),
  "close-report":id=>actionForm("สรุปผลเรื่องร้องเรียน","ผลจะปรากฏในหน้าเรื่องที่แจ้งของนิสิต","close-report",id,"ผลการตรวจ"),
  "pause-report":id=>actionForm("ระงับประกาศ","ประกาศจะหายจากหน้าหางาน และผู้แจ้งเห็นผลการตรวจ","pause-report",id,"เหตุผลที่ระงับ"),
  "close-dialog":()=>dialog.close(),
};
document.addEventListener("click",event=>{
  const appMenuToggle = event.target.closest("[data-app-menu-toggle]");
  if (appMenuToggle) {
    event.preventDefault();
    const wrap = appMenuToggle.closest(".app-mobile-menu");
    const wasOpen = wrap?.classList.contains("is-open");
    closeAppActionMenus();
    if (wrap && !wasOpen) {
      wrap.classList.add("is-open");
      appMenuToggle.setAttribute("aria-expanded", "true");
    }
    return;
  }
  if (!event.target.closest(".app-mobile-menu")) {
    closeAppActionMenus();
  }
  if (event.target.closest(".app-menu-item")) {
    closeAppActionMenus();
  }
  const pwBtn = event.target.closest("[data-pw-toggle]");
  if (pwBtn) {
    event.preventDefault();
    const input = pwBtn.parentElement.querySelector("input");
    const show = input.type === "password";
    input.type = show ? "text" : "password";
    pwBtn.setAttribute("aria-pressed", String(show));
    pwBtn.setAttribute("aria-label", show ? "ซ่อนรหัสผ่าน" : "แสดงรหัสผ่าน");
    pwBtn.classList.toggle("is-shown", show);
    input.focus();
    return;
  }
  if (page === "chat" && chatNavOpen && !event.target.closest("#nav") && !event.target.closest("#nav-toggle")) {
    chatNavOpen = false;
    mainNav();
  }
  const fillSample = event.target.closest("[data-tt-fill-sample]");
  if (fillSample) {
    const ta = main.querySelector('form[data-form="ai-schedule"] textarea[name="text"]');
    if (ta) {
      ta.value = "จันทร์ 09:00-11:00 แคลคูลัส 1 MTH101 ห้อง SC2101\nอังคาร 13:00-15:00 การเขียนโปรแกรมเว็บ CS210 ห้อง SC LAB 2\nพฤหัสบดี 10:00-12:00 ภาษาอังกฤษเพื่อการสื่อสาร ENG102 ห้อง HS3201";
      ta.focus();
    }
    return;
  }
  const b=event.target.closest("button");
  if (b && !b.disabled) {
    if (b.dataset.quickSkill) {
      return updateSkillPicker(b.closest("[data-skill-picker]"),"",b.dataset.quickSkill);
    }
    if (b.hasAttribute("data-add-skill") || b.hasAttribute("data-remove-skill")) {
      return updateSkillPicker(b.closest("[data-skill-picker]"),b.dataset.removeSkill);
    }
    if (b.dataset.chatAttach) return chatAttachmentAction(b);
    if(b.dataset.route) return go(b.dataset.route);
    if(b.dataset.action) return operations[b.dataset.action]?.(b.dataset.id, b);
    return;
  }
  // Clicking anywhere on a job card (landing or job directory) opens job details cleanly (fixes น้องข้าว ข้อ 1!)
  const card = event.target.closest("[data-card-job]");
  if (card && !event.target.closest("a, button, input, select")) {
    return go("detail", { job: card.dataset.cardJob });
  }
});

let skillInputTimer = 0;
let chatSearchTimer = 0;
document.addEventListener("input", event => {
  if (event.target.matches("[data-skill-input]")) {
    const target = event.target;
    clearTimeout(skillInputTimer);
    skillInputTimer = setTimeout(() => {
      const picker = target.closest("[data-skill-picker]");
      const quick = picker?.querySelector("[data-quick-skills]");
      if (quick) quick.innerHTML = quickSkillResults(target.value, HappiUM1.skillList(picker.querySelector('input[type="hidden"]').value));
    }, 100);
    return;
  }
  if (!event.target.matches("[data-chat-search]")) return;
  const target = event.target;
  clearTimeout(chatSearchTimer);
  chatSearchTimer = setTimeout(() => {
    filterChatRooms(target.closest(".chat-rooms-pane"), target.value);
  }, 100);
});
document.addEventListener("keydown",event=>{
  if (event.key === "Escape" && filterSheetOpen) {
    setFilterSheet(false);
    return;
  }
  if (event.key === "Escape") {
    if (document.querySelector(".app-mobile-menu.is-open")) {
      closeAppActionMenus();
      return;
    }
    if (page === "chat" && chatNavOpen) {
      chatNavOpen = false;
      mainNav();
      document.querySelector("#nav-toggle")?.focus();
      return;
    }
    const openEmoji = document.querySelector(".chat-emoji-menu[open]");
    if (openEmoji) {
      openEmoji.open = false;
      openEmoji.querySelector("summary")?.focus();
      return;
    }
  }
  if (event.key === "Enter" && !event.isComposing && event.target.matches("[data-skill-input]")) {
    event.preventDefault();
    return updateSkillPicker(event.target.closest("[data-skill-picker]"));
  }
});

document.addEventListener("submit",event=>{
  const handler=forms[event.target.dataset.form];
  if(!handler) return;
  event.preventDefault();
  const error=message=>{const el=event.target.querySelector("[data-form-error]");if(el)el.textContent=message;};
  error("");
  for (const picker of event.target.querySelectorAll("[data-skill-picker]")) {
    if (!updateSkillPicker(picker)) return;
  }
  handler(new FormData(event.target),error,event.target);
});
document.addEventListener("change",async event=>{
  if (event.target.matches("[data-quick-cover-file]")) {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file || role !== "student" || !state.signedIn) return;
    try {
      announce("กำลังอัปโหลดภาพปก...");
      const dataUrl = await fileToDataUrl(file, 5 * 1024 * 1024);
      const res = await HappiUApi.uploadBannerPhoto(dataUrl);
      if (res?.url && validPhoto(res.url)) {
        saveStudentCover(state.studentId, { kind: "url", value: res.url });
        render(false);
        announce("เปลี่ยนภาพปกโปรไฟล์เรียบร้อยแล้ว");
      } else {
        announce("อัปโหลดภาพปกไม่สำเร็จ");
      }
    } catch (err) {
      announce(err.message || "อัปโหลดภาพปกไม่สำเร็จ (รองรับ JPG, PNG, WebP ไม่เกิน 5 MB)");
    }
    return;
  }
  if (event.target.matches("[data-quick-avatar-file]")) {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file || role !== "student" || !state.signedIn) return;
    try {
      announce("กำลังบันทึกรูปโปรไฟล์...");
      const photoDataUrl = await fileToDataUrl(file, 5 * 1024 * 1024);
      const res = await HappiUApi.updateStudentProfile({ photoDataUrl });
      applyServerState(res.state);
      render(false);
      announce("เปลี่ยนรูปโปรไฟล์เรียบร้อยแล้ว");
    } catch (err) {
      announce(err.message || "เปลี่ยนรูปโปรไฟล์ไม่สำเร็จ (รองรับ JPG, PNG, WebP ไม่เกิน 5 MB)");
    }
    return;
  }
  if (event.target.closest('form[data-form="update-hiring"]') && ["stage","meetingMode"].includes(event.target.name)) syncInterviewFields();
  if (event.target.matches('form[data-form="pay-session"] input[name="slip"]')) {
    const input = event.target;
    const formEl = input.closest('form[data-form="pay-session"]');
    const errEl = formEl?.querySelector("[data-form-error]");
    const metaEl = formEl?.querySelector("[data-slip-meta]");
    const previewWrap = formEl?.querySelector("[data-slip-preview-wrap]");
    const previewImg = formEl?.querySelector("[data-slip-preview]");
    const file = input.files?.[0];
    if (errEl) errEl.textContent = "";
    if (!file) {
      if (metaEl) { metaEl.textContent = ""; metaEl.hidden = true; }
      if (previewWrap) previewWrap.hidden = true;
      if (previewImg) previewImg.removeAttribute("src");
      return;
    }
    if (!["image/jpeg", "image/png", "image/webp"].includes(file.type)) {
      input.value = "";
      if (metaEl) { metaEl.textContent = ""; metaEl.hidden = true; }
      if (previewWrap) previewWrap.hidden = true;
      if (previewImg) previewImg.removeAttribute("src");
      if (errEl) errEl.textContent = "รองรับเฉพาะไฟล์รูปภาพ JPG, PNG หรือ WebP เท่านั้น";
      return;
    }
    if (file.size > 8 * 1024 * 1024) {
      input.value = "";
      if (metaEl) { metaEl.textContent = ""; metaEl.hidden = true; }
      if (previewWrap) previewWrap.hidden = true;
      if (previewImg) previewImg.removeAttribute("src");
      if (errEl) errEl.textContent = "ไฟล์สลิปต้องมีขนาดไม่เกิน 8 MB";
      return;
    }
    const sizeKb = Math.max(1, Math.round(file.size / 1024));
    if (metaEl) {
      metaEl.textContent = "ไฟล์ที่เลือก: " + file.name + " (" + sizeKb.toLocaleString("th-TH") + " KB)";
      metaEl.hidden = false;
    }
    if (previewImg && previewWrap) {
      if (previewImg.dataset.objectUrl) {
        URL.revokeObjectURL(previewImg.dataset.objectUrl);
      }
      const objectUrl = URL.createObjectURL(file);
      previewImg.dataset.objectUrl = objectUrl;
      previewImg.src = objectUrl;
      previewWrap.hidden = false;
    }
    return;
  }
  if (event.target.matches('.chat-composer input[name="attachment"]')) {
    refreshChatAttachment(event.target.closest(".chat-composer"));
    return;
  }
  if (event.target.matches('input[name="payType"]')) {
    const noteEl = event.target.closest("[data-pay-type-group]")?.querySelector("[data-pay-rate-note]");
    if (noteEl) {
      noteEl.textContent = event.target.value === "fixed"
        ? "คิดเป็นยอดเหมาต่อครั้ง (บาท / งาน) ไม่คูณตามจำนวนชั่วโมง"
        : "คิดตามชั่วโมงทำงานจริง (บาท / ชม.)";
    }
    return;
  }
  const select=event.target.closest(".filter-selects select");
  if(!select) return;
  if(select.name==="time"){ filters.period = ["evening","weekend"].includes(select.value) ? select.value : ""; filters.duration = select.value==="free" ? "free" : ""; if(select.value){filters.day="";filters.slotFrom=null;filters.slotTo=null;} }
  else filters[select.name]=select.value;
  render(false);
  main.querySelector('select[name="'+select.name+'"]')?.focus();
});

async function sendChatPayload(app, { text = "", file = null } = {}, formEl = null, { error = null, preserveDraft = false } = {}) {
  const message = String(text || "").trim();
  const control = formEl?.querySelector('[type="submit"]');
  if (control) control.disabled = true;
  let optimistic = null;
  let optimisticLi = null;
  let removedEmptyLi = null;
  try {
    let photoDataUrl = "";
    if (file?.name) photoDataUrl = await chatPhoto(file);
    const sentAt = new Date().toISOString();
    optimistic = { from: role, text: message, photo: photoDataUrl || undefined, status: "sending", at: sentAt };
    (app.messages ||= []).push(optimistic);
    const log = main.querySelector(".chat-log");
    if (log) {
      const emptyLi = log.querySelector(".chat-empty");
      if (emptyLi) {
        removedEmptyLi = emptyLi;
        emptyLi.remove();
      }
      const date = new Date(sentAt);
      const stamp = Number.isNaN(date.getTime()) ? "" : '<time datetime="' + date.toISOString() + '">' + chatTimeFormat.format(date) + '</time>';
      const temp = document.createElement("ul");
      temp.innerHTML = '<li class="chat-message own"><p class="helper">คุณ</p>' +
        (message ? (window.__happiuChatEmoji ? window.__happiuChatEmoji.renderBubble(message, chatText) : '<p class="chat-message-text">' + chatText(message) + '</p>') : "") +
        (validPhoto(photoDataUrl) ? '<span class="chat-photo-button"><img src="' + html(photoDataUrl) + '" alt=""></span>' : "") +
        '<div class="chat-msg-meta">' + stamp + '<span class="chat-msg-status">กำลังส่ง...</span></div></li>';
      optimisticLi = temp.firstElementChild;
      if (optimisticLi) {
        log.appendChild(optimisticLi);
        log.scrollTop = log.scrollHeight;
      }
    }
    const ta = formEl?.querySelector('textarea[name="message"]');
    const savedDraft = preserveDraft && ta ? ta.value : "";
    const savedSelStart = preserveDraft && ta ? ta.selectionStart : null;
    const savedSelEnd = preserveDraft && ta ? ta.selectionEnd : null;
    const res = await HappiUApi.sendMessage(app.id, { text: message, photoDataUrl });
    if (!preserveDraft) {
      if (ta) ta.value = "";
      const fileInput = formEl?.querySelector('input[name="attachment"]');
      if (fileInput) fileInput.value = "";
      releaseChatAttachmentPreview();
      const preview = formEl?.querySelector("[data-chat-pending-photo]");
      if (preview) {
        preview.hidden = true;
        preview.querySelector("img")?.removeAttribute("src");
      }
    }
    applyServerState(res.state);
    if (selected.app === app.id) {
      render(false);
      const nextTa = main.querySelector('textarea[name="message"]');
      if (preserveDraft && nextTa && savedDraft) {
        nextTa.value = savedDraft;
        if (savedSelStart !== null && nextTa.setSelectionRange) {
          nextTa.setSelectionRange(savedSelStart, savedSelEnd ?? savedSelStart);
        }
      }
    }
    announce("ส่งข้อความแล้ว");
    if (!preserveDraft) main.querySelector('textarea[name="message"]')?.focus();
  } catch (err) {
    if (optimistic && Array.isArray(app.messages)) {
      const idx = app.messages.indexOf(optimistic);
      if (idx >= 0) app.messages.splice(idx, 1);
    }
    if (optimisticLi?.isConnected) {
      const log = optimisticLi.parentElement;
      optimisticLi.remove();
      if (removedEmptyLi && log && !log.children.length) {
        log.appendChild(removedEmptyLi);
      }
    }
    const errMsg = err.message || "ส่งข้อความไม่ได้";
    if (error) error(errMsg);
    else if (selected.app === app.id && formEl?.isConnected) {
      const errEl = formEl.querySelector("[data-form-error]");
      if (errEl) errEl.textContent = errMsg;
    }
    announce(errMsg);
  } finally {
    if (control) control.disabled = false;
  }
}

document.addEventListener("happiu:chat-quick-send", event => {
  const text = String(event.detail?.text || "").trim();
  if (!text) return;
  const app = appBy(selected.app);
  if (!canChat(app)) return;
  const formEl = event.detail?.form || main.querySelector("form.chat-composer");
  sendChatPayload(app, { text }, formEl, { preserveDraft: true });
});

function resetAuthSessionState() {
  try {
    localStorage.removeItem(key);
    localStorage.removeItem(key + ":ui");
    localStorage.removeItem("happiu-auth-token");
  } catch {}
  state.signedIn = false;
  state.students = {};
  state.applications = [];
  state.workSessions = [];
  state.reports = [];
  role = "student";
  loginRole = "student";
  loginMode = "login";
}

HappiUApi.setUnauthorizedHandler(() => {
  const wasSignedIn = !!state.signedIn;
  resetAuthSessionState();
  if (wasSignedIn) {
    go("login");
    announce("เซสชันหมดอายุ กรุณาเข้าสู่ระบบใหม่อีกครั้ง");
  }
});

async function bootstrapFromBackend() {
  const initialRoute = typeof window !== "undefined" ? decodeRouteHash(window.location.hash) : null;
  if (initialRoute) {
    page = initialRoute.page;
    selected = initialRoute.params;
  }
  let bootSkelAt = 0;
  const bootSkelTimer = setTimeout(() => { if (!main.children.length) { showRouteSkeleton(); bootSkelAt = Date.now(); } }, BOOT_SKELETON_DELAY_MS);
  HappiUApi.authConfig().then(cfg => {
    demoLogin = Boolean(cfg && cfg.demoLogin);
    if (demoLogin && page === "login") render(false);
  }).catch(() => {});
  try {
    const res = await HappiUApi.bootstrap();
    if (res.user) {
      applyServerState(res.state, res.user);
      if (page === "landing" || page === "login") {
        page = "home";
        selected = {};
      }
    } else {
      HappiUApi.setToken("");
      state.signedIn = false;
      applyServerState(res.state, null);
      if (!GUEST_ROUTES.has(page)) {
        page = initialRoute ? "login" : "landing";
        selected = initialRoute ? { after: initialRoute.page, ...initialRoute.params } : {};
      }
    }
  } catch (err) {
    console.warn("HappiU API unavailable, falling back to local cache:", err.message);
  }
  clearTimeout(bootSkelTimer);
  if (bootSkelAt) {
    const left = ROUTE_SKELETON_MS - (Date.now() - bootSkelAt);
    if (left > 0) await new Promise(resolve => setTimeout(resolve, left));
  }
  syncHashFromRoute({ replace: true });
  render(false);
}

bootstrapFromBackend();

// ---- Sort dropdown (scale+fade menu, 250ms open / 150ms close) ----
(function(){
  const closeMs = 150;
  const wraps = () => main.querySelectorAll(".jl-sortwrap");
  function setOpen(wrap, on){
    const menu = wrap.querySelector(".jl-menu"), trig = wrap.querySelector(".jl-sort");
    if(!menu || !trig) return;
    if(on){ menu.classList.remove("is-closing"); menu.classList.add("is-open"); }
    else if(menu.classList.contains("is-open")){
      menu.classList.remove("is-open"); menu.classList.add("is-closing");
      setTimeout(() => menu.classList.remove("is-closing"), closeMs);
    }
    trig.setAttribute("aria-expanded", String(on));
  }
  document.addEventListener("click", event => {
    const item = event.target.closest(".jl-menu-item");
    if(item){
      const wrap = item.closest(".jl-sortwrap");
      const id = item.dataset.sort;
      setOpen(wrap, false);
      if(id !== jobSort) setTimeout(() => { jobSort = id; render(false); main.querySelector(".jl-sort")?.focus(); }, closeMs);
      return;
    }
    const trig = event.target.closest(".jl-sort");
    wraps().forEach(w => { if(!trig || !w.contains(trig)) setOpen(w, false); });
    if(trig){ const w = trig.closest(".jl-sortwrap"); setOpen(w, trig.getAttribute("aria-expanded") !== "true"); }
  });
  document.addEventListener("keydown", event => {
    if(event.key !== "Escape") return;
    wraps().forEach(w => { if(w.querySelector(".jl-menu.is-open")){ setOpen(w, false); w.querySelector(".jl-sort")?.focus(); } });
  });
})();

// ---- Dropdown animation for every <select> (native list replaced by the scale+fade menu; the <select> stays the source of truth) ----
(function(){
  const closeMs = 150;
  let cur = null; // { select, menu, onAway }
  const eligible = el => el && el.tagName === "SELECT" && !el.multiple && !el.disabled && !el.hasAttribute("data-native") && !(el.size > 1);
  function closeMenu(restoreFocus){
    if(!cur) return;
    const { select, menu, onAway } = cur; cur = null; lastClosed = { select, at: Date.now() };
    window.removeEventListener("scroll", onAway, true); window.removeEventListener("resize", onAway);
    select.removeAttribute("aria-expanded");
    menu.classList.remove("is-open"); menu.classList.add("is-closing");
    setTimeout(() => menu.remove(), closeMs);
    if(restoreFocus && select.isConnected) select.focus({ preventScroll: true });
  }
  let lastClosed = { select: null, at: 0 };
  function openMenu(select){
    if(cur && cur.select === select){ closeMenu(true); return; }
    // A tap on the label closes the open menu first, then re-dispatches a click on the select: treat as a toggle-off.
    if(lastClosed.select === select && Date.now() - lastClosed.at < 80) return;
    closeMenu(false);
    const opts = [...select.options];
    const menu = document.createElement("div");
    menu.className = "t-dropdown jl-menu t-select-menu";
    menu.setAttribute("role","listbox");
    menu.setAttribute("aria-label", select.getAttribute("aria-label") || select.name || "ตัวเลือก");
    opts.forEach((opt, i) => {
      const b = document.createElement("button");
      b.type = "button"; b.className = "jl-menu-item" + (opt.selected ? " is-selected" : "");
      b.setAttribute("role","option"); b.setAttribute("aria-selected", String(opt.selected));
      b.dataset.index = String(i); b.disabled = opt.disabled;
      b.innerHTML = '<span class="label"></span>' + (opt.selected ? '<svg class="jl-tick" viewBox="0 0 24 24" aria-hidden="true"><path d="m5 12.5 4.5 4.5L19 7.5"/></svg>' : "");
      b.firstChild.textContent = opt.textContent;
      menu.appendChild(b);
    });
    document.body.appendChild(menu);
    const anchor = select.closest(".jl-pill") || select;
    const r = anchor.getBoundingClientRect();
    const vw = document.documentElement.clientWidth, vh = window.innerHeight;
    menu.style.position = "fixed"; menu.style.right = "auto"; menu.style.minWidth = Math.max(r.width, 180) + "px";
    menu.style.maxWidth = (vw - 16) + "px";
    const below = vh - r.bottom - 16, above = r.top - 16;
    const flip = below < 200 && above > below;
    menu.style.maxHeight = Math.max(140, Math.min(340, flip ? above : below)) + "px"; menu.style.overflowY = "auto";
    const w = menu.offsetWidth;
    menu.style.left = Math.max(8, Math.min(r.left, vw - w - 8)) + "px";
    if(flip){ menu.style.bottom = (vh - r.top + 8) + "px"; menu.style.top = "auto"; menu.dataset.origin = "bottom-left"; }
    else { menu.style.top = (r.bottom + 8) + "px"; menu.dataset.origin = "top-left"; }
    const onAway = event => { if(!event || !event.target || !menu.contains(event.target)) closeMenu(false); };
    window.addEventListener("scroll", onAway, true); window.addEventListener("resize", onAway);
    cur = { select, menu, onAway };
    select.setAttribute("aria-expanded","true");
    requestAnimationFrame(() => { menu.classList.add("is-open"); (menu.querySelector(".is-selected") || menu.firstElementChild)?.scrollIntoView({ block: "nearest" }); });
  }
  function choose(index){
    if(!cur) return;
    const { select } = cur; const opt = select.options[index];
    closeMenu(false);
    if(!opt || opt.disabled) return;
    if(select.selectedIndex !== index){
      select.selectedIndex = index;
      select.dispatchEvent(new Event("input", { bubbles: true }));
      select.dispatchEvent(new Event("change", { bubbles: true }));
    }
    if(select.isConnected) select.focus({ preventScroll: true });
  }
  document.addEventListener("mousedown", event => {
    const sel = event.target.closest && event.target.closest("select");
    if(eligible(sel)){ event.preventDefault(); sel.focus({ preventScroll: true }); }
  }, true);
  document.addEventListener("click", event => {
    let sel = event.target.closest && event.target.closest("select");
    // iOS/Android open their own picker on a direct tap of a <select> (preventDefault is ignored), so eligible selects
    // are pointer-events:none (see CSS) and the tap is resolved here from the label / the select's own box.
    if(!sel && event.target.closest && !event.target.closest("button,a,input,textarea,.t-select-menu")){
      const lab = event.target.closest("label");
      const inLabel = lab && lab.querySelector("select");
      if(inLabel) return; // the label re-dispatches a click on its select
      sel = [...document.querySelectorAll("select")].find(s => {
        if(!eligible(s)) return false;
        const r = s.getBoundingClientRect();
        return r.width > 0 && r.height > 0 && event.clientX >= r.left && event.clientX <= r.right && event.clientY >= r.top && event.clientY <= r.bottom;
      }) || null;
    }
    if(eligible(sel)){ event.preventDefault(); event.stopPropagation(); openMenu(sel); return; }
    const item = event.target.closest && event.target.closest(".t-select-menu .jl-menu-item");
    if(item){ event.stopPropagation(); choose(Number(item.dataset.index)); return; }
    if(cur && !event.target.closest(".t-select-menu")) closeMenu(false);
  }, true);
  document.addEventListener("keydown", event => {
    if(cur){
      const items = [...cur.menu.querySelectorAll(".jl-menu-item:not(:disabled)")];
      const at = items.indexOf(document.activeElement);
      if(event.key === "Escape"){ event.preventDefault(); event.stopPropagation(); closeMenu(true); return; }
      if(["ArrowDown","ArrowUp","Home","End"].includes(event.key)){
        event.preventDefault();
        const next = event.key === "Home" ? 0 : event.key === "End" ? items.length - 1
          : event.key === "ArrowDown" ? (at < 0 ? 0 : Math.min(items.length - 1, at + 1)) : (at < 0 ? items.length - 1 : Math.max(0, at - 1));
        items[next]?.focus(); return;
      }
      if(event.key === "Tab"){ closeMenu(false); }
      return;
    }
    const sel = document.activeElement;
    if(eligible(sel) && (event.key === " " || event.key === "Enter" || (event.altKey && event.key === "ArrowDown"))){
      event.preventDefault(); openMenu(sel);
      requestAnimationFrame(() => (cur?.menu.querySelector(".is-selected") || cur?.menu.firstElementChild)?.focus());
    }
  }, true);
})();

// ---- Card resize: cards glide (FLIP) to their new size/position when the window crosses mobile <-> desktop layouts ----
(function(){
  const SEL = ".jl-card, .hp-card, .job-card, .tutor-card";
  const DUR = 380, EASE = "cubic-bezier(0.22, 1, 0.36, 1)";
  const reduce = window.matchMedia("(prefers-reduced-motion: reduce)");
  let snap = new Map();
  const rectOf = el => { const r = el.getBoundingClientRect(); return { x: r.left + scrollX, y: r.top + scrollY, w: r.width, h: r.height }; };
  const take = () => { snap = new Map(); document.querySelectorAll(SEL).forEach(el => snap.set(el, rectOf(el))); };
  let scrollTimer = null;
  addEventListener("scroll", () => { clearTimeout(scrollTimer); scrollTimer = setTimeout(take, 150); }, { passive: true });
  addEventListener("resize", () => {
    const els = [...document.querySelectorAll(SEL)];
    els.forEach(el => el.getAnimations().forEach(an => an.cancel()));
    const play = !reduce.matches && els.length <= 80;
    for (const el of els) {
      const now = rectOf(el), old = snap.get(el);
      if (!play || !old || !now.w || !now.h) continue;
      const dx = old.x - now.x, dy = old.y - now.y, sx = old.w / now.w, sy = old.h / now.h;
      if (Math.abs(dx) < 1 && Math.abs(dy) < 1 && Math.abs(sx - 1) < .01 && Math.abs(sy - 1) < .01) continue;
      el.style.transformOrigin = "top left";
      el.animate([{ transform: "translate(" + dx + "px," + dy + "px) scale(" + sx + "," + sy + ")" }, { transform: "none" }], { duration: DUR, easing: EASE });
    }
    take();
  });
  // Re-snapshot after every render so the next resize starts from the real layout.

  new MutationObserver(() => { clearTimeout(scrollTimer); scrollTimer = setTimeout(take, 120); })
    .observe(document.getElementById("main") || document.body, { childList: true });
  take();
})();

// ---- Back link: left-aligned at the top; once the page scrolls it collapses into a floating arrow at the top right ----
(function(){
  let ticking = false;
  const update = () => {
    ticking = false;
    const host = document.querySelector(".back-float-host");
    if (host) host.classList.toggle("is-floating", scrollY > 90);
  };
  addEventListener("scroll", () => { if (!ticking) { ticking = true; requestAnimationFrame(update); } }, { passive: true });
  new MutationObserver(update).observe(document.getElementById("main") || document.body, { childList: true });
})();

// ---- Keep the bottom nav pinned to the bottom: while the on-screen keyboard is open, hide it instead of letting it ride up above the keyboard ----
(function(){
  const vv = window.visualViewport;
  let maxH = Math.max(window.innerHeight, vv ? vv.height : 0);
  const isText = el => el && (el.tagName === "TEXTAREA" || (el.tagName === "INPUT" && !/^(checkbox|radio|button|submit|file|range|color)$/i.test(el.type)));
  const update = () => {
    const h = vv ? vv.height : window.innerHeight;
    if (!isText(document.activeElement)) maxH = Math.max(maxH, window.innerHeight, h);
    document.body.classList.toggle("kb-open", isText(document.activeElement) && h < maxH * 0.78);
  };
  vv?.addEventListener("resize", update);
  window.addEventListener("resize", update);
  document.addEventListener("focusin", () => setTimeout(update, 120));
  document.addEventListener("focusout", () => setTimeout(update, 120));
})();
