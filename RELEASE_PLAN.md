# Science Vision Academy release plan and verification

This working release is based on the latest uploaded production ZIP.

| Finding | Decision | Acceptance check |
|---|---|---|
| A skipped staging deployment could unblock production. A healthy previous deployment could satisfy checks. | Reject missing settings. Start a digest-pinned Render deployment, verify the returned ID and its resolved digest after it becomes live, and run the staging checks before production approval. Production also requires an explicit promotion request. | Local deployment tests check missing settings, incorrect IDs, failed states, and digest mismatch. Run a staging deployment with the actual Render and GHCR settings. |
| The reception suite was clearing the session while the preceding admin page could still fetch. | Navigate to a public page before clearing the prior session. Keep the console assertion. | Reception passes with the full suite and can be started on its own. |
| The consent modal allowed keyboard focus to leave and the portal lacked a preferences control. | Use a native modal dialog with focus wrapping and restoration. Provide preferences in the dashboard navigation and apply changes across open tabs. | Verify Tab/Shift+Tab, Escape, focus return, portal access, map opt-in and withdrawal, and disabled storage. |
| Digital availability relied on a PDF header. | Use the same parser-backed validation for catalog, checkout, fulfillment, and deployment checks. Require a readable file containing pages. Keep the missing product unavailable. | Reject malformed and truncated files, serve the approved PDF, and test re-downloads and printed pickup separately. |
| A syntactically formatted but impossible exam date could issue a roll number. | Validate dates on the server; use the current scholarship status in public pages and the assistant. | Reject invalid and expired dates, accept real leap-day dates, and close the form when registration is closed or cannot be verified. |
| Privacy, terms, and accessibility wording promised unverified details. | Describe the features and controls supported by the code. Record factual and organizational sign-offs in the academy's verification log. | Review the published wording with the academy. Complete the manual accessibility and policy checks before making a compliance claim. |

## Environment and academy decisions

Replace the example registry coordinates, configure separate staging and production Render services and secrets, and set GitHub production reviewers. Run actual Razorpay test-mode checkout, SMTP, and database plus upload recovery checks in staging. Do not activate live store orders until the approved digital pack and printed stock are ready.

The academy should approve the operator and grievance details, retention and student-data procedures, consumer and refund commitments, and any applicable DPA. Record the accessibility test scope and known limitations after manual assistive-technology testing.

## Historical checks on the earlier release

- Node 22 predeploy passed all 43 tests, including the simulated Render deployment checks, reception, and consent keyboard and portal checks.
- An independent axe WCAG A/AA scan reported zero violations on the eight reviewed public and policy pages. This scan is one part of the accessibility assessment.
- npm reported zero known production dependency vulnerabilities.
- The application preview responded with SQLite connected. The digital bundle stayed unavailable without an approved file.

## Current release candidate

| Area | Delivered in the source | Remaining release decision or evidence |
|---|---|---|
| Staff access | Authenticator enrollment, encrypted keys, recovery codes, expiring sessions, per-device logout, password confirmation for sensitive changes | Provision independent secrets, supervise enrollment, rehearse lost-device recovery and confirm administrator identity checks. |
| Browser and privacy | Private cache controls, browser permission limits, report-only style checks and updated privacy notice | Review inline styles, screen-reader behavior, mobile keyboard flows and final legal wording. |
| Payments | Strict order inputs and a read-only ledger and captured payment comparison | Reconcile actual test-mode exports and webhooks. Approve dispute, refund and settlement procedures. |
| Assistant | Common identifiers kept local, provider output limits and safer error logging | Approve any external provider and check language-specific accuracy. Free-text filtering is incomplete by nature. |
| Recovery | Encrypted database and uploads, integrity checks, restored login invalidation | Schedule independent copies, retain the keys separately, protect product files and measure real restore times. |
| Deployment | Pinned actions, secret scan, dependency checks, inventory artifact, image scan, coverage gates and non-root runtime | Run hosted CI, configure registry, environments and reviewers, then verify staging and rollback. |
| Monitoring | Request IDs and aggregate slow or failed request logs | Connect alert routing and define operational response owners. |

### Local evidence

The Node 22 predeploy suite passed 108 tests, including staff enrollment in Chrome, device sign-out, recovery failures and payment comparisons. The CI floor is 85% for backend lines and functions and 70% for branches. The longer-term targets remain 95%, 95% and 90% respectively. Frontend execution is checked through browser tests. The local Docker build used a warmed npm cache and the lockfile. The network-isolated image smoke check used synthetic production and staging settings. No hosted deployment, live payment, independent penetration test or legal certification is represented by these results.
