# SURAKSHA — Emergency Warnings, Family Safety & Volunteer Message Relay

A simple, clear, multilingual two-way disaster management platform designed so ordinary citizens, village officers, and rescue workers can use it independently—without technical jargon.

**GitHub Repository:** `https://github.com/kruthagna-j/suraksha-disaster-management`

---

## What Changed in This Version

### 1. Everyday, Plain-Language Terminology
All confusing administrative and technical wording was replaced across both the public portal and the officer dashboard (in **English, Telugu, and Hindi**):

| Old wording | Clear everyday wording |
|---|---|
| Register Household | Add a Family's Details |
| Household Directory | All Registered Families |
| Not Yet Contacted | Waiting for the Family to Confirm Their Safety |
| Confirmed Safe | Family Has Confirmed They Are Safe |
| Assistance Required | Family Has Requested Emergency Help |
| No Response | Family Has Not Responded to the Safety Check |
| Non-Responsive Households | Families Whose Safety Is Still Unconfirmed |
| Priority Queue | Families That Need Immediate Attention |
| Vulnerability Flags | People Who May Need Extra Help |
| Citizen Reports | Emergency Reports Received from the Public |
| Hazard Reports | Report a Dangerous Situation |
| Offline SOS Relay | Send an Emergency Message Through a Volunteer |
| Responder | Assigned Rescue Worker |
| Dispatch Rescue | Assign a Rescue Team to This Family |
| Field Visit | Rescue Team's Visit to the Family |
| Command Overview | Emergency Response Dashboard |
| Live Map | Map Showing Family Safety and Rescue Locations |
| Incident | Reported Emergency Location |
| Broadcast Log | History of Warnings and Messages Sent |
| Check-in History | History of Family Safety Updates |
| Alert Approval Lifecycle | Warning Review and Approval Process |

*(Internal database column names, API routes, and enum keys remain unchanged internally so existing workflows stay reliable.)*

### 2. Real Indian Administrative Location Hierarchy (Official LGD Data)
Citizens and officers select real locations using **searchable, dependent dropdowns**:
1. **State**
2. **District** (shows only districts in the selected state)
3. **Mandal** (shows only mandals in the selected district)
4. **Village** (shows only villages in the selected mandal)
5. **House Address** (entered manually — house number, street/locality, landmark)

- Both **official LGD numeric codes** (`state_code`, `district_code`, `mandal_code`, `village_code`) and display names are saved separately from `house_address`.
- Changing a parent selection automatically resets child dropdowns.
- Officers can filter **All Registered Families** and **Families That Need Immediate Attention** by State, District, Mandal, and Village, and families can edit their address later.
- Map coordinates are approximate district centers only and are never treated as an exact house address.

#### Location Data Attribution & Coverage
- **Source:** [Local Government Directory (LGD), Government of India](https://lgdirectory.gov.in/downloadDirectory.do) (via `vanga/india-local-government-directory`, exported `2026-05-25`).
- **Currently loaded in `backend/app/data/`:**
  - **35** Indian States & Union Territories
  - **781** Indian Districts (including all **33 Telangana districts**)
  - **7,073** Mandals / Sub-districts
  - **11,308** real **Telangana** villages (`state_code = 36`, with official Telugu/local names where provided in LGD)
- **Other states:** Village-level lists for states outside Telangana are not bundled in this repository yet (the UI honestly informs users and lets them enter their village inside the House Address box). To add more states, run `backend/scripts/import_lgd_parquet.py` with additional state codes.

---

## Main Screens

### Public Family Safety Portal (`/`) — *No Login Required*
- **Free Emergency Phone Numbers:** One-tap **`112`** (works without recharge balance on any working tower), **`1077`** (District Helpline: Press `1` Safe / `2` Need Help / `3` Shelter / `0` Callback), and **`108`** (Ambulance).
- **Voice Read-Aloud & Voice Typing** in **English, Telugu, and Hindi**, plus an interactive **1077 Phone Menu** to test the keypad-phone flow.
- **Real Family Address Form** (State → District → Mandal → Village → House Address) saved on the phone and editable anytime.
- **Two Giant Safety Buttons:** **`Our Family Is Safe`** and **`We Need Emergency Help`** with optional visual help buttons (`Medical Help`, `Food & Water`, `Trapped / Boat Needed`, `Help for Elderly`).
- **Official Warnings**, **Report a Dangerous Situation**, and **Find a Safe Shelter**.

### Send an Emergency Message Through a Volunteer (`/offline-help`) — *Works Without Internet*
- **No internet (at least 1 signal bar):** Saves the message safely on the phone (`localStorage` + `IndexedDB`) and sends automatically when internet returns. Also provides a one-tap **Send as Text Message (SMS)** link.
- **Zero mobile towers:** Generates a short checksummed **`SRK1|`** emergency code (fits in one SMS) and an offline **QR code**. A volunteer heading toward phone signal scans or pastes it and it uploads automatically to `/api/offline/relay-sync`.
- Includes a **Test Without Internet** button so anyone can verify offline saving and automatic sending.

### Government Officer Portal (`/login` → `/admin`) — *Authorized Officers Only*
Protected with server-side salted `scrypt` password hashing and expiring SQLite session tokens (all private APIs return `401` if not signed in; the public feed leaks zero phone numbers or house addresses):
1. **Emergency Response Dashboard** (`/admin`)
2. **Warnings & Messages** (`/admin/alerts`) — enforces `Written → Senior Officer Review → Approved → Sent Live`
3. **Families & Public Reports** (`/admin/people`) — State/District/Mandal/Village filter + 3 tabs
4. **Rescue Teams & Visits** (`/admin/rescue`) — assign verified rescue workers & track visits
5. **Map Showing Family Safety and Rescue Locations** (`/admin/map`)

### Sample Officer Login Accounts (Testing Only)
| Department | Email | Password |
|---|---|---|
| District Disaster Officer (Full Access) | `officer@suraksha.gov.in` | `Admin@2026!` |
| Weather Warning Department (IMD) | `imd@suraksha.gov.in` | `Imd@2026!` |
| Rescue Team Coordinator (NDRF / SDRF) | `rescue@suraksha.gov.in` | `Rescue@2026!` |

> **Honest note on sample/simulated features:** Bulk telecom SMS blasts, live telecom IVR carrier routing, and LoRa/Satellite radio gateways are simulated/API-ready in this prototype. Family records, shelter records, and reports pre-loaded in `seed.py` are clearly labeled `Sample Family` / `Example Shelter` placed inside genuine Telangana LGD administrative locations—never presented as real people.

---

## Running Locally

### 1. Backend (FastAPI + SQLite)
> If running from the bundled archive where `.venv` references another machine's Python path, point `PYTHONPATH` to `backend\.venv\Lib\site-packages` (or create a fresh venv and run `pip install -r requirements.txt`).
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
Open `http://127.0.0.1:5173`. (For testing offline Service Worker caching, run `npm.cmd run build` and `npm.cmd run preview`.)
