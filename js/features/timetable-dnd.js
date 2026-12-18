/* === HappiU 2D Timetable (Day x Time) with Drag & Drop + AI Schedule Generator === */
(function (root) {
  const DAYS = ["จันทร์", "อังคาร", "พุธ", "พฤหัสบดี", "ศุกร์", "เสาร์", "อาทิตย์"];
  const SHORT_DAYS = ["จ.", "อ.", "พ.", "พฤ.", "ศ.", "ส.", "อา."];
  const START_HOUR = 8;
  const END_HOUR = 16; // default 08:00–17:00; grows to fit later classes/shifts
  const ROW_HEIGHT = 60; // px per hour (a 2-hour class fits code, 2-line name and room)
  let lastPlaced = null;

  function toMin(hhmm) {
    if (!hhmm || !hhmm.includes(":")) return START_HOUR * 60;
    const [h, m] = hhmm.split(":").map(Number);
    return (h || 0) * 60 + (m || 0);
  }

  function toClock(mins) {
    const clamped = Math.max(0, Math.min(23 * 60 + 59, Math.round(mins)));
    const h = Math.floor(clamped / 60);
    const m = clamped % 60;
    return String(h).padStart(2, "0") + ":" + String(m).padStart(2, "0");
  }

  function esc(v) {
    return root.HappiUUtils.escapeHtml(v);
  }


  // ---- REG import panel: idle form → working (steps) → done (courses added) ----
  const IMPORT_STEPS = [
    ["upload", "อัปโหลดรูปแล้ว"],
    ["read", "อ่านรหัสวิชาจากรูป"],
    ["reg", "ดึงวัน เวลา ห้อง จาก REG มน."]
  ];
  function importThumb(st) {
    return st?.previewUrl
      ? `<img class="tt2d-import-thumb" src="${esc(st.previewUrl)}" alt="รูปตารางเรียนที่แนบ">`
      : "";
  }
  function importPanelBody(st) {
    const state = st || { status: "idle" };
    if (state.status === "working") {
      const steps = IMPORT_STEPS.filter(([id]) => state.hasImage || id === "reg");
      const order = steps.map(([id]) => id);
      const current = order.indexOf(state.step || order[0]);
      return `
        <div class="tt2d-import-working" role="status" aria-live="polite">
          ${state.hasImage ? `<div class="tt2d-import-file">${importThumb(state)}<div><strong>${esc(state.fileName || "รูปตารางเรียน")}</strong><span>${esc(state.fileSize || "")}</span></div></div>` : ""}
          <ol class="tt2d-steps">
            ${steps.map(([id, label], i) => `
              <li class="${i < current ? "is-done" : i === current ? "is-active" : ""}">
                <span class="tt2d-step-dot" aria-hidden="true"></span>
                <span>${esc(label)}${i === current && id === "read" ? '<small>ใช้เวลาประมาณ 20–30 วินาที</small>' : ""}</span>
              </li>`).join("")}
          </ol>
        </div>`;
    }
    if (state.status === "done") {
      const courses = Array.isArray(state.courses) ? state.courses : [];
      const notFound = Array.isArray(state.notFound) ? state.notFound : [];
      return `
        <div class="tt2d-import-done" role="status">
          <p class="tt2d-import-summary"><strong>เพิ่มลงตารางแล้ว ${courses.length} วิชา</strong> · ${esc(state.addedCount || 0)} คาบ</p>
          <ul class="tt2d-import-list">
            ${courses.map(c => `
              <li>
                <span class="tt2d-import-code">${esc(c.code)}</span>
                <span class="tt2d-import-name">${esc(c.name)}</span>
                <span class="tt2d-import-sec${c.needsReview ? " needs-review" : ""}">กลุ่ม ${esc(c.section)}${c.needsReview ? " · โปรดตรวจ" : ""}</span>
              </li>`).join("")}
          </ul>
          ${notFound.length ? `<p class="helper">ไม่พบใน REG: ${esc(notFound.join(", "))}</p>` : ""}
          <button type="button" class="secondary" data-action="schedule-import-reset">นำเข้ารูปอื่น</button>
        </div>`;
    }
    return `
      <form class="tt2d-tool-form" data-form="ai-schedule">
        <label class="tt2d-drop" data-tt-import-drop>
          <input type="file" name="scheduleImage" accept="image/jpeg,image/png,image/webp" data-tt-file-input>
          <span class="tt2d-drop-empty">
            <strong>แนบรูปตารางเรียน</strong>
            <span>ภาพหน้าจอจากหน้าตารางเรียน/สอบของ REG · PNG หรือ JPG</span>
          </span>
          <span class="tt2d-drop-filled">
            <img class="tt2d-import-thumb" alt="" data-tt-file-thumb>
            <span class="tt2d-drop-meta">
              <span class="tt2d-drop-ok">แนบรูปแล้ว</span>
              <strong data-tt-file-name></strong>
              <span class="tt2d-drop-change">แตะเพื่อเปลี่ยนรูป</span>
            </span>
          </span>
        </label>
        <div class="tt2d-field-block">
          <label class="tt2d-label" for="tt2d-ai-text">หรือพิมพ์รหัสวิชา (บรรทัดละวิชา)</label>
          <textarea id="tt2d-ai-text" name="text" rows="3" maxlength="2000" placeholder="254351 กลุ่ม 1&#10;254361 กลุ่ม 1"></textarea>
        </div>
        <div class="tt2d-field-block">
          <label class="tt2d-label" for="tt2d-ai-mode">เพิ่มลงตารางแบบ</label>
          <select id="tt2d-ai-mode" name="mode">
            <option value="merge">เพิ่มต่อจากตารางเดิม</option>
            <option value="replace">แทนที่ตารางเรียนเดิมทั้งหมด</option>
          </select>
        </div>
        <div class="tt2d-form-footer">
          <button type="submit" class="primary tt2d-submit-btn">นำเข้าตารางเรียน</button>
          <p class="helper tt2d-import-error" role="alert" data-form-error>${esc(state.error || "")}</p>
        </div>
      </form>`;
  }

  function render2DTimetable(student, workList, { mode = "all", importState = null } = {}) {
    const schedule = Array.isArray(student?.schedule) ? student.schedule : [];
    const courseCodes = [...new Set(schedule.map(l => l.code || l.course))];
    let startHour = START_HOUR;
    let endHour = END_HOUR;
    const considerSpan = (s, e) => {
      if (s && String(s).includes(":")) {
        const sm = toMin(s);
        startHour = Math.max(0, Math.min(startHour, Math.floor(sm / 60)));
      }
      if (e && String(e).includes(":")) {
        const em = toMin(e);
        if (em > 0) endHour = Math.max(endHour, Math.min(23, Math.floor((em - 1) / 60)));
      }
    };
    if (mode !== "job") schedule.forEach(item => considerSpan(item?.start, item?.end));
    if (mode !== "study") (workList || []).forEach(({ shift }) => shift && considerSpan(shift.start, shift.end));

    const hoursRange = Array.from({ length: endHour - startHour + 1 }, (_, i) => startHour + i);
    const totalHeight = hoursRange.length * ROW_HEIGHT;

    const timeAxisHtml = hoursRange
      .map(h => `<div class="tt2d-hour-label" style="height:${ROW_HEIGHT}px">${String(h).padStart(2, "0")}:00</div>`)
      .join("");

    const activePlacedKey = lastPlaced && Date.now() - lastPlaced.at < 1500 ? lastPlaced.key : null;

    const busyDays = new Set([
      ...(mode !== "job" ? schedule.map(item => item.day) : []),
      ...(mode !== "study" ? (workList || []).map(({ shift }) => shift?.day) : [])
    ]);
    const visibleDays = DAYS.filter((d, i) => i < 5 || busyDays.has(d));
    const dayColumnsHtml = visibleDays.map(day => {
      const dIdx = DAYS.indexOf(day);
      // Background drop cells per hour
      const cellsHtml = hoursRange
        .map(h => `<div class="tt2d-cell" data-tt-drop data-day="${esc(day)}" data-hour="${h}" style="height:${ROW_HEIGHT}px" title="วางวิชาลงวัน${esc(day)} เวลา ${String(h).padStart(2, "0")}:00"></div>`)
        .join("");

      const studyBlocks = mode === "job"
        ? []
        : schedule
            .map((item, idx) => ({ item, idx }))
            .filter(({ item }) => item.day === day)
            .map(({ item, idx }) => {
              const fromM = Math.max(startHour * 60, toMin(item.start));
              const toM = Math.min((endHour + 1) * 60, Math.max(fromM + 30, toMin(item.end)));
              const top = ((fromM - startHour * 60) / 60) * ROW_HEIGHT;
              const height = Math.max(32, ((toM - fromM) / 60) * ROW_HEIGHT - 4);
              const toneIdx = Math.max(0, courseCodes.indexOf(item.code || item.course)) % 8;
              const blockKey = `${day}|${item.start}|${item.end}|${item.course}`;
              const placedCls = activePlacedKey && blockKey === activePlacedKey ? " is-just-placed" : "";
              const tall = height >= 84;
              return `
                <div class="tt2d-block is-study tone-${toneIdx}${tall ? " is-tall" : ""}${placedCls}" draggable="true"
                     data-tt-drag-index="${idx}"
                     style="top:${top + 2}px;height:${height}px"
                     title="${esc(item.course)} · ${esc(item.start)}–${esc(item.end)}${item.room ? " · " + esc(item.room) : ""}">
                  <span class="tt2d-code"><span class="sr-only">วัน${esc(day)} </span>${esc(item.code && item.code !== "COURSE" ? item.code : item.start + "–" + item.end)}</span>
                  <strong class="tt2d-title">${esc(item.course)}</strong>
                  ${item.room ? `<span class="tt2d-meta">${esc(item.room)}</span>` : ""}
                  <span class="tt2d-block-actions">
                    <button type="button" class="tt2d-move" data-tt-move-index="${idx}" aria-label="ย้ายวันหรือเวลาวิชา ${esc(item.course)}" title="ย้ายวัน/เวลา"><svg viewBox="0 0 16 16" aria-hidden="true"><path d="M5 3 2 6l3 3M2 6h9M11 7l3 3-3 3M14 10H5" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/></svg></button>
                    <button type="button" class="tt2d-del" data-tt-delete-index="${idx}" aria-label="ลบวิชา ${esc(item.course)}" title="ลบวิชานี้"><svg viewBox="0 0 16 16" aria-hidden="true"><path d="M4 4l8 8M12 4l-8 8" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/></svg></button>
                  </span>
                </div>
              `;
            });

      const jobBlocks = mode === "study"
        ? []
        : (workList || [])
            .filter(({ shift }) => shift && shift.day === day)
            .map(({ job, shift }) => {
              const fromM = Math.max(startHour * 60, toMin(shift.start));
              const toM = Math.min((endHour + 1) * 60, Math.max(fromM + 30, toMin(shift.end)));
              const top = ((fromM - startHour * 60) / 60) * ROW_HEIGHT;
              const height = Math.max(34, ((toM - fromM) / 60) * ROW_HEIGHT - 4);
              return `
                <div class="tt2d-block is-job" style="top:${top + 2}px;height:${height}px">
                  <div class="tt2d-block-head">
                    <span class="tt2d-time">${esc(shift.start)}–${esc(shift.end)}</span>
                    <span class="tt2d-job-pill">งาน</span>
                  </div>
                  <strong class="tt2d-title">${esc(job.title)}</strong>
                  <span class="tt2d-meta">${esc(job.location || "")}</span>
                </div>
              `;
            });

      return `
        <div class="tt2d-day-col" data-day-col="${esc(day)}">
          <div class="tt2d-day-header"><strong>${esc(SHORT_DAYS[dIdx])}</strong><span>${esc(day)}</span></div>
          <div class="tt2d-day-body" style="height:${totalHeight}px">
            ${cellsHtml}
            ${studyBlocks.join("")}
            ${jobBlocks.join("")}
          </div>
        </div>
      `;
    }).join("");

    if (lastPlaced) lastPlaced = null;

    const aiToolsHtml = `
      <div class="tt2d-tools-grid">
        <section class="panel tt2d-tool-card tt2d-ai-panel" aria-labelledby="tt2d-import-title">
          <div class="tt2d-card-header">
            <h2 id="tt2d-import-title">นำเข้าตารางเรียนจาก REG</h2>
            <p class="helper">แนบภาพหน้าจอตารางเรียนจาก REG ระบบจะอ่านรหัสวิชา แล้วใส่วัน เวลา และห้องตามข้อมูลของมหาวิทยาลัยให้</p>
          </div>
          ${importPanelBody(importState)}
        </section>

        <section class="panel tt2d-tool-card tt2d-manual-panel">
          <div class="tt2d-card-header">
            <h2 class="heading-with-3d"><img class="icon-3d-lg" src="img/icons-3d/add-class.png" alt="">เพิ่มวิชาเรียนเอง</h2>
            <p class="helper">เพิ่มทีละวิชา แล้วลากวางเพื่อย้ายวันหรือเวลาในตารางด้านล่าง</p>
          </div>
          <form class="tt2d-tool-form" data-form="add-schedule-class">
            <div class="tt2d-manual-grid">
              <label class="tt2d-field-block"><span class="tt2d-label">วัน</span>
                <select name="day">${DAYS.map(d => `<option value="${esc(d)}">วัน${esc(d)}</option>`).join("")}</select>
              </label>
              <label class="tt2d-field-block"><span class="tt2d-label">ชื่อวิชา</span>
                <input type="text" name="course" required maxlength="80" placeholder="เช่น การตลาดดิจิทัล">
              </label>
              <label class="tt2d-field-block"><span class="tt2d-label">เวลาเริ่ม</span>
                <input type="time" name="start" value="09:00" required>
              </label>
              <label class="tt2d-field-block"><span class="tt2d-label">เวลาสิ้นสุด</span>
                <input type="time" name="end" value="11:00" required>
              </label>
              <label class="tt2d-field-block"><span class="tt2d-label">รหัสวิชา</span>
                <input type="text" name="code" maxlength="20" placeholder="เช่น MKT201">
              </label>
              <label class="tt2d-field-block"><span class="tt2d-label">ห้องเรียน</span>
                <input type="text" name="room" maxlength="40" placeholder="เช่น QS 2204">
              </label>
            </div>
            <div class="tt2d-form-footer">
              <button type="submit" class="secondary tt2d-submit-btn">${icon("calendarPlus")}เพิ่มลงตารางเรียน</button>
              <p class="helper" role="alert" data-form-error></p>
            </div>
          </form>
        </section>
      </div>
    `;

    return `
      ${aiToolsHtml}
      <div class="tt2d-grid-head">
        <h2>ตารางรายสัปดาห์</h2>
        <p>ลากวิชาไปวางช่องอื่นเพื่อย้ายเวลา ระบบบันทึกให้ทันที</p>
      </div>
      <div class="tt2d-scroll" data-tt2d-root data-start-hour="${startHour}" data-end-hour="${endHour}">
        <div class="tt2d-grid" style="--tt-days:${visibleDays.length}">
          <div class="tt2d-time-col">
            <div class="tt2d-day-header"><strong>เวลา</strong><span>วัน</span></div>
            <div class="tt2d-time-body" style="height:${totalHeight}px">${timeAxisHtml}</div>
          </div>
          ${dayColumnsHtml}
        </div>
      </div>
    `;
  }


  // Show the attached timetable image (thumbnail + name) in the REG import drop zone.
  function updateDropPreview(fileInput) {
    const drop = fileInput?.closest("[data-tt-import-drop]");
    if (!drop) return;
    const file = fileInput.files?.[0];
    const nameEl = drop.querySelector("[data-tt-file-name]");
    const thumb = drop.querySelector("[data-tt-file-thumb]");
    if (thumb?.dataset.url) URL.revokeObjectURL(thumb.dataset.url);
    if (file) {
      const url = URL.createObjectURL(file);
      if (thumb) { thumb.src = url; thumb.dataset.url = url; }
      if (nameEl) nameEl.textContent = file.name + " · " + Math.max(1, Math.round(file.size / 1024)) + " KB";
    }
    drop.classList.toggle("has-file", Boolean(file));
  }

  function bind2DEvents(containerEl, getSchedule, onSaveSchedule) {
    if (!containerEl) return;
    let draggedIndex = null;

    containerEl.addEventListener("dragstart", event => {
      const block = event.target.closest("[data-tt-drag-index]");
      if (!block) return;
      draggedIndex = Number(block.dataset.ttDragIndex);
      block.classList.add("is-dragging");
      try { event.dataTransfer.setData("text/plain", String(draggedIndex)); } catch {}
      event.dataTransfer.effectAllowed = "move";
    });

    let activeDropCell = null;

    containerEl.addEventListener("dragend", event => {
      const block = event.target.closest("[data-tt-drag-index]");
      if (block) block.classList.remove("is-dragging");
      if (activeDropCell) {
        activeDropCell.classList.remove("is-drop-over");
        activeDropCell = null;
      }
      draggedIndex = null;
    });

    containerEl.addEventListener("dragover", event => {
      const cell = event.target.closest("[data-tt-drop]");
      if (!cell || draggedIndex === null) return;
      event.preventDefault();
      event.dataTransfer.dropEffect = "move";
      if (activeDropCell !== cell) {
        if (activeDropCell) activeDropCell.classList.remove("is-drop-over");
        cell.classList.add("is-drop-over");
        activeDropCell = cell;
      }
    });

    containerEl.addEventListener("dragleave", event => {
      const cell = event.target.closest("[data-tt-drop]");
      if (cell && cell === activeDropCell) {
        cell.classList.remove("is-drop-over");
        activeDropCell = null;
      }
    });

    containerEl.addEventListener("drop", event => {
      const cell = event.target.closest("[data-tt-drop]");
      if (!cell) return;
      event.preventDefault();
      if (activeDropCell) {
        activeDropCell.classList.remove("is-drop-over");
        activeDropCell = null;
      }
      cell.classList.remove("is-drop-over");
      const rawIdx = draggedIndex !== null ? String(draggedIndex) : (event.dataTransfer?.getData("text/plain") ?? "");
      if (rawIdx === "") return;
      const idx = Number(rawIdx);
      const schedule = getSchedule();
      if (!Number.isInteger(idx) || !schedule[idx]) return;

      const gridStartHour = Number.isFinite(Number(containerEl.dataset.startHour)) ? Number(containerEl.dataset.startHour) : START_HOUR;
      const gridEndHour = Number.isFinite(Number(containerEl.dataset.endHour)) ? Number(containerEl.dataset.endHour) : END_HOUR;
      const targetDay = cell.dataset.day;
      const targetHour = Number(cell.dataset.hour);
      const item = schedule[idx];
      const duration = Math.max(30, toMin(item.end) - toMin(item.start));
      const newStartMin = Math.max(gridStartHour * 60, Math.min(gridEndHour * 60, targetHour * 60));
      const newEndMin = Math.min((gridEndHour + 1) * 60, newStartMin + duration);

      const next = schedule.map((entry, i) =>
        i === idx
          ? { ...entry, day: targetDay, start: toClock(newStartMin), end: toClock(newEndMin) }
          : entry
      );
      lastPlaced = {
        key: `${targetDay}|${toClock(newStartMin)}|${toClock(newEndMin)}|${item.course}`,
        at: Date.now()
      };
      onSaveSchedule(next, `ย้ายวิชา ${item.course} ไปวัน${targetDay} ${toClock(newStartMin)}–${toClock(newEndMin)} น. แล้ว`);
    });

    containerEl.addEventListener("click", event => {
      const moveBtn = event.target.closest("[data-tt-move-index]");
      if (moveBtn) {
        event.stopPropagation();
        const idx = Number(moveBtn.dataset.ttMoveIndex);
        const schedule = getSchedule();
        const item = schedule[idx];
        if (!item) return;
        const dlg = document.querySelector("#dialog");
        if (!dlg) return;
        const dayOptions = DAYS.map(d => `<option value="${esc(d)}"${d === item.day ? " selected" : ""}>วัน${esc(d)}</option>`).join("");
        dlg.innerHTML = `<div class="dialog-head"><h2 id="dialog-title">ย้ายวัน/เวลาวิชา ${esc(item.course)}</h2>
          <button type="button" class="quiet" data-tt-move-cancel>ปิด</button></div>
          <form class="form" data-tt-move-form>
            <label class="field">วันเรียน<select name="day">${dayOptions}</select></label>
            <div class="field-grid">
              <label class="field">เวลาเริ่ม<input type="time" name="start" value="${esc(item.start)}" required></label>
              <label class="field">เวลาสิ้นสุด<input type="time" name="end" value="${esc(item.end)}" required></label>
            </div>
            <p class="helper" role="alert" data-tt-move-error></p>
            <div class="actions"><button type="submit" class="primary">บันทึกเวลาย้าย</button>
              <button type="button" class="secondary" data-tt-move-cancel>ยกเลิก</button></div>
          </form>`;
        root.HappiUUtils.openModal(dlg, moveBtn);
        dlg.querySelectorAll("[data-tt-move-cancel]").forEach(btn => btn.addEventListener("click", () => dlg.close()));
        dlg.querySelector("[data-tt-move-form]")?.addEventListener("submit", e => {
          e.preventDefault();
          const fd = new FormData(e.target);
          const day = String(fd.get("day") || item.day);
          const start = String(fd.get("start") || "");
          const end = String(fd.get("end") || "");
          if (!start || !end || start >= end) {
            const errEl = dlg.querySelector("[data-tt-move-error]");
            if (errEl) errEl.textContent = "เวลาสิ้นสุดต้องมากกว่าเวลาเริ่ม";
            return;
          }
          const next = schedule.map((entry, i) => (i === idx ? { ...entry, day, start, end } : entry));
          dlg.close();
          lastPlaced = {
            key: `${day}|${start}|${end}|${item.course}`,
            at: Date.now()
          };
          onSaveSchedule(next, `ย้ายวิชา ${item.course} ไปวัน${day} ${start}–${end} น. แล้ว`);
        });
        return;
      }

      const delBtn = event.target.closest("[data-tt-delete-index]");
      if (!delBtn) return;
      event.stopPropagation();
      const idx = Number(delBtn.dataset.ttDeleteIndex);
      const schedule = getSchedule();
      const removed = schedule[idx];
      if (!removed) return;
      const next = schedule.filter((_, i) => i !== idx);
      onSaveSchedule(next, `ลบวิชา ${removed.course} ออกจากตารางเรียนแล้ว`);
    });
  }

  root.HappiUTimetable2D = {
    render2DTimetable,
    bind2DEvents,
    updateDropPreview,
    DAYS
  };
})(typeof globalThis !== "undefined" ? globalThis : this);
