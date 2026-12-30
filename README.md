# SURAKSHA — Emergency Alerts, Village Safety & Offline SOS Relay

A clean, uncluttered two-way disaster management platform connecting villagers, local volunteers, and government authorities (IMD, Weather, District Disaster Management, and Rescue / NDRF-SDRF).

## Key Features

### 1. Public Citizen & Village Portal (`/`) — *No Login Required*
- **Built for everyone (including illiterate & keypad-phone users)**:
  - One-tap **`112`** (National Emergency — works without SIM balance across any carrier tower) and **`1077`** (District Disaster Voice Helpline — press `1` Safe, `2` Help, `3` Shelter Info, `0` Callback).
  - **Voice Read-Aloud (`Listen`)** and **Voice Dictation (`Speak`)** in **English, Telugu, and Hindi**.
  - **Interactive 1077 Keypad Menu** to test the voice helpline flow and verify it reaches authorities.
- **Two giant touch buttons**: **`I'M SAFE`** and **`I NEED HELP`** with visual icon quick-picks (`Medical`, `Food / Water`, `Trapped / Boat`, `Elderly Help`).
- **Official Active Alerts** with instant Telugu/Hindi translation and **Nearby Safe Shelters**.

### 2. No-Signal Emergency Center (`/offline-help`) — *Works Offline*
- **What actually works without signal**:
  1. **No Internet (1+ signal bar)**: Offline-first PWA (`sw.js` + IndexedDB/localStorage queue) saves alerts on the phone and auto-syncs when signal returns. Includes **1-tap SMS** (`sms:1077?body=...`).
  2. **Zero Balance / Weak Tower**: Dial **`112`** directly (emergency roaming across any surviving carrier tower).
  3. **Zero Cellular Towers**: A browser alone cannot invent radio waves. Instead, SURAKSHA creates a **compact checksummed `SRK1|` packet & offline QR code** (≤160 chars). Any neighbor or volunteer carrying it toward signal can scan/paste it in **Relay Carrier Mode**, and it auto-uploads to `POST /api/offline/relay-sync` with its hop path. External **LoRaWAN village SOS boxes** and **Satellite/BLE mesh apps** plug into the exact same endpoint.
- Includes a **Test No-Signal Mode** toggle for live verification.

### 3. Official Authority Portal (`/login` → `/admin`) — *Authorized Officials Only*
Secured with server-side salted `scrypt` password hashing and expiring session tokens in SQLite. Five clean sections:
- **Command Overview**: 4 KPI cards, urgent priority queue, village safety chart, incoming offline relays & 1077 calls.
- **Alerts**: `Draft → Authority Review → Approved → Published` workflow, Telugu/Hindi translation preview, non-responsive check.
- **Responses & People**: Unified 3-tab view (Priority Queue, Reports / 1077 Calls / Offline Relay SOS, Households).
- **Rescue & Volunteers**: Assign verified responders, track `Pending → Accepted → In Progress → Completed`, update household safety.
- **Live Map**: Interactive OpenStreetMap GIS view.

### Test Department Credentials (Demo Prototype)
| Department | Email | Password |
| :--- | :--- | :--- |
| District Authority (Full Control) | `officer@suraksha.gov.in` | `Admin@2026!` |
| IMD / Weather Warning Dept. | `imd@suraksha.gov.in` | `Imd@2026!` |
| Rescue / NDRF-SDRF Dept. | `rescue@suraksha.gov.in` | `Rescue@2026!` |

## Running Locally

### 1. Backend (FastAPI + SQLite)
> Note: The bundled `.venv` came from another machine, so use Python 3.12 with `PYTHONPATH` pointing to `.venv\Lib\site-packages` (or install `requirements.txt` into your own venv).
```powershell
cd backend
$env:PYTHONPATH = "$PWD\.venv\Lib\site-packages"
python -m uvicorn app.main:app --host 127.0.0.1 --port 8000
```

### 2. Frontend (React + TypeScript + Vite)
```powershell
cd frontend
npm.cmd run dev
```
Open `http://127.0.0.1:5173`. (For testing offline Service Worker caching, run `npm.cmd run build` and `npm.cmd run preview`.)
