/* === HappiU 2D Timetable (Day x Time) with Drag & Drop + AI Schedule Generator === */
(function (root) {
  const DAYS = ["จันทร์", "อังคาร", "พุธ", "พฤหัสบดี", "ศุกร์", "เสาร์", "อาทิตย์"];
  const DAY_SHORT = ["จ.", "อ.", "พ.", "พฤ.", "ศ.", "ส.", "อา."];
  const DAY_DOTS = ["d-mon", "d-tue", "d-wed", "d-thu", "d-fri", "d-sat", "d-sun"];
  const START_HOUR = 8;
  const END_HOUR = 17;
  const MOB_HOUR_PX = 68;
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

  function pad2(n) {
    return String(n).padStart(2, "0");
  }

  function esc(v) {
    return root.HappiUUtils.escapeHtml(v);
  }

  function render2DTimetable(student, workList, { mode = "all", controlsHtml = "", hideHint = false, editMode = false, activeDay = "" } = {}) {
    const schedule = Array.isArray(student?.schedule) ? student.schedule : [];
    const jobs = Array.isArray(workList) ? workList.filter(w => w && w.shift) : [];
    const courseCodes = [...new Set(schedule.map(l => l.code || l.course))];

    // Auto-fit dynamic period range to actual visible classes/shifts
    const activeStarts = [];
    const activeEnds = [];
    if (mode !== "job") {
      schedule.forEach(item => {
        if (item?.start && item?.end) {
          activeStarts.push(toMin(item.start));
          activeEnds.push(toMin(item.end));
        }
      });
    }
    if (mode !== "study") {
      jobs.forEach(({ shift }) => {
        if (shift?.start && shift?.end) {
          activeStarts.push(toMin(shift.start));
          activeEnds.push(toMin(shift.end));
        }
      });
    }

    let startHour = START_HOUR;
    let endHour = END_HOUR; // exclusive upper hour bound
    if (activeStarts.length) {
      startHour = Math.max(0, Math.floor(Math.min(...activeStarts) / 60));
      endHour = Math.min(24, Math.ceil(Math.max(...activeEnds) / 60));
      if (endHour - startHour < 4) {
        startHour = Math.max(0, startHour - 1);
        endHour = Math.min(24, startHour + 4);
      }
    }

    const numHours = Math.max(4, endHour - startHour);
    const totalMin = numHours * 60;
    const hoursRange = Array.from({ length: numHours }, (_, i) => startHour + i);
    const periodHeadHtml = hoursRange
      .map(h => `<div class="tt2d-reg-period">${pad2(h)}:00–${pad2(h)}:50</div>`)
      .join("");

    const activePlacedKey = lastPlaced && Date.now() - lastPlaced.at < 1500 ? lastPlaced.key : null;
    const todayKey = DAYS[(new Date().getDay() + 6) % 7];

    const visibleDays = DAYS.map((day, idx) => ({ day, idx })).filter(({ day }) => {
      if (day !== "เสาร์" && day !== "อาทิตย์") return true;
      if (mode !== "study") return true;
      return schedule.some(item => item.day === day);
    });

    const dayRowsHtml = visibleDays.map(({ day, idx: dIdx }) => {
      const cellsHtml = hoursRange
        .map(h => `<div class="tt2d-reg-cell"${editMode ? ` data-tt-drop data-day="${esc(day)}" data-hour="${h}" title="วางวิชาลงวัน${esc(day)} คาบ ${pad2(h)}:00–${pad2(h)}:50"` : ""}></div>`)
        .join("");

      const studyBlocks = mode === "job"
        ? []
        : schedule
            .map((item, idx) => ({ item, idx }))
            .filter(({ item }) => item.day === day)
            .map(({ item, idx }) => {
              const fromM = Math.max(startHour * 60, toMin(item.start));
              const toM = Math.min(endHour * 60, Math.max(fromM + 30, toMin(item.end)));
              const leftPct = ((fromM - startHour * 60) / totalMin) * 100;
              const widthPct = ((toM - fromM) / totalMin) * 100;
              const toneIdx = Math.max(0, courseCodes.indexOf(item.code || item.course)) % 6;
              const blockKey = `${day}|${item.start}|${item.end}|${item.course}`;
              const placedCls = activePlacedKey && blockKey === activePlacedKey ? " is-just-placed" : "";
              const subLine = [item.start + "–" + item.end, item.room].filter(Boolean).join(" · ");
              const toolsHtml = editMode
                ? `<span class="tt2d-reg-tools">
                    <button type="button" class="tt2d-move" data-tt-move-index="${idx}" aria-label="ย้ายวันหรือเวลาวิชา ${esc(item.course)}" title="ย้ายวัน/เวลา (รองรับคีย์บอร์ด)">⇄</button>
                    <button type="button" class="tt2d-del" data-tt-delete-index="${idx}" aria-label="ลบวิชา ${esc(item.course)}" title="ลบวิชานี้">×</button>
                  </span>`
                : "";
              return `
                <div class="tt2d-reg-ev is-study pc-tone-${toneIdx}${placedCls}${editMode ? " is-editable" : ""}"${editMode ? ` draggable="true" data-tt-drag-index="${idx}"` : ""}
                     style="left:calc(${leftPct.toFixed(4)}% + 4px);width:calc(${widthPct.toFixed(4)}% - 8px)"
                     title="${esc(item.course)} (${esc(subLine)})${editMode ? " — ลากเพื่อย้ายวันหรือคาบเวลา" : ""}">
                  ${toolsHtml}
                  ${item.code ? `<span class="tt2d-reg-code">${esc(item.code)}</span>` : ""}
                  <strong class="tt2d-reg-title"><span class="sr-only">วัน${esc(day)} </span>${esc(item.course)}</strong>
                  <span class="tt2d-reg-sub">${esc(subLine)}</span>
                </div>
              `;
            });

      const jobBlocks = mode === "study"
        ? []
        : jobs
            .filter(({ shift }) => shift.day === day)
            .map(({ job, shift }) => {
              const fromM = Math.max(startHour * 60, toMin(shift.start));
              const toM = Math.min(endHour * 60, Math.max(fromM + 30, toMin(shift.end)));
              const leftPct = ((fromM - startHour * 60) / totalMin) * 100;
              const widthPct = ((toM - fromM) / totalMin) * 100;
              const subLine = [shift.start + "–" + shift.end, job.location || ""].filter(Boolean).join(" · ");
              return `
                <div class="tt2d-reg-ev is-job"
                     style="left:calc(${leftPct.toFixed(4)}% + 4px);width:calc(${widthPct.toFixed(4)}% - 8px)"
                     title="${esc(job.title)} (${esc(subLine)})">
                  <span class="tt2d-reg-code">งานพาร์ตไทม์</span>
                  <strong class="tt2d-reg-title">${esc(job.title)}</strong>
                  <span class="tt2d-reg-sub">${esc(subLine)}</span>
                </div>
              `;
            });

      const isEmpty = !studyBlocks.length && !jobBlocks.length;
      const isToday = day === todayKey;
      return `
        <div class="tt2d-reg-row${isToday ? " is-today" : ""}${isEmpty ? " is-empty" : ""}" data-day-row="${esc(day)}">
          <div class="tt2d-reg-day">
            <i class="tt2d-day-dot ${DAY_DOTS[dIdx]}" aria-hidden="true"></i>
            <span>${esc(day)}</span>
            ${isToday ? '<em class="tt2d-today-tag">วันนี้</em>' : ""}
          </div>
          <div class="tt2d-reg-track">
            ${cellsHtml}
            ${isEmpty ? '<div class="tt2d-empty-label">ว่างทั้งวัน</div>' : studyBlocks.join("") + jobBlocks.join("")}
          </div>
        </div>
      `;
    }).join("");

    // Build Mobile Vertical Daily Timetable (Left = Time, Header = Current/Selected Day)
    const mobDay = DAYS.includes(activeDay) ? activeDay : todayKey;
    const mobDayIdx = DAYS.indexOf(mobDay);
    const prevDay = DAYS[(mobDayIdx + 6) % 7];
    const nextDay = DAYS[(mobDayIdx + 1) % 7];
    const mobIsToday = mobDay === todayKey;

    const mobDayStripHtml = DAYS.map((day, idx) => {
      const hasStudy = mode !== "job" && schedule.some(l => l.day === day);
      const hasJob = mode !== "study" && jobs.some(({ shift }) => shift.day === day);
      const isSelected = day === mobDay;
      const isTodayBtn = day === todayKey;
      return `<button type="button" class="tt2d-mob-daybtn${isTodayBtn ? " is-today" : ""}" data-action="schedule-day" data-id="${esc(day)}" aria-pressed="${isSelected}" aria-label="วัน${esc(day)}${isTodayBtn ? " (วันนี้)" : ""}${hasStudy ? " มีเรียน" : ""}${hasJob ? " มีงาน" : ""}">
        <span class="tt2d-mob-dayshort">${DAY_SHORT[idx]}</span>
        <span class="tt2d-mob-daydots" aria-hidden="true">${hasStudy ? '<i class="dot-study"></i>' : ""}${hasJob ? '<i class="dot-job"></i>' : ""}${!hasStudy && !hasJob ? '<i class="dot-none"></i>' : ""}</span>
      </button>`;
    }).join("");

    const mobEventsRaw = [
      ...(mode === "job"
        ? []
        : schedule
            .map((item, idx) => ({ item, idx }))
            .filter(({ item }) => item.day === mobDay)
            .map(({ item, idx }) => ({
              kind: "study",
              idx,
              from: toMin(item.start),
              to: Math.max(toMin(item.start) + 30, toMin(item.end)),
              code: item.code || "",
              title: item.course,
              sub: [item.start + "–" + item.end, item.room].filter(Boolean).join(" · "),
              toneIdx: Math.max(0, courseCodes.indexOf(item.code || item.course)) % 6,
              blockKey: `${mobDay}|${item.start}|${item.end}|${item.course}`
            }))),
      ...(mode === "study"
        ? []
        : jobs
            .filter(({ shift }) => shift.day === mobDay)
            .map(({ job, shift }) => ({
              kind: "job",
              idx: -1,
              from: toMin(shift.start),
              to: Math.max(toMin(shift.start) + 30, toMin(shift.end)),
              code: "งานพาร์ตไทม์",
              title: job.title,
              sub: [shift.start + "–" + shift.end, job.location || ""].filter(Boolean).join(" · "),
              toneIdx: -1,
              blockKey: ""
            })))
    ].sort((a, b) => a.from - b.from || a.to - b.to);

    // Simple lane assignment if any two events on the same day overlap
    const laneEnds = [];
    const mobEvents = mobEventsRaw.map(ev => {
      let lane = laneEnds.findIndex(endMin => endMin <= ev.from);
      if (lane === -1) {
        lane = laneEnds.length;
        laneEnds.push(ev.to);
      } else {
        laneEnds[lane] = ev.to;
      }
      return { ...ev, lane };
    });
    const mobLaneCount = Math.max(1, laneEnds.length);

    let mobStartHour = 8;
    let mobEndHour = 13; // compact default when day is empty (08:00–12:50)
    if (mobEvents.length) {
      mobStartHour = Math.max(0, Math.floor(Math.min(...mobEvents.map(e => e.from)) / 60));
      mobEndHour = Math.min(24, Math.ceil(Math.max(...mobEvents.map(e => e.to)) / 60));
      if (mobEndHour - mobStartHour < 4) {
        mobStartHour = Math.max(0, mobStartHour - 1);
        mobEndHour = Math.min(24, mobStartHour + 4);
      }
    }
    const mobNumHours = Math.max(4, mobEndHour - mobStartHour);
    const mobHoursRange = Array.from({ length: mobNumHours }, (_, i) => mobStartHour + i);
    const mobTimeCellsHtml = mobHoursRange
      .map(h => `<div class="tt2d-mob-time-cell"><strong>${pad2(h)}:00</strong><span>${pad2(h)}:50</span></div>`)
      .join("");
    const mobHourRowsHtml = mobHoursRange
      .map(() => `<div class="tt2d-mob-hour-row"></div>`)
      .join("");

    const mobBlocksHtml = mobEvents.map(ev => {
      const fromM = Math.max(mobStartHour * 60, ev.from);
      const toM = Math.min(mobEndHour * 60, Math.max(fromM + 30, ev.to));
      const topPx = ((fromM - mobStartHour * 60) / 60) * MOB_HOUR_PX;
      const heightPx = Math.max(46, ((toM - fromM) / 60) * MOB_HOUR_PX);
      const laneWidth = 100 / mobLaneCount;
      const laneLeft = ev.lane * laneWidth;
      const placedCls = activePlacedKey && ev.blockKey === activePlacedKey ? " is-just-placed" : "";
      const isStudy = ev.kind === "study";
      const toolsHtml = isStudy && editMode
        ? `<span class="tt2d-reg-tools">
            <button type="button" class="tt2d-move" data-tt-move-index="${ev.idx}" aria-label="ย้ายวันหรือเวลาวิชา ${esc(ev.title)}" title="ย้ายวัน/เวลา">⇄</button>
            <button type="button" class="tt2d-del" data-tt-delete-index="${ev.idx}" aria-label="ลบวิชา ${esc(ev.title)}" title="ลบวิชานี้">×</button>
          </span>`
        : "";
      const cls = isStudy
        ? `tt2d-mob-ev is-study pc-tone-${ev.toneIdx}${placedCls}${editMode ? " is-editable" : ""}`
        : "tt2d-mob-ev is-job";
      return `
        <div class="${cls}"
             style="top:${(topPx + 4).toFixed(1)}px;height:${(heightPx - 8).toFixed(1)}px;left:calc(${laneLeft.toFixed(2)}% + 6px);width:calc(${laneWidth.toFixed(2)}% - 12px)">
          ${toolsHtml}
          ${ev.code ? `<span class="tt2d-mob-code">${esc(ev.code)}</span>` : ""}
          <strong class="tt2d-mob-title">${esc(ev.title)}</strong>
          <span class="tt2d-mob-sub">${esc(ev.sub)}</span>
        </div>
      `;
    }).join("");

    let mobEmptyHtml = "";
    if (!mobEvents.length) {
      const nextBusyDay = DAYS.find(d =>
        (mode !== "job" && schedule.some(l => l.day === d)) ||
        (mode !== "study" && jobs.some(({ shift }) => shift.day === d))
      );
      const nextBusyCount = nextBusyDay
        ? (mode !== "job" ? schedule.filter(l => l.day === nextBusyDay).length : 0) +
          (mode !== "study" ? jobs.filter(({ shift }) => shift.day === nextBusyDay).length : 0)
        : 0;
      mobEmptyHtml = `
        <div class="tt2d-mob-empty">
          <strong>ว่างทั้งวัน</strong>
          <span>ไม่มีรายการในวัน${esc(mobDay)}</span>
          ${nextBusyDay ? `<button type="button" class="tt2d-mob-jump" data-action="schedule-day" data-id="${esc(nextBusyDay)}">ดูวัน${esc(nextBusyDay)} (${nextBusyCount} รายการ) →</button>` : ""}
        </div>`;
    }

    const mobDayViewHtml = `
      <div class="tt2d-mob-day-view">
        <div class="tt2d-mob-daybar schedule-days" role="group" aria-label="เลือกวันแสดงตาราง">
          ${mobDayStripHtml}
        </div>
        <div class="tt2d-mob-table" style="--tt-mob-hour-px:${MOB_HOUR_PX}px">
          <div class="tt2d-mob-head">
            <div class="tt2d-mob-corner">เวลา</div>
            <div class="tt2d-mob-daytitle">
              <button type="button" class="tt2d-mob-navbtn" data-action="schedule-day" data-id="${esc(prevDay)}" aria-label="วันก่อนหน้า (วัน${esc(prevDay)})">‹</button>
              <div class="tt2d-mob-daymeta">
                <i class="tt2d-day-dot ${DAY_DOTS[mobDayIdx]}" aria-hidden="true"></i>
                <strong>วัน${esc(mobDay)}</strong>
                ${mobIsToday ? '<em class="tt2d-today-tag">วันนี้</em>' : ""}
                ${mobEvents.length ? `<span class="tt2d-mob-daycnt">· ${mobEvents.length} รายการ</span>` : ""}
              </div>
              <button type="button" class="tt2d-mob-navbtn" data-action="schedule-day" data-id="${esc(nextDay)}" aria-label="วันถัดไป (วัน${esc(nextDay)})">›</button>
            </div>
          </div>
          <div class="tt2d-mob-body">
            <div class="tt2d-mob-times">${mobTimeCellsHtml}</div>
            <div class="tt2d-mob-track" style="height:${mobNumHours * MOB_HOUR_PX}px">
              ${mobHourRowsHtml}
              ${mobEvents.length ? mobBlocksHtml : mobEmptyHtml}
            </div>
          </div>
        </div>
      </div>
    `;

    if (lastPlaced) lastPlaced = null;

    // Demo mode: sample timetable pictures. Clicking one makes the server lay that timetable into the student's schedule.
    const DEMO_TIMETABLES = [
      { id: "eng-y2", title: "วิศวกรรมคอมพิวเตอร์ ปี 2", subtitle: "6 วิชา", image: "img/demo-timetables/eng-y2.svg" },
      { id: "biz-y1", title: "บริหารธุรกิจ ปี 1", subtitle: "5 วิชา", image: "img/demo-timetables/biz-y1.svg" },
      { id: "comm-y3", title: "นิเทศศาสตร์ ปี 3", subtitle: "6 วิชา", image: "img/demo-timetables/comm-y3.svg" }
    ];
    // Show/hide state survives re-renders (the page redraws after every change).
    const demoOpen = (() => { try { return localStorage.getItem("happiu.demoPickerOpen") !== "0"; } catch { return true; } })();
    const demoPickerHtml = `
      <div class="tt2d-demo-picker" role="group" aria-label="เลือกรูปตารางเรียนตัวอย่าง">
        <div class="tt2d-label-row">
          <span class="tt2d-label">เลือกรูปตารางเรียนตัวอย่าง</span>
          <span class="tt2d-demo-badge">โหมดเดโม</span>
          <button type="button" class="text-button tt2d-demo-toggle" data-action="toggle-demo-picker" aria-expanded="${demoOpen}" aria-controls="tt2d-demo-body">${demoOpen ? "ซ่อนตัวเลือก" : "แสดงตัวเลือก"}</button>
        </div>
        <div id="tt2d-demo-body" data-demo-picker-body${demoOpen ? "" : " hidden"}>
        <p class="helper">กดที่รูปตารางที่ต้องการ ระบบจะสร้างตารางเรียนในบัญชีของคุณตามรูปนั้นทันที (ไม่ต้องกดยืนยันอีก) โดยใช้ตัวเลือก "รูปแบบการเพิ่ม" ด้านล่าง</p>
        <div class="tt2d-demo-grid">
          ${DEMO_TIMETABLES.map(t => `
            <button type="button" class="tt2d-demo-card" data-action="demo-timetable" data-id="${esc(t.id)}">
              <img src="${esc(t.image)}" alt="ตัวอย่างรูปตารางเรียน ${esc(t.title)}" loading="lazy" width="480" height="300">
              <strong>${esc(t.title)}</strong>
              <small>${esc(t.subtitle)}</small>
            </button>`).join("")}
        </div>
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

    const hintCopy = editMode
      ? '<strong>โหมดแก้ไขตาราง:</strong> ลากกล่องวิชาไปวางวันหรือคาบเวลาที่ต้องการ หรือกด <strong>⇄ / ×</strong> เพื่อย้ายหรือลบวิชา (บันทึกให้อัตโนมัติ)'
      : '<strong>เคล็ดลับ:</strong> ตารางถูกล็อกกันพลาดอยู่ — กดปุ่ม <strong>"แก้ไขตาราง"</strong> มุมขวาบนเมื่อต้องการลากย้ายหรือลบวิชา';

    const hintHtml = hideHint
      ? ""
      : `
      <div class="tt2d-u-tip${editMode ? " is-editing" : ""}">
        <span class="tt2d-u-tip-ic" aria-hidden="true"><img class="icon-3d" src="img/icons-3d/tip-bulb.png" alt=""></span>
        <span>${hintCopy}</span>
        <button type="button" class="tt2d-hint-close" data-action="dismiss-schedule-hint" aria-label="ปิดเคล็ดลับ" title="ปิดเคล็ดลับ"><span aria-hidden="true">×</span></button>
      </div>`;

    return `
      ${aiToolsHtml}
      <section class="tt2d-unified-card${editMode ? " is-editing" : ""}">
        ${controlsHtml}
        ${hintHtml}
        <div class="tt2d-views-wrap" data-tt2d-root data-start-hour="${startHour}" data-end-hour="${endHour - 1}" data-edit-mode="${editMode ? "true" : "false"}">
          <div class="tt2d-reg-scroll">
            <div class="tt2d-reg-table" style="--tt-hours:${numHours}">
              <div class="tt2d-reg-head">
                <div class="tt2d-reg-corner">วัน / คาบเวลา</div>
                <div class="tt2d-reg-periods">${periodHeadHtml}</div>
              </div>
              ${dayRowsHtml}
            </div>
          </div>
          ${mobDayViewHtml}
        </div>
      </section>
    `;
  }

  function bind2DEvents(containerEl, getSchedule, onSaveSchedule) {
    if (!containerEl) return;
    let draggedIndex = null;

    containerEl.addEventListener("dragstart", event => {
      if (containerEl.dataset.editMode !== "true") {
        event.preventDefault();
        return;
      }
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
      if (!delBtn || containerEl.dataset.editMode !== "true") return;
      event.stopPropagation();
      const idx = Number(delBtn.dataset.ttDeleteIndex);
      const schedule = getSchedule();
      const removed = schedule[idx];
      if (!removed) return;
      const dlg = document.querySelector("#dialog");
      if (!dlg) {
        const next = schedule.filter((_, i) => i !== idx);
        onSaveSchedule(next, `ลบวิชา ${removed.course} ออกจากตารางเรียนแล้ว`);
        return;
      }
      dlg.innerHTML = `<div class="dialog-head"><h2 id="dialog-title">ยืนยันการลบวิชาเรียน</h2>
        <button type="button" class="quiet" data-tt-del-cancel>ปิด</button></div>
        <p>ต้องการลบวิชา <strong>${esc(removed.course)}</strong> (วัน${esc(removed.day)} ${esc(removed.start)}–${esc(removed.end)} น.) ออกจากตารางเรียนใช่หรือไม่?</p>
        <div class="actions">
          <button type="button" class="danger" data-tt-del-confirm>ยืนยันลบวิชานี้</button>
          <button type="button" class="secondary" data-tt-del-cancel>ยกเลิก</button>
        </div>`;
      root.HappiUUtils.openModal(dlg, delBtn);
      dlg.querySelectorAll("[data-tt-del-cancel]").forEach(btn => btn.addEventListener("click", () => dlg.close()));
      dlg.querySelector("[data-tt-del-confirm]")?.addEventListener("click", () => {
        dlg.close();
        const latest = getSchedule();
        const next = latest.filter((_, i) => i !== idx);
        onSaveSchedule(next, `ลบวิชา ${removed.course} ออกจากตารางเรียนแล้ว`);
      });
    });
  }

  root.HappiUTimetable2D = {
    render2DTimetable,
    bind2DEvents,
    DAYS
  };
})(typeof globalThis !== "undefined" ? globalThis : this);
