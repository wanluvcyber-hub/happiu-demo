# Task Checklist: Responsive Layout & Mobile Chat Fixes

> Target plan: [tasks/plan.md](./plan.md)
> Rule: ห้ามแก้สีระบบ/Theme Palette — ปรับเฉพาะ Layout, Display, Spacing และ Responsive Behavior เท่านั้น

## Phase 1: App Shell, Header & Mobile Nav Drawer
- [x] **Task 1: Fix Masthead Overflow & `#nav-toggle` Visibility on Mobile/Tablet**
- [x] **Task 2: Fix Mobile `#nav` Chat Drawer Geometry & Bottom Nav `z-index`**

### Checkpoint 1: App Shell
- [x] Zero horizontal overflow on all routes at `320px` and `375px`
- [x] Header items cleanly spaced without overlap; chat nav drawer opens full list

## Phase 2: Chat View Multi-Screen & Mobile Experience
- [x] **Task 3: Fix Desktop & Tablet `.chat-shell` Sizing and Column Proportions**
- [x] **Task 4: Implement Single-Pane Mobile Chat (`<= 820px`) & Back Navigation**
- [x] **Task 5: Fix Chat Composer, `.chat-plus`, Emoji Popup Bounds & Message Media**

### Checkpoint 2: Chat View
- [x] Chat usable end-to-end on `320px`, `375px`, `768px`, `1280px`
- [x] No crushed columns, no clipped emoji popup, no unstyled `+` button

## Phase 3: Cross-Viewport Responsive Fixes (Non-Chat Views)
- [x] **Task 6: Resolve CSS Cascade Overrides & Modal Mobile Sizing**
- [x] **Task 7: Fix Responsive Grids, Stats, Heroes, Profile & Timetable Breakpoints**

### Checkpoint 3: All Views
- [x] All main views (Home, Tutors, Applications, Schedule, Profile, Login/Register) pass layout check across breakpoints

## Phase 4: Verification & Quality Gates
- [x] **Task 8: Multi-Agent Code Review, Browser Verification & Automated Tests**
  - `node --check js/app.js` passed
  - `npm test` passed 12/12 (including `security-perf.test.js` budgets & `CONSTRAINTS.md`)
  - Live Browser Inspector verified `320x568`, `375x812`, `768x1024`, `1280x800`
