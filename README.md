# SURAKSHA v4.0 — Government-Ready Disaster Warning, Family Safety & Volunteer Relay Platform

A clean, multilingual (English, Telugu, Hindi) two-way disaster management web platform built so citizens, village officers, IMD weather teams, District Authorities, and NDRF/SDRF rescue workers can coordinate reliably—including during internet outages and zero-signal conditions.

**GitHub Repository:** `https://github.com/kruthagna-j/suraksha-disaster-management`

---

## Core Capabilities in v4.0

### 1. Everyday, Plain-Language Terminology
All confusing technical and administrative wording is replaced consistently in **English, Telugu, and Hindi** across public screens and officer dashboards (for example: *Add a Family's Details*, *All Registered Families*, *Family Has Confirmed They Are Safe*, *Family Has Requested Emergency Help*, *Families Whose Safety Is Still Unconfirmed*, *Emergency Response Dashboard*, *Warning Review and Approval Process*, *Send an Emergency Message Through a Volunteer*). Internal API routes and database identifiers remain stable.

### 2. Real Indian Administrative Location Hierarchy (Official LGD Data)
Citizens and officers select genuine locations using **searchable, dependent dropdowns**:
1. **State** → 2. **District** → 3. **Mandal** → 4. **Village** → 5. **House Address** (manual entry)

- Source: [Local Government Directory (LGD), Government of India](https://lgdirectory.gov.in/downloadDirectory.do) (exported `2026-05-25`).
- Loaded in `backend/app/data/`: **35** States/UTs, **781** Districts (all **33 Telangana districts**), **7,073** Mandals/Sub-districts, and **11,308** real **Telangana** villages (`state_code = 36`, with official Telugu/local names where provided).
- States outside Telangana honestly show `data_available: false` and instruct users to type their village in the House Address field (more states can be loaded via `backend/scripts/import_lgd_parquet.py`).
- Official LGD numeric codes (`state_code`, `district_code`, `mandal_code`, `village_code`) are stored separately from `house_address`.

### 3. Standards-Based Warning Lifecycle & NDMA SACHET CAP 1.2 XML
- Strict step-by-step lifecycle: **Draft → Senior Officer Review → Approved → Sent Live (`Published`) → All Clear (`Cancelled`)**.
- Draft warnings can be edited before publishing; published warnings can be ended with an **All Clear** notice and reason.
- **Valid OASIS CAP 1.2 XML** export per warning (`GET /api/alerts/{id}/cap.xml`) and live Atom/CAP 1.2 public feed (`GET /api/public/cap.xml`) including `LGD_STATE`, `LGD_DISTRICT`, `LGD_MANDAL`, and `LGD_VILLAGE` geocodes and `msgType=Cancel` on All Clear.

### 4. Department-Based RBAC, Security Hardening & Audit Trail
- Salted `scrypt` password hashing, SHA-256 hashed SQLite session tokens, SQLite **WAL mode**, persistent **rate limiting** (`429`) on login and public submissions, restrictive env-configurable CORS (`ALLOWED_ORIGINS`), and security response headers (`X-Content-Type-Options`, `X-Frame-Options: DENY`, `Referrer-Policy`, `Permissions-Policy`).
- Self-service **Change Password** (invalidates all other active sessions), **Officer Account Management** (create, activate/deactivate), and **Officer Activity Audit Log** (`audit_logs`) recording every sensitive officer action.
- **Strict Role Matrix:**

| Action | District Authority | IMD / Weather | Rescue / NDRF-SDRF |
|---|---|---|---|
| View Dashboard, Map, Reports, Shelters, Warnings | Yes | Yes | Yes |
| Draft Warning & Send Draft → Review | Yes | Yes | No (`403`) |
| Approve, Publish, Cancel Warning / Flag Unconfirmed | Yes | No (`403`) | No (`403`) |
| Add / Edit Family Details & Addresses | Yes | No (`403`) | Yes |
| Delete Family Permanently | Yes | No (`403`) | No (`403`) |
| Assign Rescue Visits & Update Call/Relay Status | Yes | No (`403`) | Yes |
| Add Rescue Workers & Toggle Availability | Yes | No (`403`) | Yes |
| Verify / Un-verify Rescue Workers | Yes | No (`403`) | No (`403`) |
| Add / Update Safe Shelters & Occupancy | Yes | No (`403`) | Yes |
| Delete Safe Shelter Permanently | Yes | No (`403`) | No (`403`) |
| Manage Officer Accounts & View Audit Log | Yes | No (`403`) | No (`403`) |
| Clear All Cases / Load Sample Records | Yes | No (`403`) | No (`403`) |

### 5. Public Citizen Portal (`/`), Offline Volunteer Relay (`/offline-help`) & Accessibility
- **No login required** for citizens: one-tap `112` / `1077` / `108` calling, voice read-aloud & voice typing (EN/TE/HI), interactive 1077 keypad menu, **self-service Family Registration** returning a permanent `HH-xxx` ID, **privacy-safe Reference ID Status Lookup** (`HH-`, `REP-`, `CALL-`, `SRK-` — never exposes phones or addresses), **All Clear** notices, open shelter space counts, and a **printable A4 Village Emergency Poster with QR code** (`window.print()`).
- **Offline-first PWA + Zero-Tower `SRK1|` Relay:** Service Worker caching, `localStorage` + `IndexedDB` queue, automatic sync when online, `sms:` fallback, and zero-dependency ISO/IEC 18004 QR SVG generator.
- **Accessibility & Performance:** Skip-to-content links, `aria-live` toast announcements, high-contrast public emergency banner, mobile-responsive layout, and Vite `manualChunks` code-splitting.
- **Shift-Handover CSV Exports:** UTF-8 CSV exports for `families`, `reports`, `alerts`, `calls`, `relays`, `visits`, `shelters`, and `audit` with spreadsheet formula-injection neutralization.

---

## Routes

| Route | Purpose |
|---|---|
| `/` | Public Family Safety Portal (no login) |
| `/offline-help` | Offline queue, `SRK1|` SMS/QR code generator & volunteer relay |
| `/login` | Government Officer Sign-In |
| `/admin` | Emergency Response Dashboard (auto-refreshes every 15s) |
| `/admin/alerts` | Warnings, Review/Approval, Edit Draft, All-Clear & CAP 1.2 XML |
| `/admin/people` | Priority Families, Public Reports/Calls/Relays & Family Directory |
| `/admin/rescue` | Rescue Team Visits, Add/Verify Rescue Workers & CSV Export |
| `/admin/shelters` | Safe Shelters & Emergency Aid Points CRUD with live free spaces |
| `/admin/map` | Interactive Map (Families, Public Reports, Workers, Shelters, Emergencies) |
| `/admin/settings` | Account & Password, External Gateway Status, CSV Hub, Officers & Audit Log |

### Environment Variables (Production Deployment)
| Variable | Purpose | Default |
|---|---|---|
| `ALLOWED_ORIGINS` | Comma-separated CORS allowlist | Localhost dev ports (`5173`, `4173`) |
| `CAP_SENDER_EMAIL` | `<sender>` field in CAP 1.2 XML | `alerts@suraksha.gov.in` |
| `SMS_GATEWAY_API_KEY` | Enables live NIC / C-DOT bulk SMS gateway status | Unset (test-mode recording) |
| `IVR_WEBHOOK_SECRET` | Secures carrier trunk IVR webhook ingestion | Unset (in-app menu ready) |
| `GEMINI_API_KEY` / `OPENAI_API_KEY` | External AI translation/classification service | Unset (transparent rule engine) |

### Test Officer Accounts (Seeded for Testing)
| Department | Email | Password |
|---|---|---|
| District Authority (Full Access) | `officer@suraksha.gov.in` | `Admin@2026!` |
| IMD / Weather | `imd@suraksha.gov.in` | `Imd@2026!` |
| Rescue / NDRF-SDRF | `rescue@suraksha.gov.in` | `Rescue@2026!` |

*(Change default passwords immediately via **Officers, Audit & Settings → Change Your Password** before any public deployment.)*

---

## Honest Production Readiness Notes (What Still Requires Govt Onboarding / Hardware)
- **Live NIC / C-DOT SMS & Cell Broadcast:** API key hook ready (`SMS_GATEWAY_API_KEY`); currently logs sends in test mode.
- **Carrier Telecom Trunk Routing (112 / 1077 → Dashboard):** Direct phone dialing works natively; automatic server webhook ingestion requires telecom provider onboarding (`IVR_WEBHOOK_SECRET`).
- **Physical LoRaWAN / Satellite Gateways:** `POST /api/offline/relay-sync` accepts checksummed `SRK1|` packets; village solar radio hardware must be procured separately.
- **Neural Cloud LLM Translation:** Uses transparent rule-based triage and curated EN/TE/HI emergency clauses by default.
- **Village-Level LGD Outside Telangana:** All 35 States, 781 Districts, and 7,073 Mandals are loaded; only Telangana (`36`) has all 11,308 villages bundled.
- **Infrastructure:** SQLite WAL mode is included for single-node pilots; nationwide deployment should move to managed PostgreSQL/PostGIS behind HTTPS/TLS, WAF, SSO (NIC Parichay), and automated backups.

---

## Running Locally

### 1. Backend (FastAPI + SQLite WAL)
```powershell
cd backend
$env:PYTHONPATH = "$PWD\.venv\Lib\site-packages"
python -m uvicorn app.main:app --host 127.0.0.1 --port 8000
```

### 2. Frontend (React + TypeScript + Vite)
```powershell
cd frontend
npm.cmd install
npm.cmd run dev
```
Open `http://127.0.0.1:5173`. Production build: `npm.cmd run build` (outputs code-split bundles under `frontend/dist/`).
