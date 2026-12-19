/* === HappiU 2D Timetable (Day x Time) with Drag & Drop + AI Schedule Generator === */
(function (root) {
  const DAYS = ["จันทร์", "อังคาร", "พุธ", "พฤหัสบดี", "ศุกร์", "เสาร์", "อาทิตย์"];
  const SHORT_DAYS = ["จ.", "อ.", "พ.", "พฤ.", "ศ.", "ส.", "อา."];
  const START_HOUR = 8;
  const END_HOUR = 21; // 08:00 - 21:00
  const ROW_HEIGHT = 48; // px per hour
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

  function render2DTimetable(student, workList, { mode = "all" } = {}) {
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

    const dayColumnsHtml = DAYS.map((day, dIdx) => {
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
              const toneIdx = Math.max(0, courseCodes.indexOf(item.code || item.course)) % 6;
              const blockKey = `${day}|${item.start}|${item.end}|${item.course}`;
              const placedCls = activePlacedKey && blockKey === activePlacedKey ? " is-just-placed" : "";
              return `
                <div class="tt2d-block is-study tone-${toneIdx}${placedCls}" draggable="true"
                     data-tt-drag-index="${idx}"
                     style="top:${top + 2}px;height:${height}px"
                     title="ลากหรือกดปุ่มย้ายเพื่อเปลี่ยนวันหรือเวลาเรียน">
                  <div class="tt2d-block-head">
                    <span class="tt2d-time"><span class="sr-only">วัน${esc(day)} </span>${esc(item.start)}–${esc(item.end)}</span>
                    <span class="tt2d-block-actions">
                      <button type="button" class="tt2d-move" data-tt-move-index="${idx}" aria-label="ย้ายวันหรือเวลาวิชา ${esc(item.course)}" title="ย้ายวัน/เวลา (รองรับคีย์บอร์ด)">⇄</button>
                      <button type="button" class="tt2d-del" data-tt-delete-index="${idx}" aria-label="ลบวิชา ${esc(item.course)}" title="ลบวิชานี้">×</button>
                    </span>
                  </div>
                  <strong class="tt2d-title">${esc(item.course)}</strong>
                  ${item.room || item.code ? `<span class="tt2d-meta">${esc([item.code, item.room].filter(Boolean).join(" · "))}</span>` : ""}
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

    // Demo mode: sample timetable pictures. Clicking one makes the server lay that timetable into the student's schedule.
    const DEMO_TIMETABLES = [
      { id: "eng-y2", title: "วิศวกรรมคอมพิวเตอร์ ปี 2", subtitle: "6 วิชา", image: "img/demo-timetables/eng-y2.svg" },
      { id: "biz-y1", title: "บริหารธุรกิจ ปี 1", subtitle: "5 วิชา", image: "img/demo-timetables/biz-y1.svg" },
      { id: "comm-y3", title: "นิเทศศาสตร์ ปี 3", subtitle: "6 วิชา", image: "img/demo-timetables/comm-y3.svg" }
    ];
    const demoPickerHtml = `
      <div class="tt2d-demo-picker" role="group" aria-label="เลือกรูปตารางเรียนตัวอย่าง">
        <div class="tt2d-label-row">
          <span class="tt2d-label">เลือกรูปตารางเรียนตัวอย่าง</span>
          <span class="tt2d-demo-badge">โหมดเดโม</span>
        </div>
        <p class="helper">กดที่รูปตารางที่ต้องการ ระบบจะสร้างตารางเรียนในบัญชีของคุณตามรูปนั้นทันที (ไม่ต้องกดยืนยันอีก) โดยใช้ตัวเลือก "รูปแบบการเพิ่ม" ด้านล่าง</p>
        <div class="tt2d-demo-grid">
          ${DEMO_TIMETABLES.map(t => `
            <button type="button" class="tt2d-demo-card" data-action="demo-timetable" data-id="${esc(t.id)}">
              <img src="${esc(t.image)}" alt="ตัวอย่างรูปตารางเรียน ${esc(t.title)}" loading="lazy" width="480" height="300">
              <strong>${esc(t.title)}</strong>
              <small>${esc(t.subtitle)}</small>
            </button>`).join("")}
        </div>
      </div>`;

    const aiToolsHtml = `
      <div class="tt2d-tools-grid">
        <section class="panel tt2d-tool-card tt2d-ai-panel">
          <div class="tt2d-card-header">
            <h2 class="heading-with-3d"><img class="icon-3d-lg" src="img/icons-3d/ai-sparkle.png" alt="">สร้างตารางเรียนด้วย AI</h2>
            <p class="helper">วางข้อความ (1 วิชาต่อบรรทัด) หรืออัปโหลดรูปตารางเรียน ให้ AI จัดลงตาราง</p>
          </div>
          ${demoPickerHtml}
          <form class="tt2d-tool-form" data-form="ai-schedule">
            <div class="tt2d-field-block">
              <div class="tt2d-label-row">
                <label class="tt2d-label" for="tt2d-ai-text">ข้อความตารางเรียน</label>
                <button type="button" class="tt2d-sample-btn" data-tt-fill-sample>ใส่ตัวอย่างข้อความ</button>
              </div>
              <textarea id="tt2d-ai-text" name="text" rows="4" maxlength="2000" placeholder="เช่น&#10;จันทร์ 09:00-11:00 แคลคูลัส 1 MTH101 ห้อง SC2101&#10;พุธ 13:00-15:00 การสื่อสารภาษาอังกฤษ ENG101 ห้อง HS3301"></textarea>
            </div>
            <div class="tt2d-ai-row">
              <div class="tt2d-field-block">
                <span class="tt2d-label">รูปตารางเรียน (ถ้ามี)</span>
                <label class="tt2d-file-picker">
                  <input type="file" name="scheduleImage" accept="image/jpeg,image/png,image/webp" data-tt-file-input>
                  <span class="tt2d-file-btn">เลือกรูป</span>
                  <span class="tt2d-file-name" data-tt-file-name>ยังไม่ได้เลือกไฟล์</span>
                </label>
              </div>
              <div class="tt2d-field-block">
                <label class="tt2d-label" for="tt2d-ai-mode">รูปแบบการเพิ่ม</label>
                <select id="tt2d-ai-mode" name="mode">
                  <option value="merge">เพิ่มต่อจากตารางเดิม</option>
                  <option value="replace">แทนที่ตารางเรียนเดิมทั้งหมด</option>
                </select>
              </div>
            </div>
            <div class="tt2d-form-footer">
              <button type="submit" class="primary tt2d-submit-btn"><img class="icon-3d-btn" src="img/icons-3d/ai-sparkle.png" alt="">ให้ AI สร้างตารางเรียน</button>
              <p class="helper" role="alert" data-form-error></p>
            </div>
          </form>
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
              <button type="submit" class="secondary tt2d-submit-btn"><img class="icon-3d-btn" src="img/icons-3d/add-class.png" alt="">เพิ่มลงตารางเรียน</button>
              <p class="helper" role="alert" data-form-error></p>
            </div>
          </form>
        </section>
      </div>
    `;

    return `
      ${aiToolsHtml}
      <div class="tt2d-hint-bar">
        <img class="icon-3d" src="img/icons-3d/tip-bulb.png" alt="">
        <span><strong>เคล็ดลับ:</strong> ลากกล่องวิชาไปวางวันหรือเวลาที่ต้องการเพื่อย้ายตาราง (บันทึกให้อัตโนมัติ)</span>
      </div>
      <div class="tt2d-scroll" data-tt2d-root data-start-hour="${startHour}" data-end-hour="${endHour}">
        <div class="tt2d-grid">
          <div class="tt2d-time-col">
            <div class="tt2d-day-header"><strong>เวลา</strong><span>วัน</span></div>
            <div class="tt2d-time-body" style="height:${totalHeight}px">${timeAxisHtml}</div>
          </div>
          ${dayColumnsHtml}
        </div>
      </div>
    `;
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

    containerEl.addEventListener("change", event => {
      const fileInput = event.target.closest("[data-tt-file-input]");
      if (!fileInput) return;
      const picker = fileInput.closest(".tt2d-file-picker");
      const nameEl = picker?.querySelector("[data-tt-file-name]");
      if (nameEl) {
        const file = fileInput.files?.[0];
        nameEl.textContent = file ? file.name : "ยังไม่ได้เลือกไฟล์";
        picker?.classList.toggle("has-file", Boolean(file));
      }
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
    DAYS
  };
})(typeof globalThis !== "undefined" ? globalThis : this);
