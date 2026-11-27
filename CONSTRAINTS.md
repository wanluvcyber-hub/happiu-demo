# HappiU Quality & Engineering Constraints (`CONSTRAINTS.md`)

This contract defines the non-negotiable quality bar for `/home/keng/Desktop/past-time` (HappiU). Changes that weaken or violate these constraints must not be merged without explicit approval.

## 1. Performance & Smoothness Budgets
- **No GPU Compositor Thrashing:** Zero `backdrop-filter` / `-webkit-backdrop-filter` rules on repeating cards, panels, or scroll containers.
- **No Infinite Heavy Paint Animations:** No infinite CSS animations paired with `filter: drop-shadow(...)`.
- **No Inline Base64 Asset Bloat:** Zero `data:image/` or `data:font/` URIs larger than **4 KB** inside `css/`, `js/`, or `index.html`. Store images in `img/` and fonts in `fonts/`.
- **Transfer Budgets:**
  - Total CSS (gzip): **≤ 150 KB**
  - Total JS (gzip): **≤ 150 KB**
  - HTTP Compression (`compression` gzip) MUST remain enabled on Express.
  - Static `/css`, `/js`, `/img`, `/fonts` MUST NOT use `Cache-Control: no-store`. HTML uses `Cache-Control: no-cache` to preserve bfcache.
- **Main-Thread Hygiene:** Never serialize the full database state to `localStorage` on every API mutation.

## 2. Security & Privacy Invariants
- **Tenant Scoping:** Every route returning state MUST use `getScopedState(db, req.user)` — never `getFullState(db)` for guests, students, or employers.
- **Auth & Sessions:**
  - `JWT_SECRET` must fail closed in `NODE_ENV=production` (`>= 32` chars) and pin `HS256`.
  - Session tokens are issued as `httpOnly; SameSite=Lax` cookies (and `Secure` in production); never persist JWTs in `localStorage`.
  - Passwords hashed with async `bcryptjs` (cost 12 outside `NODE_ENV=test`).
- **Destructive Endpoints:** `POST /api/demo/reset` is blocked in production unless `ENABLE_DEMO_RESET=true` AND caller is `admin`.
- **Upload Safety:** Validate magic bytes (JPEG/PNG/WebP) on all image uploads; protect `/uploads/slips`, `/uploads/checkins`, and `/uploads/chat` with `requireAuth`; clean up uploaded files on every error return.
- **Security Headers & Rate Limits:** Keep `helmet` (CSP, `nosniff`, `frame-ancestors 'none'`), `app.disable("x-powered-by")`, and `express-rate-limit` on auth & AI routes.
- **AI / LLM Safety:** Pass `GEMINI_API_KEY` via `x-goog-api-key` header (never query string), separate `system_instruction`, enforce `AbortSignal.timeout`, and cap `maxOutputTokens`.
- **Dependencies:** `npm audit --omit=dev --audit-level=high` must report **0 vulnerabilities**.

## 3. Accessibility (WCAG 2.2 AA)
- `<meta name="viewport">` must NEVER disable zoom (`no user-scalable=no`, `no maximum-scale=1`).
- Every drag-and-drop workflow (e.g., 2D timetable) must provide a keyboard & single-pointer alternative (SC 2.1.1, 2.5.7).
- Interactive targets must be **≥ 24×24 CSS px** (SC 2.5.8).
- Text contrast **≥ 4.5:1** (normal text) and **≥ 3:1** (large text / UI components) (SC 1.4.3).
- Respect `@media (prefers-reduced-motion: reduce)` and `@media (forced-colors: active)`.

## 4. Testing & Verification
- `npm test` must pass 100% (including both functional API tests and `security-perf.test.js` regression guards).
- No `.skip` or deleted assertions to get to green.
