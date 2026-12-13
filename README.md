# Science Vision Academy — Full-Stack Web Application

Full-stack coaching platform for **Science Vision Academy (Ambikapur)** built with **Node.js + Express**, **SQLite (`node:sqlite`)**, **JWT HttpOnly cookie authentication**, **Multer v2 verified uploads**, **Razorpay checkout + PDF receipts**, and an integrated **SVA AI Assistant** (`POST /api/public/ai-chat`).

## Project Structure

- `Frontend/` — Public website (`index.html`, `pages/*.html` including `privacy.html` & `terms.html`), Student/Faculty/Admin portals (`pages/dashboard/*.html`, `pages/faculty-dashboard/*.html`, `pages/admin-dashboard/*.html`), local optimized assets (`assets/`), and shared scripts/styles (`js/main.js`, `js/home.js`, `js/portal.js`, `css/style.css`, `css/ai-widget.css`).
- `Backend/` — Express app (`server.js`), fail-fast env validator (`config/env.js`), SQLite schema (`config/db.js`), models (`models/*.js`), controllers & AI RAG/math services (`controllers/*.js`, `services/*.js`), routes (`routes/*.js`), scripts (`seed.js`, `backup-db.js`, `restore-db.js`, `verify-staging.js`), and integration + Chrome E2E tests (`tests/api.test.js`, `tests/browser.e2e.test.js`).
- `.github/workflows/ci.yml` — Automated CI running backend integration tests and headless Chrome E2E tests on every push/PR.
- `.github/workflows/pages.yml` — Publishes a static client preview at `https://neelam1145.github.io/SVA/`; backend-backed forms, accounts, AI, and payments are unavailable in that preview. The full application requires the deployment described in [the runbook](DEPLOYMENT_RUNBOOK.md).
- `DEPLOYMENT_RUNBOOK.md` — Production deployment checklist, persistent volume mounts, HTTPS proxy guidance, monitoring, and rollback procedure.

## Local Development

Use a current Node.js 22 LTS patch and Chrome or Chromium. A clean checkout runs the development sandbox without a .env file. The example environment file contains production settings. For staging or production read [the runbook](DEPLOYMENT_RUNBOOK.md) first. Those environments require a new, persistent MFA_ENCRYPTION_KEY. All accounts must sign in again on upgrade.

```bash
cd Backend
npm ci
npm run predeploy      # runs backend API tests + Chrome E2E & accessibility tests
npm start              # starts server at http://localhost:4500
```

### Seeded Local Accounts (Development Only)
In development and test environments, `scripts/seed.js` creates sample accounts (`SVA2026001` / `sva@2026`, `FAC001` / `faculty@2026`, `ADM001` / `admin@2026`) for local testing.

In **`NODE_ENV=production`**, `server.js` and `seed.js` **fail fast** on missing/placeholder secrets, `COOKIE_SECURE !== 'true'`, or any Razorpay `rzp_test_*` key, and **never** seed demo accounts with fallback passwords. Bootstrap your initial production admin once via:

```bash
cd Backend
BOOTSTRAP_ADMIN_PASS="<strong-unique-16-char-password>" npm run seed
```

## Testing & Staging Checks

- `npm test` — Runs the API, security, operations, deployment and AI tests (auth, RBAC, uploads, Razorpay signatures/webhooks, AI PII isolation, BM25/PDF retrieval, Hinglish queries, timeout fallback, fail-fast production config, backup/restore).
- `npm run test:e2e` — Runs `tests/browser.e2e.test.js` in headless Chrome (accessibility labels/buttons/keyboard nav, enquiry persistence, sandbox Razorpay checkout, mobile drawer, 320px/360px overflow across all public pages, Student/Faculty/Admin login/logout).
- `npm run predeploy` — Runs all test files with Node coverage thresholds of 85% for lines and functions and 70% for branches.
- `RAZORPAY_WEBHOOK_SECRET="<staging-secret>" STAGING_URL="https://staging.example.com" npm run verify:staging` — Verifies health, compliance pages, auth redirects, and Razorpay captured/failed webhook HMAC validation (`RAZORPAY_WEBHOOK_SECRET` is required explicitly; no fallback).

### Optional Generative AI Configuration (`GEMINI_API_KEY` / `OPENAI_API_KEY`)
Without API keys configured, `POST /api/public/ai-chat` runs the built-in local **SVA Assistant** (live SQLite lookup, cached BM25 + trigram RAG over website pages and downloadable study PDFs, and deterministic math/calculus solver). To enable Gemini or OpenAI for general study doubts, set `GEMINI_API_KEY` (or `OPENAI_API_KEY`) and optional `AI_TIMEOUT_MS` (default `12000` ms) in server `.env`. Authenticated student/faculty/admin records are always answered strictly server-local and are **never** sent to external LLM providers.

## Database Backups & Persistence

- **Persistent Volumes Required:** Mount persistent storage for `Backend/data/` (SQLite WAL files) and `Backend/uploads/` (PDF receipts, uploaded study materials, avatars) so container restarts do not lose data.
- For encrypted database and upload backups, recovery drills and offline payment review, follow [the runbook](DEPLOYMENT_RUNBOOK.md). Keep exports outside this repository.
- **Create Backup:** `npm run backup:db` creates an atomic `VACUUM INTO` snapshot in `Backend/backups/` and verifies `PRAGMA integrity_check` (retaining the latest 14 snapshots).
- **Restore Backup:** `npm run restore:db -- backups/sva-backup-<timestamp>.sqlite` validates backup integrity, saves a `.pre-restore-*.bak` copy of the current DB, and restores cleanly.
