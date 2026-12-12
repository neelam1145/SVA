# Data Processing Addendum (DPA) & GDPR/DPDPA Compliance Record — Science Vision Academy

> **Status:** Draft Template Prepared for Legal / Owner Review (`Dec 2026`). Do not treat as executed legal advice until reviewed and signed by Science Vision Academy's authorized representative and applicable counterparties.

---

## 1. Jurisdictional Applicability Assessment (GDPR Art. 3, 28, 44 & Indian DPDPA)
| Regulation / Criterion | Assessment for Science Vision Academy | Action Required |
|---|---|---|
| **India DPDPA Framework** | Applies to digital personal data collected in India (Ambikapur coaching admissions, scholarships, online fee orders, student/faculty portals, reception gate logs, under-18 student data). | Confirm Grievance Officer identity & verifiable parent/guardian consent flow at offline enrollment (`privacy.html`). |
| **GDPR Art. 3(1) Establishment** | Academy operates solely in Ambikapur, Chhattisgarh, India (no EU/UK establishment). | Generally not applicable unless opening an EU/UK branch. |
| **GDPR Art. 3(2) Targeting / Monitoring** | Website markets offline classroom coaching strictly in Ambikapur/Surguja and accepts INR payments. Does not intentionally target or monitor EEA/UK residents. | Confirm whether any overseas NRIs / EEA/UK institutions will access portals or partner schools. |
| **GDPR Art. 28 Processor Role (School Partnerships)** | If an external school or institution subject to GDPR engages Science Vision Academy to operate portal/exam tools on the school's behalf, Art. 28 controller-to-processor terms apply. | Execute bilateral DPA (Section 4 below) with partner institutions before onboarding institutional data. |

---

## 2. Controller vs. Processor Role Mapping
| Workflow | Data Controller | Processor / Subprocessor |
|---|---|---|
| **Admissions Enquiries, Scholarship, Portal Attendance/Marks/Fees, Gate Check-In** | **Science Vision Academy** | Cloud host / container runtime, SMTP mail relay |
| **Online Fee & Store Checkout** | **Science Vision Academy** (for order/receipt records); Razorpay acts as regulated payment intermediary/processor per merchant terms | Razorpay Software Pvt. Ltd. |
| **School-Sponsored Batch / Portal Arrangement** *(if applicable)* | **Client School / Institution** | **Science Vision Academy** (Processor under signed DPA) |

---

## 3. Authorized Subprocessor Register & Transfer Review (Art. 28 / Art. 44)
| Subprocessor | Purpose | Personal Data Touched | Location / Transfer Mechanism | Vendor DPA Status |
|---|---|---|---|---|
| **Render / Cloud Container Host** | Web hosting, persistent disk (`/var/data`), automated SQLite backups | Portal accounts, attendance, marks, fees, uploads, gate logs | Check active Render region (prefer closest compliant region; Standard Contractual Clauses / Vendor DPA) | `[ ] Download & Countersign Vendor DPA` |
| **Razorpay Software Pvt. Ltd.** | INR fee & store checkout, signed webhook events | Name, email, phone, payment/order metadata | India (primary settlement) | `[ ] Retain Razorpay Merchant Agreement & Privacy Addendum` |
| **SMTP Transactional Mail Provider** | Password resets, payment confirmations, enquiry staff alerts | Recipient email, reset URL, payment status / enquiry details | Verify provider region & TLS | `[ ] Verify Business Mail / Workspace DPA` |
| **Google AI (Gemini) / OpenAI *(Optional)*** | Optional public AI academic doubt fallback (`GEMINI_API_KEY`) | Current prompt and public context if enabled. Portal records are handled locally. A visitor may type personal information into the prompt, so verify handling and provider terms before enabling. | US / Global API | `[ ] Confirm actual API retention, contract terms, and transfer safeguards if enabled` |
| **Google Maps *(Opt-In Only)*** | Interactive campus map on Contact page | Visitor IP & browser headers **only after explicit opt-in consent** | Global Google infrastructure | Opt-in consent gate active (`sva_consent_v1`) |

---

## 4. Standard Processor Commitments (When Art. 28 Applies)
When Science Vision Academy acts as a Data Processor on behalf of a Controller institution, or engages subprocessors handling personal data:
1. **Documented Instructions:** Process personal data solely per the Controller's written instructions and academic delivery scope.
2. **Confidentiality:** Authorized staff (admin, faculty, reception) sign confidentiality obligations and use role-scoped portal accounts (`bcrypt` passwords, token revocation, 90-day login audit logs).
3. **Security Measures (Technical & Organizational):** HTTPS TLS, signed `HttpOnly` cookies, Helmet CSP headers, fail-fast production secret validation, SQLite backup automation with off-disk replication and encryption to be verified on the deployment, file-upload magic-byte verification, and automatic PII pruning (90d audit / 180d entry logs).
4. **Subprocessor Notice & Flow-Down:** Maintain the register above with equivalent contractual safeguards before adding subprocessors.
5. **Data Subject Rights & Breach Notification:** Assist Controllers with correction/erasure requests and notify affected Controllers without undue delay upon discovering a personal data breach.
6. **Deletion / Return:** Upon contract end, export SQLite/CSV records to the Controller and purge active copies per statutory retention rules.

---

## 5. Academy Execution & Recordkeeping Sign-Off
- **Authorized Signatory Name & Title:** `_______________________________________`
- **Legal Business Entity / Registration:** `_______________________________________`
- **Date Executed:** `__________________`
- **Storage Location:** Keep executed copies alongside Render, Razorpay, and SMTP vendor agreements in Academy governance records.
