# SURAKSHA v5.0 — Disaster Warning, Family Safety & Local Volunteer Platform

A clean, UX4G-inspired, multilingual (**English, Telugu, Hindi**) two-way disaster management platform connecting **three clear user groups** without confusion:

1. **Local Citizens & Families (`/`, `/offline-help`)** — *No login required*
2. **Local Volunteers (`/volunteer`)** — *Simple Volunteer ID / Phone + PIN login*
3. **Government Officers & Admins (`/login` → `/admin`)** — *Department RBAC login (District Authority, IMD / Weather, Rescue NDRF/SDRF)*

**GitHub Repository:** `https://github.com/kruthagna-j/suraksha-disaster-management`

---

## What's New in v5.0

- **UX4G-Inspired Clean Officer Sidebar:** Removed `Open Family Home Screen`, `Clear All Cases`, and `Load Sample Records` from the sidebar. Primary navigation now shows only 7 concise items (`Dashboard`, `Warnings & Alerts`, `People & Reports`, `Volunteers & Tasks`, `Safe Shelters`, `Safety Map`, `Settings & Data`). `Public Site` sits cleanly in the top header; `Load Sample Records` and `Clear All Cases` sit separately inside **Settings & Data → Demo & Testing Data Tools** (District Authority only).
- **Dedicated Local Volunteer Portal (`/volunteer`):** Completely isolated volunteer session auth (`volunteer_sessions` — zero access to officer endpoints). Volunteers can:
  - Sign in with Volunteer ID (e.g., `VOL-01`) or Phone + PIN
  - Toggle duty status (`Ready for Duty` / `Off Duty`)
  - View assigned tasks with full address & click-to-call family phone
  - Update live reaching & issue progress in one tap: **`Accept Task` → `I Am On the Way` → `I Have Reached` → `Mark Issue Resolved` / `Escalate`** (with exact arrival timestamps & audit timeline)
  - Submit verified **Field Reports** with real LGD location & see officer feedback notes
  - Browse open shelters & open the offline QR/`SRK1|` relay helper
- **Full Admin Volunteer Management & Report Analysis (`/admin/rescue`, `/admin/people`):**
  - **Add Local Volunteer** with real LGD location + custom login PIN (shows shareable Volunteer ID & PIN banner)
  - **Verify / Unverify**, **Reset PIN**, **Set Off Duty / Ready**, and **Remove Volunteer** (safely returns unfinished tasks to `Pending` so no family is orphaned)
  - **Analyze Volunteer Reports & Performance** modal (Tasks Resolved, Reports Submitted, Confirmed True, Report Accuracy %, officer analysis feedback)
  - **One-Click Assign Volunteer** directly on **Public & Volunteer Reports** inside `People & Reports`, plus `From Volunteers` / `From Citizens` filter and **Officer Analysis Note** on confirmation/dismissal
- **Permanent Bug Fixes:**
  - Collision-proof sequential ID generation (`_next_code`) safe after deleting records
  - Phone-number match verification (`403`) on `PUT /api/public/family/address` (prevents hijacking another family's rescue address)
  - Unique village-name LGD auto-resolution on compact `SRK1|` offline relays
  - `district_code` filtering on `/api/offline/packets` and `/api/helpline/calls`
  - Accurate duplicate detection (no longer merges unrelated villages sharing a district centroid)
  - Priority scoring matches LGD codes first; fixed dead v1 insight routes
  - Fixed map zoom resetting when toggling layers or auto-refreshing
  - Eliminated hardcoded default volunteer ID `1` and silent address-update error swallowing
  - Explicit warning when a submitted Family ID does not match an existing record
  - Updated Service Worker (`suraksha-offline-v4`) to cache `/volunteer`

---

## Routes & Roles

| Role | Route | Sign-In |
|---|---|---|
| Citizens / Families | `/` and `/offline-help` | No login required |
| Local Volunteers | `/volunteer` | Volunteer ID (e.g., `VOL-01`) or Phone + PIN (demo PIN: `1234`) |
| Government Officers | `/login` → `/admin/*` | Email + Password (`officer@`, `imd@`, `rescue@suraksha.gov.in`) |

### Demo Accounts (Testing & Video Recording Only)
- **District Authority (Full Access):** `officer@suraksha.gov.in` / `Admin@2026!`
- **IMD / Weather:** `imd@suraksha.gov.in` / `Imd@2026!`
- **Rescue / NDRF-SDRF:** `rescue@suraksha.gov.in` / `Rescue@2026!`
- **Local Volunteers:** `VOL-01` (Arun Kumar), `VOL-02` (Priya Nair), `VOL-03` (Ravi Teja), `VOL-04` (Meena Kumari) — Demo PIN: `1234`

*(Change default passwords and volunteer PINs before any public deployment.)*

---

## Official LGD Location Data
- Source: [Local Government Directory (LGD), Government of India](https://lgdirectory.gov.in/downloadDirectory.do) (exported `2026-05-25`).
- Bundled: **35** States/UTs, **781** Districts, **7,073** Mandals/Sub-districts, and **11,308** real **Telangana** villages (`state_code = 36`).

## Honest External Gateway Status
CAP 1.2 XML (`GET /api/public/cap.xml`), LGD location data, RBAC, audit logging, CSV exports (formula-injection protected), offline `SRK1|` QR/SMS codes, and the Volunteer Portal are **fully live**. Bulk NIC/C-DOT SMS (`SMS_GATEWAY_API_KEY`), live telecom IVR trunk webhook ingestion (`IVR_WEBHOOK_SECRET`), solar LoRa/satellite field hardware, external LLM translation (`GEMINI_API_KEY`), and village-level LGD datasets for states outside Telangana are **onboarding/hardware-dependent** and reported honestly under `/admin/settings → External Gateways & CSV Exports`.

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
Open `http://127.0.0.1:5173`. Production build: `npm.cmd run build`.
