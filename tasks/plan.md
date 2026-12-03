# แผนแก้ไขปัญหาการแสดงผลและ Responsive Layout (เน้นมุมมองแชทและหน้าจอมือถือ/แท็บเล็ต/เดสก์ท็อป)

> **ข้อจำกัดสำคัญ:** ไม่แก้ไขสีระบบหรือ Theme Palette ทั้งหมด ปรับเฉพาะการแสดงผล การจัดวางโครงสร้าง (Layout), Spacing, Breakpoints, Overflow และพฤติกรรม Responsive เท่านั้น และต้องผ่านเกณฑ์ใน `CONSTRAINTS.md` (`npm test` 100%, ไม่มี `backdrop-filter` เพิ่ม, ขนาดปุ่ม `>= 24x24px`, ไม่ปิด Zoom)

---

## 1. สรุปปัญหาที่ตรวจพบ (Root-Cause Audit Findings)

### A. ปัญหาระดับวิกฤตในมุมมองแชท (Chat View)
1. **`!important` ล็อก 2 คอลัมน์บนมือถือ (`<= 820px`) ทำให้ห้องสนทนาบีบจนเหลือ ~14px**
   - **ตำแหน่ง:** `css/06-v2-upgrades.css:154-163` vs `:250-262`
   - **สาเหตุ:** `.chat-shell` กำหนด `grid-template-columns: 300px minmax(0, 1fr) !important;` และ `grid-template-rows: minmax(0, 1fr) !important;` แต่ `@media (max-width: 820px)` ใช้ `grid-template-columns: 1fr;` โดยไม่มี `!important` ทำให้กติกา Desktop ชนะตลอด บนจอ `375px` รายชื่อห้องกว้าง `300px` ส่วนช่องสนทนาโดนบีบเหลือ ~`14px–26px` และบน `320px` เหลือ ~`2px` (ล้นแนวนอน)
2. **ไม่มีโหมดสลับหน้ารายชื่อห้อง ↔ หน้าแชท (Single-Pane Drill-down) บนมือถือ**
   - **ตำแหน่ง:** `js/app.js:1541-1595` (`chatPage()`), `js/app.js:1790-1793` (`render()`), `js/app.js:2462-2464`
   - **สาเหตุ:** `chatPage()` เลือกร้านอัตโนมัติและแสดงทั้ง `.chat-rooms-pane` และ `.chat-thread` พร้อมกันเสมอ ไม่มีปุ่ม `← กลับ` ใน `.chat-peer` และไม่มีสถานะบอกว่าจะแสดงหน้าลิสต์หรือหน้าแชทบนมือถือ
3. **ปุ่มแนบรูป `+` (`.chat-plus`) หลุดสไตล์และขนาดเล็กกว่ามาตรฐาน**
   - **ตำแหน่ง:** `js/app.js:1572` vs `css/01-base-and-assets.css:804-811`
   - **สาเหตุ:** CSS เดิมผูกกับ `.chat-attach-menu .chat-plus` แต่ HTML ปัจจุบันถอด `.chat-attach-menu` ออกแล้ว ปุ่ม `+` จึงกลายเป็นปุ่ม default สีเทาของเบราว์เซอร์ (~`25×32px`) ไม่เข้ากับปุ่มอีโมจิ `40×40px`
4. **Emoji Popup และแถบ Quick-Emoji ล้นขอบจอมือถือเล็ก (`320px–375px`)**
   - **ตำแหน่ง:** `css/05-chat-emojis.css:23-104`, `css/06-v2-upgrades.css:206`
   - **สาเหตุ:** `.chat-emoji-popup` ใช้ `left: 0; width: min(350px, 86vw);` อ้างอิงจากปุ่ม `😊` ซึ่งเยื้องขวาจากขอบซ้าย ~`56px` ทำให้บนจอ `320px–375px` กล่อง Popup ล้นขวาและถูก `overflow: hidden` ของ `.chat-thread` ตัดขอบขวา รวมถึงแถบ `.chat-quick-emojis` พับหลายบรรทัดกินพื้นที่แนวตั้งบนจอมือถือ
5. **ความสูงและ Scroll ซ้อนกันในหน้าแชท (Desktop & Mobile)**
   - **ตำแหน่ง:** `css/01-base-and-assets.css:38, 160` และ `css/06-v2-upgrades.css:121-127, 154-163, 250-262`
   - **สาเหตุ:** Desktop `body.at-chat #app` ยังมี `padding-block: 28px 45px` จาก `.app` ทำให้ `calc(100dvh - 110px)` สูงเกิน `100dvh` เกิด Scrollbar นอกซ้อน Scrollbar ใน ส่วน Mobile `<= 640px` ยังโดน `body:not(.at-login) { padding-bottom: calc(67px + env(safe-area-inset-bottom)) }` ทั้งที่ `#nav` ล่างถูกซ่อนเป็น Drawer แล้ว
6. **Bubble / สติกเกอร์ / ชื่อร้านใน `.chat-peer` ขาด `min-width: 0` และ `max-width` บางจุด**
   - **ตำแหน่ง:** `js/app.js:1588`, `css/01-base-and-assets.css:797`, `css/05-chat-emojis.css:197-224`

### B. ปัญหา App Shell, Header และ Navigation Drawer
7. **Header (`.mast .bar`) ล้นขอบและปุ่มบัญชีทับตรามหาวิทยาลัย on Mobile (`320px–375px`)**
   - **ตำแหน่ง:** `css/01-base-and-assets.css:130, 1099`, `css/03-theme-ios-monor.css:539-573`
   - **สาเหตุ:** กฎ `.mast .university { display: flex }` (`(0,2,0)`) ชนะ `@media(max-width:640px) { .university { display: none } }` (`(0,1,0)`) ทำให้ตรามหาลัยยังแสดงอยู่ เมื่อรวม `#nav-toggle` + โลโก้ + ตรา + ปุ่มบัญชี (`ปันปัน`) + `ออกจากระบบ` บนจอ `320px–375px` จึงเบียดทับตราและดันปุ่ม `ออกจากระบบ` ตกขอบขวา (เกิด horizontal overflow `11–13px`)
8. **Hamburger Menu Drawer ในหน้าแชท (`body.at-chat #nav`) สูงแค่ `66px` บนมือถือ (`<= 640px`)**
   - **ตำแหน่ง:** `css/01-base-and-assets.css:176` vs `css/06-v2-upgrades.css:129-148`
   - **สาเหตุ:** `01-base-and-assets.css` ตั้ง `#nav { height: calc(66px + env(safe-area-inset-bottom)); inset: auto 0 0; }` ที่ `<= 640px` แต่ `06-v2-upgrades.css` ไม่ได้รีเซ็ต `height: auto; bottom: auto; right: auto;` เมื่อเปิด Drawer ในหน้าแชท จึงเหลือความสูงเพียง `66px` เห็นเมนูเดียว
9. **ปุ่ม `#nav-toggle` บนจอ `<= 820px` (นอกหน้าแชท) กดแล้วไม่มีผล**
   - **ตำแหน่ง:** `js/app.js:338`, `css/06-v2-upgrades.css:105-118`
   - **สาเหตุ:** `body.nav-collapsed #app` ถูกครอบด้วย `@media (min-width: 821px)` แต่ JS แสดง `#nav-toggle` ในทุกหน้าที่มี `#nav` ทำให้บนมือถือ/แท็บเล็ต (`<= 820px`) ปุ่ม Hamburger กินพื้นที่ Header โดยไม่มีผล (บนมือถือมี Bottom Tab Bar อยู่แล้ว)

### C. ปัญหา Responsive ของหน้าอื่น ๆ และ Cascade Conflicts
10. **กติกา Desktop ใน `02` และ `03` ทับ `@media (max-width: 640px)` ของ `01` และ `02`**
    - `.recommendations` (`02:443` โดน `03:13-18` ทับ)
    - `body[data-role] .pagehead` (`01:1775` และ `02:447` โดน `03:825-829` ทับ)
    - `.entry-brand` (`01` โดน `02:462` ทับ)
11. **Grid / Card / Stats / Hero ที่บีบตัวบน Tablet (`768px`) และ Small Mobile (`320px–480px`)**
    - `.job-grid` (`01:78`) ยังเป็น 2 คอลัมน์ที่ `641px–900px` จนแคบเกินไปเมื่อมี Sidebar
    - `.stats.income-stats` (`01:114`) ค้าง 3 คอลัมน์ถึง `320px`
    - `.filter-selects` (`01:193`) และ `.tutor-search .tutor-field-row` (`02:711, 743`) ค้าง 2 คอลัมน์ถึง `320px` (และ Desktop ของ `.tutor-field-row` มี 6 คอลัมน์แต่ HTML ใช้ 4 ช่อง)
    - `.tutor-hero-rich` / `.home-hero-rich` ยุบช้าไป (`720px` แทนที่จะเป็น `860px–900px`)
    - `.tt2d-tools-grid` (`06:857-869`) ค้าง 2 คอลัมน์ที่ `901px–1024px` และ `.tt2d-label { white-space: nowrap }` อาจล้นจอ `320px`
    - Profile email (`panpan.s@nu.ac.th · LINE: ...`) ตัดคำกลางโดเมนใน `.profile-info-grid` บนจอแคบ
    - `<section class="entry">` มี `overflow: hidden` (`01:138`) เสี่ยงตัด Dropdown ของ `.nu-combo-list`
    - `dialog#dialog` บน `<= 480px` ควรลด padding และกำหนด `max-height: 90dvh; overflow-y: auto;`
12. **Touch Targets & `z-index`**
    - `#nav` ล่าง (`01:176`) มี `z-index: 3` ชนกับ `.tt2d-block.is-job` (`06:1209`, `z-index: 3`)
    - ปุ่ม `.tt2d-move` / `.tt2d-del` (`24×24px`, `gap: 2px`), `.mast .account` / `#sign-out` บนมือถือ (`34px`) และปุ่ม `.chat-compose-controls` ควรปรับระยะห่าง/ขนาดสัมผัสให้ใช้งานบนนิ้วมือได้สะดวกขึ้นโดยยังคงสีเดิม

---

## 2. การตัดสินใจเชิงสถาปัตยกรรม (Architecture & UX Decisions)

1. **โหมดแชทบนมือถือ (`<= 820px`) แบบ Single-Pane (Inbox ↔ Thread):**
   - เมื่อเข้าหน้าแชทจากหน้าอื่น (`go("chat", { app })`) ให้เปิดเข้าห้องสนทนานั้นเต็มจอ (`mobileChatView = "thread"`) พร้อมปุ่ม **`← ห้องสนทนา`** ใน `.chat-peer` สำหรับสลับกลับไปหน้ารายชื่อห้อง (`mobileChatView = "list"`).
   - เมื่อคลิกเลือกห้องจาก `.chat-rooms-pane` ให้สลับไปแสดง `.chat-thread` เต็มจอโดยไม่เด้งไปติด Scroll ด้านบน; บนจอ `>= 821px` แสดง 2 คอลัมน์คู่กันตามเดิม
   - **ทางเลือกอื่นที่ตัดออก:** แบบเรียงบน-ล่าง (Stacked) เพราะทำให้รายชื่อห้องกินพื้นที่ครึ่งจอบนและเกิด Scroll ซ้อน 3 ชั้น
2. **App Shell & Header บนมือถือ (`<= 640px` / `<= 560px`):**
   - ซ่อน `.university` บนมือถือ (`<= 640px`) อย่างแท้จริงเพื่อไม่ให้ทับปุ่มโปรไฟล์, ซ่อน `#nav-toggle` นอกหน้าแชทเมื่อ `<= 820px` (เพราะมือถือมี Bottom Tab Bar และ `641–820px` ไม่มีกติกา collapse), และจัดสัดส่วน `.mast .bar` ไม่ให้ล้น `320px`
3. **ยึดกติกาไม่เปลี่ยนสี:** ปรับเฉพาะ Geometry, Layout, Flex/Grid, Positioning, Media Query Ordering, Overflow และ Spacing โดยอ้างอิง CSS Tokens / สีที่มีอยู่เดิมทั้งหมด

---

## 3. แผนการดำเนินงานแบบแบ่ง Phase (Vertical Slices)

### Phase 1: App Shell, Header & Mobile Nav Drawer (ฐานโครงสร้างทุกหน้า)
- **Task 1:** แก้ Masthead Header Overflow & Overlap (`320px–640px`) และซ่อน `#nav-toggle` ที่ไม่ทำงานบน `<= 820px` นอกหน้าแชท
- **Task 2:** แก้ `#nav` Drawer ในหน้าแชท (`height: auto`, `bottom: auto`, `top` ตามความสูง `.mast`) และปรับ `z-index` ของ Mobile Bottom `#nav`
- **Checkpoint 1:** ตรวจความกว้าง `scrollWidth <= innerWidth` บนทุกหน้าหลักที่ `320px`, `375px`, `768px`, `1280px`

### Phase 2: ยกเครื่องการแสดงผลหน้าแชททุกขนาดหน้าจอ (Core Chat Fix)
- **Task 3:** แก้ `.chat-shell` Desktop & Tablet (`768px–1280px`) — ลบ vertical outer overflow บน Desktop, ปรับความกว้าง `.chat-rooms-pane` ที่ `768px–960px` ให้เหมาะกับแท็บเล็ต
- **Task 4:** ทำ Single-Pane Mobile Chat (`<= 820px`) + ปุ่ม Back ใน `.chat-peer` และคงสถานะ Scroll / Input เมื่อ Re-render
- **Task 5:** แก้ Composer, ปุ่ม `+` (`.chat-plus`), Quick-Emoji Bar, Emoji Popup Bounds (`320px–480px`) และ Bubble/Media Sizing
- **Checkpoint 2:** ทดสอบ Chat Flow จริงบน Browser (`320px`, `375px`, `768px`, `1280px`) — สลับห้อง, เปิด Popup อีโมจิ, แนบรูป, ส่งข้อความ, เปิด Hamburger Drawer

### Phase 3: แก้ Cascade Conflicts & Responsive หน้าอื่น ๆ (Jobs, Tutors, Schedule, Profile, Login/Register, Modals)
- **Task 6:** แก้ Cascade Conflicts ใน `02` & `03` ที่ทับ Mobile Rules (`pagehead`, `recommendations`, `entry-brand`, `.row`) และปรับ `dialog#dialog` บน `<= 480px`
- **Task 7:** ปรับ Breakpoints ของ Grids, Filters, Heroes, Profile, Timetable (`job-grid`, `income-stats`, `filter-selects`, `tutor-field-row`, `tt2d-tools-grid`, `entry overflow`)
- **Checkpoint 3:** ตรวจสอบหน้า Home, Tutors, Applications, Schedule, Profile, Login/Register บน `320px`, `375px`, `768px`, `1024px`, `1440px`

### Phase 4: Verification & Quality Gates
- **Task 8:** รัน `npm test` (รวม `security-perf.test.js` และ `CONSTRAINTS.md` budgets) + ทดสอบ Live Browser ทุก Viewport ผ่านหลาย Agent (Implementers + Reviewer + Browser Verifier)
