/* === HappiU Frontend REST API Client === */
(function (root) {
  const TOKEN_KEY = "happiu-auth-token";
  const DEFAULT_TIMEOUT_MS = 15000;
  const LONG_TIMEOUT_MS = 30000;
  const OCR_TIMEOUT_MS = 120000; // Typhoon OCR on a local GPU takes ~25–30 s per timetable image
  let memoryToken = "";
  let unauthorizedHandler = null;
  try { localStorage.removeItem(TOKEN_KEY); } catch {}

  function getToken() {
    return memoryToken;
  }

  function setToken(token) {
    memoryToken = token ? String(token) : "";
    try { localStorage.removeItem(TOKEN_KEY); } catch {}
  }

  function setUnauthorizedHandler(fn) {
    unauthorizedHandler = typeof fn === "function" ? fn : null;
  }

  async function request(path, { method = "GET", body, isFormData = false, timeoutMs = DEFAULT_TIMEOUT_MS } = {}) {
    const headers = {};
    const token = getToken();
    if (token) headers.Authorization = "Bearer " + token;
    if (body !== undefined && !isFormData) headers["Content-Type"] = "application/json";

    const controller = typeof AbortController !== "undefined" ? new AbortController() : null;
    const ms = Number.isFinite(Number(timeoutMs)) && Number(timeoutMs) > 0 ? Number(timeoutMs) : DEFAULT_TIMEOUT_MS;
    const timer = controller ? setTimeout(() => controller.abort(), ms) : null;

    let resp;
    try {
      resp = await fetch(path, {
        method,
        credentials: "same-origin",
        headers,
        signal: controller ? controller.signal : undefined,
        body: body === undefined ? undefined : isFormData ? body : JSON.stringify(body)
      });
    } catch (err) {
      if (err && err.name === "AbortError") {
        const timeoutErr = new Error("การเชื่อมต่อเซิร์ฟเวอร์หมดเวลา กรุณาลองใหม่อีกครั้ง");
        timeoutErr.status = 408;
        throw timeoutErr;
      }
      throw err;
    } finally {
      if (timer !== null) clearTimeout(timer);
    }

    const data = await resp.json().catch(() => ({}));
    if (!resp.ok) {
      if (resp.status === 401 && path !== "/api/auth/login" && path !== "/api/auth/register") {
        setToken("");
        if (unauthorizedHandler) {
          try { unauthorizedHandler(data, path); } catch {}
        }
      }
      const err = new Error(data.error || "เกิดข้อผิดพลาดในการเชื่อมต่อเซิร์ฟเวอร์");
      err.status = resp.status;
      err.data = data;
      throw err;
    }
    return data;
  }

  const HappiUApi = {
    getToken,
    setToken,
    setUnauthorizedHandler,
    request,

    // Bootstrap & Auth
    bootstrap: () => request("/api/state"),
    login: (identifier, password) =>
      request("/api/auth/login", { method: "POST", body: { identifier, password } }),
    logout: () => request("/api/auth/logout", { method: "POST" }),
    register: (payload) =>
      request("/api/auth/register", { method: "POST", body: payload }),
    me: () => request("/api/auth/me"),
    verifyEmail: (email, code) =>
      request("/api/auth/verify-email", { method: "POST", body: { email, code } }),
    resendCode: (email) =>
      request("/api/auth/resend-code", { method: "POST", body: { email } }),
    deleteAccount: (password) =>
      request("/api/auth/account", { method: "DELETE", body: { password } }),
    authConfig: () => request("/api/auth/config"),

    // Student profile & schedule
    updateStudentProfile: (payload) =>
      request("/api/student/profile", { method: "PATCH", body: payload }),
    saveStudentSchedule: (schedule) =>
      request("/api/student/schedule", { method: "PUT", body: { schedule } }),
    aiParseSchedule: (payload) =>
      request("/api/schedule/ai-parse", { method: "POST", body: payload, timeoutMs: OCR_TIMEOUT_MS }),

    // Uploads
    uploadProfilePhoto: (photoDataUrl) =>
      request("/api/uploads/profile", { method: "POST", body: { photoDataUrl }, timeoutMs: LONG_TIMEOUT_MS }),
    uploadBannerPhoto: (photoDataUrl) =>
      request("/api/uploads/banner", { method: "POST", body: { photoDataUrl }, timeoutMs: LONG_TIMEOUT_MS }),
    uploadChatPhoto: (photoDataUrl) =>
      request("/api/uploads/chat", { method: "POST", body: { photoDataUrl }, timeoutMs: LONG_TIMEOUT_MS }),

    // Work Sessions (Multi-round Photo Check-in / Check-out)
    checkIn: (applicationId, photoDataUrl, note = "") =>
      request("/api/work-sessions/check-in", {
        method: "POST",
        body: { applicationId, photoDataUrl, note },
        timeoutMs: LONG_TIMEOUT_MS
      }),
    checkOut: (sessionId, photoDataUrl, note = "") =>
      request(`/api/work-sessions/${encodeURIComponent(sessionId)}/check-out`, {
        method: "POST",
        body: { photoDataUrl, note },
        timeoutMs: LONG_TIMEOUT_MS
      }),
    approveSession: (sessionId) =>
      request(`/api/work-sessions/${encodeURIComponent(sessionId)}/approve`, { method: "PATCH" }),
    paySession: (sessionId, slipInput) => {
      if (slipInput instanceof FormData) {
        return request(`/api/work-sessions/${encodeURIComponent(sessionId)}/pay`, {
          method: "PATCH",
          body: slipInput,
          isFormData: true,
          timeoutMs: LONG_TIMEOUT_MS
        });
      }
      if (typeof Blob !== "undefined" && slipInput instanceof Blob) {
        const formData = new FormData();
        formData.append("slip", slipInput, slipInput.name || "slip.png");
        return request(`/api/work-sessions/${encodeURIComponent(sessionId)}/pay`, {
          method: "PATCH",
          body: formData,
          isFormData: true,
          timeoutMs: LONG_TIMEOUT_MS
        });
      }
      return request(`/api/work-sessions/${encodeURIComponent(sessionId)}/pay`, {
        method: "PATCH",
        body: { slipDataUrl: typeof slipInput === "string" ? slipInput : "" },
        timeoutMs: LONG_TIMEOUT_MS
      });
    },

    // Applications & Chat
    applyJob: (payload) =>
      request("/api/applications", { method: "POST", body: payload }),
    updateHiring: (appId, payload) =>
      request(`/api/applications/${encodeURIComponent(appId)}/hiring`, { method: "PATCH", body: payload }),
    sendOffer: (appId, shiftId) =>
      request(`/api/applications/${encodeURIComponent(appId)}/offer`, { method: "PATCH", body: { shiftId } }),
    declineApplicant: (appId) =>
      request(`/api/applications/${encodeURIComponent(appId)}/decline`, { method: "PATCH" }),
    acceptOffer: (appId) =>
      request(`/api/applications/${encodeURIComponent(appId)}/accept`, { method: "PATCH" }),
    withdrawApp: (appId) =>
      request(`/api/applications/${encodeURIComponent(appId)}/withdraw`, { method: "PATCH" }),
    declineOffer: (appId) =>
      request(`/api/applications/${encodeURIComponent(appId)}/decline-offer`, { method: "PATCH" }),
    resignJob: (appId, reason = "") =>
      request(`/api/applications/${encodeURIComponent(appId)}/resign`, { method: "POST", body: { reason } }),
    sendMessage: (appId, payload) =>
      request(`/api/applications/${encodeURIComponent(appId)}/messages`, { method: "POST", body: payload }),
    submitReview: (appId, rating, comment) =>
      request(`/api/applications/${encodeURIComponent(appId)}/review`, { method: "POST", body: { rating, comment } }),

    // Tutors
    saveTutor: (payload) =>
      request("/api/tutors", {
        method: "POST",
        body: payload,
        timeoutMs: payload && payload.bannerDataUrl ? LONG_TIMEOUT_MS : DEFAULT_TIMEOUT_MS
      }),
    deleteTutor: (tutorId) =>
      request(`/api/tutors/${encodeURIComponent(tutorId)}`, { method: "DELETE" }),
    requestTutor: (tutorId, payload) =>
      request(`/api/tutors/${encodeURIComponent(tutorId)}/requests`, { method: "POST", body: payload }),
    reviewTutor: (tutorId, payload) =>
      request(`/api/tutors/${encodeURIComponent(tutorId)}/reviews`, { method: "POST", body: payload }),

    // Jobs, Employer & Admin
    saveJob: (payload) =>
      request("/api/jobs", { method: "POST", body: payload }),
    submitJob: (jobId) =>
      request(`/api/jobs/${encodeURIComponent(jobId)}/submit`, { method: "PATCH" }),
    adminJobDecision: (jobId, action, reason = "") =>
      request(`/api/admin/jobs/${encodeURIComponent(jobId)}`, { method: "PATCH", body: { action, reason } }),
    updateEmployerProfile: (payload) =>
      request("/api/employer/profile", { method: "PATCH", body: payload }),
    adminEmployerDecision: (empId, action, reason = "") =>
      request(`/api/admin/employers/${encodeURIComponent(empId)}`, { method: "PATCH", body: { action, reason } }),

    // Reports
    createReport: (payload) =>
      request("/api/reports", { method: "POST", body: payload }),
    replyReport: (reportId, reply) =>
      request(`/api/reports/${encodeURIComponent(reportId)}/reply`, { method: "PATCH", body: { reply } }),
    adminReportDecision: (reportId, action, reason = "") =>
      request(`/api/admin/reports/${encodeURIComponent(reportId)}`, { method: "PATCH", body: { action, reason } }),

    // Demo Reset
    resetDemo: () => request("/api/demo/reset", { method: "POST" })
  };

  root.HappiUApi = HappiUApi;
})(typeof globalThis !== "undefined" ? globalThis : this);
