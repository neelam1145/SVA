# Science Vision Academy — Deployment & Operations Runbook

## 1. Pre-Deploy Gate (Required)
Run both API and real Chrome E2E regression suites before building or deploying:

```bash
cd Backend
npm ci
npm run predeploy
```

Use a current Node 22 LTS patch. Block deployment on failed tests, missed coverage thresholds or an unresolved release check. The checks cover the loaded backend modules. The browser suite exercises the frontend separately.

---

## 2. Production Environment Configuration (`Backend/.env`)
`server.js` calls `validateProductionConfig()` (`config/env.js`) and **fails fast on startup** when `NODE_ENV=production` if unsafe values are detected:

- `NODE_ENV=production`
- `PORT=5000` (behind HTTPS Nginx/Caddy reverse proxy)
- `APP_BASE_URL=https://sciencevisionacademy.com`
- `CORS_ORIGIN=https://sciencevisionacademy.com,https://www.sciencevisionacademy.com`
- `COOKIE_SECURE=true` (enforced in `middleware/auth.js`)
- `JWT_SECRET=<random 64-char hex string>` (`openssl rand -hex 32`)
- `MFA_ENCRYPTION_KEY` is mandatory on staging and production. Generate an independent secret once per environment with `openssl rand -hex 32`. Keep a protected recovery copy separately from the database. Never reuse the JWT secret.
- `RAZORPAY_KEY_ID=rzp_live_...`
- `RAZORPAY_KEY_SECRET=...`
- `RAZORPAY_WEBHOOK_SECRET=...` (configured in Razorpay Dashboard pointing to `/api/payments/webhook`)
- `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASS`, `SMTP_FROM`
- `DB_PATH` (default `./data/sva.sqlite`), `BACKUP_DIR` (defaults to `<dirname(DB_PATH)>/backups` in production), `OFFSITE_BACKUP_DIR` (optional secondary mount), `BACKUP_SYNC_TOKEN` (32+ char token for off-site snapshot downloads), and `UPLOADS_DIR` (default `./uploads`, e.g., `/var/data/uploads` on single-disk PaaS mounts)
- `AUTO_BACKUP_INTERVAL_HOURS=24` (automatic verified SQLite snapshots in production; set `0` if using external cron)
- `LOGIN_AUDIT_RETENTION_DAYS=90` and `CAMPUS_ENTRY_RETENTION_DAYS=180` (automatic daily PII log retention pruning; manual CLI via `npm run prune:logs`)
- Optional strict launch gates: `REQUIRE_OFFSITE_BACKUP=true` and `REQUIRE_PRODUCT_PDFS=true` (enforced by `npm run check:deployment`)
- Store approved files in `PRODUCTS_DIR` or `Backend/assets/products/`. The digital bundle is unavailable until `soft-copy-bundle.pdf` parses and contains at least one page. Stage and verify the new file before replacing it atomically. Keep the purchased material available while orders are pending and for later downloads. Printed pickup only needs a final file if the product includes a download. Confirm physical stock and use `UNAVAILABLE_PRODUCT_SLUGS` to disable out-of-stock items.
- Optional AI LLM keys: `GEMINI_API_KEY`, `GEMINI_MODEL`, `GEMINI_FALLBACK_MODELS`, or `OPENAI_API_KEY`

### Staff sign-in upgrade

1. Back up the database and upload volume before migration. Confirm staff have secure passwords and access to an authenticator. Provision the key before startup. Each environment needs its own key and staff enrollment. Keep server clocks synchronized.
2. Startup creates the new tables and checks existing enrollments against the key. All previous sign-ins expire on upgrade. Block traffic if the key check fails, then retrieve the original secret. Changing it needs a planned re-encryption migration.
3. Supervise the first sign-in for every administrator and receptionist. The first correct password allows initial pairing. Enter the setup key in a time-based authenticator, verify the six-digit code, then store the eight single-use recovery codes in a private vault. Never send keys or codes to support. A challenge lasts five minutes with five attempts.
4. For a replacement device use the password and a recovery code. Pair again and save the new codes. Previous sessions are revoked. If all factors are lost, escalate for identity verification. There is no self-service bypass. In development set a persistent key to enable the same flow.
5. Check Signed-in devices in each dashboard. Staff defaults are 30 minutes of inactivity and eight hours absolute. Student and faculty defaults are 24 hours of inactivity with a seven-day or remembered 30-day maximum. Sensitive staff changes may ask for a password after ten minutes. Signing out everywhere revokes all sessions.

### First-Time Database Bootstrap & Preflight Check
In production, `scripts/seed.js` loads `Backend/.env`, **refuses predictable demo passwords** (`sva@2026`, `faculty@2026`, `admin@2026`), and will not auto-create demo students. On a fresh production host, run preflight + bootstrap once before opening traffic:

```bash
cd Backend
BOOTSTRAP_ADMIN_PASS="<strong-unique-16-char-password>" NODE_ENV=production npm run check:deployment
BOOTSTRAP_ADMIN_PASS="<strong-unique-16-char-password>" npm run seed
```

---

## 3. Persistent Storage, Containers & HTTPS
- Requires **Node.js >= 22.5.0** (`node:sqlite` built-in module).
- Ready-to-deploy templates included at repo root:
  - `Dockerfile` + `.dockerignore` (Node 22 slim, non-root user, `/api/health` Docker `HEALTHCHECK`)
  - `render.yaml` (Render Blueprint mounting `/var/data` for `DB_PATH=/var/data/sva.sqlite` and `UPLOADS_DIR=/var/data/uploads`)
- Mount persistent volumes for:
  - `DB_PATH` directory (SQLite database & WAL files, default `Backend/data/`)
  - `UPLOADS_DIR` directory (receipts, study materials, profile avatars, default `Backend/uploads/`)
- Serve TLS/HTTPS via Nginx/Caddy/Cloudflare forwarding `X-Forwarded-Proto` (`app.set('trust proxy', 1)` is enabled in `server.js`).

---

## 4. Database Backups, Off-Site Replication & Verified Restore
In production, the server schedules automatic verified `VACUUM INTO` snapshots every **24 hours** (`AUTO_BACKUP_INTERVAL_HOURS=24`) into `BACKUP_DIR` (which defaults to your persistent `DB_PATH` directory when mounted at `/var/data`). You can also trigger backups manually or via host cron (`0 2 * * * cd /app/Backend && npm run backup:db`):

```bash
cd Backend
npm run backup:db
```

### Encrypted database and upload recovery

The existing scheduler, database snapshot and backup download are database-only and unencrypted at the application layer. Use encrypted storage for them. For full recovery, schedule the separate commands below outside the web process, with restricted storage outside the project. Generate a separate 32-byte hex BACKUP_ENCRYPTION_KEY and supply it from a secret manager only to those jobs. Protect the temporary disk used for the SQLite snapshot.

Pause writes during capture so that the database and files represent the same point in time. Ensure DB_PATH and UPLOADS_DIR point at the correct volumes. Both destination parents must exist and each final directory must be new. Use unique names for every run.

```bash
npm run backup:full -- /mnt/offsite/sva-recovery-001
npm run restore:full -- /mnt/offsite/sva-recovery-001 /mnt/drills/sva-recovery-001
```

Copy the entire encrypted directory. Each file and the manifest use authenticated AES-256-GCM encryption. Restore verifies the manifest, SHA-256 checksums and SQLite integrity before publishing the restored directory. It removes portal sessions, pending challenges and reset tokens. The source stays untouched. Keep PRODUCTS_DIR, deployment secrets and any external content backed up separately.

Test restore with isolated storage and network access disabled for email and payments. Set DB_PATH to the recovered sva.sqlite and UPLOADS_DIR to the recovered uploads directory. Supply the matching MFA key. Review account, password and authenticator changes since the snapshot before restoring traffic, as older records may be present. Verify fresh staff sign-in, download a sample resource and regenerate a receipt. Review payments since capture, document the recovery time, and retain the old volume for rollback. Restrict or dispose of the decrypted drill copy after verification.

### Off-Site Backup Options (Required for Disk Failure Protection)
Because `BACKUP_DIR` shares `/var/data` with the live database on single-disk PaaS mounts, configure at least one off-site copy:
1. **Pull via HTTPS cron / GitHub Action** using `BACKUP_SYNC_TOKEN`:
   ```bash
   curl -fsSL -H "X-Backup-Token: $BACKUP_SYNC_TOKEN" \
     "https://<your-domain>/api/admin/backup/download" \
     -o "sva-offsite-$(date +%F).sqlite"
   ```
2. **Secondary disk/object mount**: Set `OFFSITE_BACKUP_DIR=/mnt/offsite-backups` so `backupDatabase()` automatically copies and verifies every snapshot off-disk.

### Data Retention Pruning
The server automatically prunes `login_audit` rows older than `LOGIN_AUDIT_RETENTION_DAYS` (90 days) and closed `campus_entry_logs` rows older than `CAMPUS_ENTRY_RETENTION_DAYS` (180 days) every 24 hours. Run manually anytime:

```bash
cd Backend
npm run prune:logs
```

To restore from a verified backup snapshot (preserves a `.pre-restore-*.bak` safety copy automatically):

```bash
cd Backend
npm run restore:db -- /var/data/backups/sva-backup-<timestamp>.sqlite
```

---

## 5. Staging Mode, Razorpay Live Webhook & Verification
- **Staging configuration (`APP_ENV=staging`):** Set `NODE_ENV=production` and `APP_ENV=staging` (or `NODE_ENV=staging`). All production security rules (HTTPS `APP_BASE_URL`, `COOKIE_SECURE=true`, strong `JWT_SECRET`, no demo seeding, `test-complete` disabled, no reset tokens in API responses) remain enforced, while `RAZORPAY_KEY_ID` requires a non-placeholder **`rzp_test_*`** key and rejects `rzp_live_*` keys to prevent accidental live charges.
1. In **Razorpay Dashboard → Developers → Webhooks → Add New Webhook**:
   - **Webhook URL:** `https://<your-domain>/api/payments/webhook`
   - **Secret:** Match your host `RAZORPAY_WEBHOOK_SECRET` environment variable.
   - **Active Events:** Select **`payment.captured`** and **`payment.failed`**.
2. After deploying, run the operational verification suite against your live or staging URL:

```bash
cd Backend
RAZORPAY_WEBHOOK_SECRET="<live-or-staging-webhook-secret>" \
STAGING_URL=https://<your-domain> \
npm run verify:staging
```

Configure external uptime alerting against `GET /api/health` (`200 OK` → `{ "status": "ok", "db": "connected" }`).

---

### Read-only ledger review

Run `npm run reconcile` from Backend on the intended database. It flags stale created orders, duplicate paid fees, payment identifiers, missing fields and fee inconsistencies. To compare a selected provider export, run `npm run reconcile -- /secure/captured.json`. Use a JSON array of captured payments with order_id, id, amount in paise, currency INR, status captured and optional amount_refunded in paise. Exclude buyer details and store files outside the checkout. The comparison checks only the supplied captures against local orders. It cannot establish completeness of settlement, find absent export rows or process refunds. Exit 2 requires review, 1 indicates an invalid input or execution error. The report contains aggregate counts. Review exceptions against the original provider records with the finance lead.

### Monitoring and privacy

Correlate slow requests over two seconds and server errors with X-Request-ID and the request_summary event. Route alerts to the designated operator and review retention. Never add request bodies, payment links or authentication secrets to logs. Use REPORT_INLINE_STYLES=true on staging during CSS migration. Reports indicate violations without logging page contents. Strict style enforcement is still pending. The AI assistant keeps common identifier patterns local and caps individual provider responses at 256 KiB. Free text can still contain personal data. Leave cloud AI keys unset until the academy approves provider use.

## 6. Deployment Rollback Path
1. Stop current Node process (`pm2 stop sva` / systemd stop) or redeploy the previous known-good GHCR image digest (`ghcr.io/<owner>/<repo>@sha256:...`).
2. If running from Node source, restore previous Git tag and run `npm ci --omit=dev`.
3. If schema/data changed during the failed release, restore the pre-deploy snapshot via `npm run restore:db -- backups/sva-backup-<pre-release>.sqlite`.
4. Start the service, check its deployed digest and health, and run the staging verification suite against staging. Verify the restored database and uploads together before exposing restored production data.

---

## 7. CI/CD image promotion

- **Repository setup.** Replace the example GHCR owner and repository in `render.yaml`. Create separate image-backed staging and production services, with separate persistent disks and credentials. Give Render pull access to the package if it is private. Disable Render auto-deploys and configure the GitHub environments before merging to a release branch.
- **Tests and images.** CI runs `npm audit --omit=dev`, `npm run build`, and `npm run predeploy` on pushes and pull requests. PRs also validate the Docker build. Trusted branch and version-tag builds publish to GHCR, with the image pinned downstream by digest.
- **Staging settings.** Set the `STAGING_URL` and `RENDER_SERVICE_ID` environment variables and the `STAGING_DEPLOY_HOOK`, `RENDER_API_KEY`, and test `RAZORPAY_WEBHOOK_SECRET` secrets. Set the Render service to staging mode and use Razorpay test credentials and a staging mailbox.
- **Staging verification.** The deployment script validates the configured service before using its hook. It sets Render's `imgURL` query parameter, polls the new deployment ID until live, compares the resolved image digest, and checks application health. The workflow then runs `npm run verify:staging`. Missing settings, a failed deploy, or a digest mismatch fail the job and block promotion.
- **Production approval.** Add required reviewers and restrict deployable branches or tags in the GitHub `production` environment. Set the `PRODUCTION_URL` and `RENDER_SERVICE_ID` variables and `PRODUCTION_DEPLOY_HOOK` and `RENDER_API_KEY` secrets. From a trusted branch/tag, run the workflow with `promote_production` selected. When staging checks and reviewer approval succeed, production receives the digest verified in that run. Review the available protection rules in your GitHub plan before supplying production credentials.
- **Staging acceptance before first live release.** Confirm real test-mode Razorpay payments, checkout cancellation, webhook retry, correct receipts and fulfillment, enquiry and reset email delivery, and recovery of both the SQLite snapshot and uploaded files. The automated smoke test checks signed sample webhooks, so use actual gateway test orders as well.
- **Restore drill.** Take a matching database snapshot and upload backup. Restore them into a separate staging environment, verify enrollment and payment records and sample uploaded files, and document who approved the restore and the time it took.

### Pipeline configuration

The workflow scans checked-out files with checksum-verified Gitleaks, runs npm audit, uploads a production CycloneDX inventory and runs the test and coverage gate. Dependabot checks actions, npm and Docker weekly. Private repositories with dependency review available can set DEPENDENCY_REVIEW_ENABLED=true. Trivy blocks promotion for fixable high or critical image findings. A registry push is not a release approval. Protect the production environment with required reviewers in GitHub. Verify the scan jobs on GitHub before promotion and perform a real rollback rehearsal.
