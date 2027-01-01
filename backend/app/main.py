import csv
import io
import json
import os
from datetime import datetime, timedelta
from typing import Optional, List, Dict, Any
from fastapi import FastAPI, HTTPException, Header, Depends, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import Response

from app.database import db_session, init_db
from app.locations import (
    ensure_lgd_loaded,
    get_locations_meta,
    list_states,
    list_districts,
    list_mandals,
    list_villages,
    resolve_hierarchy_by_codes,
    resolve_village_by_name,
    get_district_approx_coords,
)
from app.auth import (
    hash_password,
    verify_password,
    create_session,
    delete_session,
    delete_sessions_for_official,
    create_volunteer_session,
    delete_volunteer_session,
    delete_sessions_for_volunteer,
    require_official,
    require_departments,
    require_volunteer,
    check_rate_limit,
    log_audit,
    get_permissions_for_department,
    _extract_bearer,
    _sanitize_official,
)
from app.integrations import (
    build_cap_alert_xml,
    build_cap_feed_xml,
    get_gateway_status,
)
from app.models import (
    LoginInput,
    ChangePasswordInput,
    OfficerCreateInput,
    OfficerStatusUpdateInput,
    VolunteerLoginInput,
    VolunteerPinResetInput,
    VolunteerAvailabilityInput,
    VolunteerFieldReportInput,
    PublicCheckinInput,
    PublicFamilyRegisterInput,
    PublicReportInput,
    PublicFamilyUpdateInput,
    IVRCallInput,
    OfflineRelaySyncInput,
    OfflinePacketStatusUpdate,
    HelplineCallStatusUpdate,
    HouseholdCreate,
    HouseholdUpdate,
    HouseholdResponseInput,
    AlertCreate,
    AlertUpdate,
    AlertTransition,
    ReportVerifyInput,
    AnalyzeTextInput,
    TranslateInput,
    VolunteerCreateInput,
    VolunteerUpdateInput,
    VolunteerTaskCreate,
    VolunteerTaskUpdate,
    ShelterCreateInput,
    ShelterUpdateInput,
)
from app.ai_engine import (
    classify_report_text,
    recompute_duplicate_groups,
    calculate_household_priority,
    translate_instructions,
    generate_ai_insights,
    is_external_ai_configured,
)
from app.seed import reset_and_seed_demo, clear_all_cases, ensure_official_accounts, ensure_volunteer_pins

app = FastAPI(
    title="SURAKSHA API",
    description="Government-Ready Disaster Warning, Family Safety & Volunteer Message Relay Platform (CAP 1.2 + LGD India)",
    version="4.0.0",
)

# Restrictive CORS configured via ALLOWED_ORIGINS env var in production
_default_origins = [
    "http://127.0.0.1:5173",
    "http://localhost:5173",
    "http://127.0.0.1:4173",
    "http://localhost:4173",
]
_env_origins = [o.strip() for o in os.getenv("ALLOWED_ORIGINS", "").split(",") if o.strip()]
app.add_middleware(
    CORSMiddleware,
    allow_origins=_env_origins or _default_origins,
    allow_credentials=True,
    allow_methods=["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
    allow_headers=["Authorization", "Content-Type"],
)


@app.middleware("http")
async def add_security_headers(request: Request, call_next):
    response = await call_next(request)
    response.headers["X-Content-Type-Options"] = "nosniff"
    response.headers["X-Frame-Options"] = "DENY"
    response.headers["Referrer-Policy"] = "strict-origin-when-cross-origin"
    response.headers["Permissions-Policy"] = "geolocation=(self), camera=(self), microphone=(self)"
    return response


EMERGENCY_NUMBERS = [
    {"number": "112", "label": "National Emergency", "detail": "Free call with zero balance across any working tower"},
    {"number": "1077", "label": "District Helpline", "detail": "24-hour voice menu (Press 1 Safe / Press 2 Need Help)"},
    {"number": "108", "label": "Ambulance", "detail": "Emergency medical transport"},
]


def _client_ip(request: Request) -> str:
    return request.client.host if request.client else "unknown"


def _now_str() -> str:
    return datetime.now().strftime("%Y-%m-%d %H:%M:%S")


def _next_code(conn: Any, table: str, column: str, prefix: str, floor: int, pad: int = 0) -> str:
    """Collision-proof sequential code generator (safe after row deletions)."""
    rows = conn.execute(f"SELECT {column} FROM {table}").fetchall()
    max_num = floor
    for r in rows:
        val = str(r[0] or "")
        if val.startswith(prefix):
            tail = val[len(prefix):]
            if tail.isdigit():
                max_num = max(max_num, int(tail))
    nxt = max_num + 1
    return f"{prefix}{nxt:0{pad}d}" if pad > 0 else f"{prefix}{nxt}"


def _append_timeline(existing_json: str, status: str, actor: str, note: str, at_ts: str) -> str:
    try:
        items = json.loads(existing_json or "[]")
        if not isinstance(items, list):
            items = []
    except Exception:
        items = []
    items.append({"status": status, "actor": actor, "note": note, "at": at_ts})
    return json.dumps(items)


def _format_task_row(row: Any) -> Dict[str, Any]:
    d = dict(row)
    try:
        d["timeline"] = json.loads(d.get("timeline_json") or "[]")
    except Exception:
        d["timeline"] = []
    return d


def _format_household(row: Any) -> Dict[str, Any]:
    d = dict(row)
    try:
        d["vulnerability_indicators"] = json.loads(d.get("vulnerability_indicators") or "[]")
    except Exception:
        d["vulnerability_indicators"] = []
    return d


def _hydrate_admin(
    state_code: str = "",
    state_name: str = "",
    district_code: str = "",
    district_name: str = "",
    mandal_code: str = "",
    mandal_name: str = "",
    village_code: str = "",
    village_name: str = "",
) -> Dict[str, str]:
    resolved = resolve_hierarchy_by_codes(state_code, district_code, mandal_code, village_code)
    return {
        "state_code": resolved["state_code"] or state_code or "36",
        "state_name": resolved["state_name"] or state_name or "Telangana",
        "district_code": resolved["district_code"] or district_code,
        "district_name": resolved["district_name"] or district_name,
        "mandal_code": resolved["mandal_code"] or mandal_code,
        "mandal_name": resolved["mandal_name"] or mandal_name,
        "village_code": resolved["village_code"] or village_code,
        "village_name": resolved["village_name"] or village_name,
    }


def _csv_safe(val: Any) -> str:
    """Prevent spreadsheet formula injection in exported CSV files."""
    s = "" if val is None else str(val)
    if s and s[0] in ("=", "+", "-", "@", "\t", "\r"):
        return "'" + s
    return s


def _make_csv_response(filename: str, headers: List[str], rows: List[List[Any]]) -> Response:
    buf = io.StringIO()
    writer = csv.writer(buf)
    writer.writerow(headers)
    for r in rows:
        writer.writerow([_csv_safe(c) for c in r])
    return Response(
        content="\ufeff" + buf.getvalue(),
        media_type="text/csv; charset=utf-8",
        headers={"Content-Disposition": f'attachment; filename="{filename}"'},
    )


@app.on_event("startup")
def on_startup() -> None:
    init_db()
    ensure_lgd_loaded()
    ensure_official_accounts()
    ensure_volunteer_pins()


@app.get("/api/health")
def health_check():
    return {
        "status": "ok",
        "service": "SURAKSHA Backend",
        "version": "4.0.0",
        "ai_mode": "External AI" if is_external_ai_configured() else "Rule-Based Triage",
        "locations": get_locations_meta().get("loaded_in_db", {}),
        "timestamp": _now_str(),
    }


# ---------------- AUTHORITATIVE LGD LOCATIONS (PUBLIC READ-ONLY) ----------------

@app.get("/api/locations/meta")
def api_locations_meta():
    return get_locations_meta()


@app.get("/api/locations/states")
def api_list_states(q: str = ""):
    return {"states": list_states(q)}


@app.get("/api/locations/districts")
def api_list_districts(state_code: str = "36", q: str = ""):
    if not state_code.strip():
        return {"districts": []}
    return {"districts": list_districts(state_code.strip(), q)}


@app.get("/api/locations/mandals")
def api_list_mandals(district_code: str = "", q: str = ""):
    if not district_code.strip():
        return {"mandals": []}
    return {"mandals": list_mandals(district_code.strip(), q)}


@app.get("/api/locations/villages")
def api_list_villages(subdistrict_code: str = "", q: str = ""):
    if not subdistrict_code.strip():
        return {"villages": [], "data_available": True, "message": ""}
    return list_villages(subdistrict_code.strip(), q)


# ---------------- OFFICIAL LOGIN, PASSWORD & ACCOUNT MANAGEMENT ----------------

@app.post("/api/auth/login")
def official_login(payload: LoginInput, request: Request):
    ip = _client_ip(request)
    email = payload.email.strip().lower()
    check_rate_limit(f"login:{ip}:{email}", max_requests=10, window_seconds=300)

    with db_session() as conn:
        row = conn.execute(
            "SELECT * FROM official_accounts WHERE LOWER(email) = ?",
            (email,),
        ).fetchone()
    if not row or not row["is_active"] or not verify_password(payload.password, row["password_hash"]):
        raise HTTPException(
            status_code=401,
            detail="Email or password is incorrect, or this account is deactivated.",
        )
    sess = create_session(row["id"])
    official = _sanitize_official(row)
    official["permissions"] = get_permissions_for_department(official["department"])
    log_audit(official, "LOGIN", "Officer", f"{official['full_name']} signed in", official["badge_id"], ip)
    return {
        "token": sess["token"],
        "expires_at": sess["expires_at"],
        "official": official,
    }


@app.post("/api/auth/logout")
def official_logout(
    request: Request,
    authorization: Optional[str] = Header(default=None),
):
    token = _extract_bearer(authorization)
    if token:
        with db_session() as conn:
            row = conn.execute(
                """
                SELECT o.* FROM auth_sessions s
                JOIN official_accounts o ON o.id = s.official_id
                WHERE s.token_hash = ?
                """,
                (__import__("hashlib").sha256(token.encode("utf-8")).hexdigest(),),
            ).fetchone()
        delete_session(token)
        if row:
            log_audit(_sanitize_official(row), "LOGOUT", "Officer", f"{row['full_name']} signed out", row["badge_id"], _client_ip(request))
    return {"status": "logged_out"}


@app.get("/api/auth/me")
def get_me(official: Dict[str, Any] = Depends(require_official)):
    data = {**official, "permissions": get_permissions_for_department(official["department"])}
    return {"official": data}


@app.post("/api/auth/change-password")
def change_password(
    payload: ChangePasswordInput,
    request: Request,
    authorization: Optional[str] = Header(default=None),
    official: Dict[str, Any] = Depends(require_official),
):
    if payload.current_password == payload.new_password:
        raise HTTPException(status_code=400, detail="Please choose a new password different from your current one.")
    with db_session() as conn:
        row = conn.execute("SELECT * FROM official_accounts WHERE id = ?", (official["id"],)).fetchone()
        if not row or not verify_password(payload.current_password, row["password_hash"]):
            raise HTTPException(status_code=400, detail="Your current password is incorrect.")
        conn.execute(
            "UPDATE official_accounts SET password_hash = ? WHERE id = ?",
            (hash_password(payload.new_password), official["id"]),
        )
    # Invalidate other open sessions for security while keeping current one alive
    delete_sessions_for_official(official["id"], except_token=_extract_bearer(authorization))
    log_audit(official, "CHANGE_PASSWORD", "Officer", f"{official['full_name']} changed their password", official["badge_id"], _client_ip(request))
    return {"updated": True, "message": "Password changed successfully. Other sessions were signed out."}


@app.get("/api/officers")
def list_officers(official: Dict[str, Any] = Depends(require_departments("District Authority"))):
    with db_session() as conn:
        rows = conn.execute("SELECT * FROM official_accounts ORDER BY id ASC").fetchall()
        return {"officers": [_sanitize_official(r) for r in rows]}


@app.post("/api/officers")
def create_officer(
    payload: OfficerCreateInput,
    request: Request,
    official: Dict[str, Any] = Depends(require_departments("District Authority")),
):
    email = payload.email.strip().lower()
    now = _now_str()
    with db_session() as conn:
        exists = conn.execute("SELECT id FROM official_accounts WHERE LOWER(email) = ?", (email,)).fetchone()
        if exists:
            raise HTTPException(status_code=400, detail="An officer account with this email already exists.")
        cur = conn.execute(
            """
            INSERT INTO official_accounts (
                email, password_hash, full_name, department, designation,
                operating_area, badge_id, phone, is_active, created_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 1, ?)
            """,
            (
                email, hash_password(payload.password), payload.full_name.strip(),
                payload.department, payload.designation.strip(), payload.operating_area.strip(),
                payload.badge_id.strip(), payload.phone.strip(), now,
            ),
        )
        row = conn.execute("SELECT * FROM official_accounts WHERE id = ?", (cur.lastrowid,)).fetchone()
    log_audit(official, "CREATE_OFFICER", "Officer", f"Created officer account {payload.full_name} ({payload.department})", payload.badge_id, _client_ip(request))
    return {"officer": _sanitize_official(row)}


@app.patch("/api/officers/{officer_id}")
def update_officer_status(
    officer_id: int,
    payload: OfficerStatusUpdateInput,
    request: Request,
    official: Dict[str, Any] = Depends(require_departments("District Authority")),
):
    if officer_id == official["id"] and not payload.is_active:
        raise HTTPException(status_code=400, detail="You cannot deactivate your own active officer account.")
    with db_session() as conn:
        existing = conn.execute("SELECT * FROM official_accounts WHERE id = ?", (officer_id,)).fetchone()
        if not existing:
            raise HTTPException(status_code=404, detail="Officer account not found.")
        conn.execute("UPDATE official_accounts SET is_active = ? WHERE id = ?", (1 if payload.is_active else 0, officer_id))
        row = conn.execute("SELECT * FROM official_accounts WHERE id = ?", (officer_id,)).fetchone()
    if not payload.is_active:
        delete_sessions_for_official(officer_id)
    log_audit(
        official,
        "ACTIVATE_OFFICER" if payload.is_active else "DEACTIVATE_OFFICER",
        "Officer",
        f"{'Activated' if payload.is_active else 'Deactivated'} {existing['full_name']}",
        existing["badge_id"],
        _client_ip(request),
    )
    return {"officer": _sanitize_official(row)}


# ---------------- AUDIT LOG & GATEWAY STATUS ----------------

@app.get("/api/audit-logs")
def get_audit_logs(
    limit: int = 120,
    official: Dict[str, Any] = Depends(require_departments("District Authority")),
):
    safe_limit = max(1, min(500, limit))
    with db_session() as conn:
        rows = conn.execute(
            "SELECT * FROM audit_logs ORDER BY id DESC LIMIT ?", (safe_limit,)
        ).fetchall()
        return {"logs": [dict(r) for r in rows]}


@app.get("/api/integrations/status")
def api_integrations_status(official: Dict[str, Any] = Depends(require_official)):
    return {"gateways": get_gateway_status()}


# ---------------- PUBLIC FAMILY SAFETY PORTAL (NO LOGIN) ----------------

@app.get("/api/public/feed")
def get_public_feed():
    """Public read-only feed: live warnings, safe shelters, emergency numbers. Zero private family data."""
    with db_session() as conn:
        alerts = [
            {
                "id": r["id"],
                "alert_code": r["alert_code"],
                "title": r["title"],
                "disaster_type": r["disaster_type"],
                "severity": r["severity"],
                "area": r["area"],
                "village": r["village"],
                "state_code": r["state_code"],
                "state_name": r["state_name"],
                "district_code": r["district_code"],
                "district_name": r["district_name"],
                "mandal_code": r["mandal_code"],
                "mandal_name": r["mandal_name"],
                "village_code": r["village_code"],
                "village_name": r["village_name"],
                "description": r["description"],
                "emergency_instructions": r["emergency_instructions"],
                "valid_until": r["valid_until"],
                "published_at": r["published_at"],
                "status": r["status"],
                "cancel_reason": r["cancel_reason"] or "",
                "created_by": r["created_by"],
            }
            for r in conn.execute(
                "SELECT * FROM disaster_alerts WHERE status = 'Published' ORDER BY id DESC"
            ).fetchall()
        ]
        recent_cleared = [
            {
                "id": r["id"],
                "alert_code": r["alert_code"],
                "title": r["title"],
                "district_code": r["district_code"],
                "district_name": r["district_name"],
                "cancelled_at": r["cancelled_at"] or "",
                "cancel_reason": r["cancel_reason"] or "All clear announced by officials.",
            }
            for r in conn.execute(
                "SELECT * FROM disaster_alerts WHERE status = 'Cancelled' ORDER BY id DESC LIMIT 3"
            ).fetchall()
        ]
        shelters = [
            {
                "id": r["id"],
                "name": r["name"],
                "kind": r["kind"],
                "area": r["area"],
                "village": r["village"],
                "district_code": r["district_code"],
                "district_name": r["district_name"],
                "mandal_name": r["mandal_name"],
                "village_name": r["village_name"],
                "capacity": r["capacity"],
                "occupied": r["occupied"],
                "status": r["status"],
                "description": r["description"],
                "lat": r["lat"],
                "lng": r["lng"],
            }
            for r in conn.execute(
                "SELECT * FROM incident_locations WHERE kind IN ('Shelter', 'Assistance Point') AND status != 'Closed' ORDER BY district_name ASC, id ASC"
            ).fetchall()
        ]

    return {
        "emergency_numbers": EMERGENCY_NUMBERS,
        "alerts": alerts,
        "recent_cleared": recent_cleared,
        "shelters": shelters,
        "cap_feed_url": "/api/public/cap.xml",
        "server_time": _now_str(),
    }


@app.get("/api/public/cap.xml")
def public_cap_feed():
    """Real OASIS CAP 1.2 Atom XML feed of active official warnings (NDMA SACHET compatible)."""
    with db_session() as conn:
        rows = conn.execute(
            "SELECT * FROM disaster_alerts WHERE status IN ('Published', 'Cancelled') ORDER BY id DESC LIMIT 30"
        ).fetchall()
    xml_body = build_cap_feed_xml([dict(r) for r in rows])
    return Response(content=xml_body, media_type="application/atom+xml; charset=utf-8")


@app.get("/api/public/status/{ref_code}")
def public_status_lookup(ref_code: str, request: Request):
    """Privacy-safe reference ID lookup (REP-xxx, HH-xxx, CALL-xxx, SRK-xxx). Zero phones or addresses returned."""
    check_rate_limit(f"lookup:{_client_ip(request)}", max_requests=40, window_seconds=60)
    code = ref_code.strip().upper()
    if len(code) < 4:
        raise HTTPException(status_code=400, detail="Please enter a full ID such as REP-301, HH-101, or CALL-501.")

    with db_session() as conn:
        if code.startswith("HH-"):
            r = conn.execute("SELECT * FROM households WHERE UPPER(household_code) = ?", (code,)).fetchone()
            if r:
                status_text = {
                    "Confirmed Safe": "Family Has Confirmed They Are Safe",
                    "Assistance Required": "Family Has Requested Emergency Help",
                    "No Response": "Family Has Not Responded to the Safety Check",
                    "Not Yet Contacted": "Waiting for the Family to Confirm Their Safety",
                }.get(r["response_status"], r["response_status"])
                return {
                    "found": True,
                    "reference_code": r["household_code"],
                    "record_type": "Registered Family",
                    "location": ", ".join([p for p in [r["village_name"] or r["village"], r["district_name"]] if p]),
                    "status": r["response_status"],
                    "status_label": status_text,
                    "updated_at": r["last_updated"],
                }
        elif code.startswith("REP-"):
            r = conn.execute("SELECT * FROM citizen_reports WHERE UPPER(report_code) = ?", (code,)).fetchone()
            if r:
                task = conn.execute("SELECT status FROM volunteer_tasks WHERE report_id = ? ORDER BY id DESC LIMIT 1", (r["id"],)).fetchone()
                v_map = {
                    "Pending": "Received — waiting for an officer to review",
                    "Verified": "Confirmed by an officer",
                    "Dismissed": "Reviewed and closed by an officer",
                    "Merged": "Combined with nearby reports for the same emergency",
                }
                return {
                    "found": True,
                    "reference_code": r["report_code"],
                    "record_type": "Emergency Report",
                    "location": ", ".join([p for p in [r["village_name"] or r["village"], r["district_name"]] if p]),
                    "status": r["verification_status"],
                    "status_label": v_map.get(r["verification_status"], r["verification_status"]),
                    "rescue_status": task["status"] if task else "",
                    "updated_at": r["created_at"],
                }
        elif code.startswith("CALL-"):
            r = conn.execute("SELECT * FROM helpline_calls WHERE UPPER(call_code) = ?", (code,)).fetchone()
            if r:
                c_map = {
                    "Logged": "Call recorded — waiting for officer follow-up",
                    "Callback Completed": "An officer has called the family back",
                    "Dispatched": "A rescue team has been assigned",
                }
                return {
                    "found": True,
                    "reference_code": r["call_code"],
                    "record_type": "Helpline Phone Call",
                    "location": ", ".join([p for p in [r["village_name"] or r["village"], r["district_name"]] if p]),
                    "status": r["status"],
                    "status_label": c_map.get(r["status"], r["status"]),
                    "updated_at": r["created_at"],
                }
        elif code.startswith("SRK-"):
            r = conn.execute("SELECT * FROM offline_packets WHERE UPPER(packet_id) = ?", (code,)).fetchone()
            if r:
                p_map = {
                    "Received": "Received at the emergency desk — waiting for officer review",
                    "Acknowledged": "Seen by an officer",
                    "Dispatched": "A rescue team has been assigned",
                }
                return {
                    "found": True,
                    "reference_code": r["packet_id"],
                    "record_type": "Volunteer-Relayed Message",
                    "location": ", ".join([p for p in [r["village_name"] or r["village"], r["district_name"]] if p]),
                    "status": r["status"],
                    "status_label": p_map.get(r["status"], r["status"]),
                    "updated_at": r["synced_at"],
                }

    return {"found": False, "reference_code": code, "message": "No record found with that ID. Please check the code and try again."}


@app.post("/api/public/translate")
def public_translate(payload: TranslateInput):
    return translate_instructions(payload.text, payload.target_language)


@app.post("/api/public/family/register")
def public_register_family(payload: PublicFamilyRegisterInput, request: Request):
    """Self-service family registration from the public portal; returns a permanent Family ID (HH-xxx)."""
    check_rate_limit(f"pubreg:{_client_ip(request)}", max_requests=20, window_seconds=300)
    addr = _hydrate_admin(
        payload.state_code, payload.state_name,
        payload.district_code, payload.district_name,
        payload.mandal_code, payload.mandal_name,
        payload.village_code, payload.village_name,
    )
    if not addr["district_name"] or not addr["mandal_name"]:
        raise HTTPException(status_code=400, detail="Please choose your State, District, and Mandal from the list.")
    coords = get_district_approx_coords(addr["district_name"])
    now = _now_str()
    house_addr = payload.house_address.strip()
    v_display = addr["village_name"] or addr["mandal_name"]

    with db_session() as conn:
        code = _next_code(conn, "households", "household_code", "HH-", 100)
        conn.execute(
            """
            INSERT INTO households (
                household_code, head_name, age, address, village, area,
                state_code, state_name, district_code, district_name,
                mandal_code, mandal_name, village_code, village_name, house_address,
                phone, members_count, vulnerability_indicators, location_risk,
                response_status, assistance_need, lat, lng, notes, last_updated
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'Moderate', 'Not Yet Contacted', '', ?, ?, 'Registered on public family portal', ?)
            """,
            (
                code, payload.head_name.strip(), payload.age, house_addr, v_display, addr["district_name"],
                addr["state_code"], addr["state_name"], addr["district_code"], addr["district_name"],
                addr["mandal_code"], addr["mandal_name"], addr["village_code"], addr["village_name"], house_addr,
                payload.phone.strip(), payload.members_count, json.dumps(payload.vulnerability_indicators),
                coords["lat"], coords["lng"], now,
            ),
        )
    return {
        "registered": True,
        "household_code": code,
        "head_name": payload.head_name.strip(),
        "address": addr,
        "house_address": house_addr,
        "message": f"Your family is registered! Your Family ID is {code}. Keep it saved on this phone.",
    }


@app.put("/api/public/family/address")
def public_update_family_address(payload: PublicFamilyUpdateInput, request: Request):
    check_rate_limit(f"pubupd:{_client_ip(request)}", max_requests=25, window_seconds=300)
    addr = _hydrate_admin(
        payload.state_code, payload.state_name,
        payload.district_code, payload.district_name,
        payload.mandal_code, payload.mandal_name,
        payload.village_code, payload.village_name,
    )
    coords = get_district_approx_coords(addr["district_name"])
    now = _now_str()
    with db_session() as conn:
        hh = conn.execute(
            "SELECT * FROM households WHERE UPPER(household_code) = ?",
            (payload.household_code.strip().upper(),),
        ).fetchone()
        if not hh:
            raise HTTPException(
                status_code=404,
                detail="We could not find that Family ID. Please check the code or register your family first.",
            )
        # Verify matching phone (last 6 digits) so strangers cannot hijack a family's rescue address
        submitted_digits = "".join(ch for ch in (payload.phone or "") if ch.isdigit())
        stored_digits = "".join(ch for ch in (hh["phone"] or "") if ch.isdigit())
        if len(submitted_digits) < 6 or not stored_digits.endswith(submitted_digits[-6:]):
            raise HTTPException(
                status_code=403,
                detail="Please enter the same registered phone number (last 6+ digits) to update this Family ID's address.",
            )
        conn.execute(
            """
            UPDATE households
            SET state_code = ?, state_name = ?, district_code = ?, district_name = ?,
                mandal_code = ?, mandal_name = ?, village_code = ?, village_name = ?,
                house_address = ?, address = ?, village = ?, area = ?,
                lat = ?, lng = ?, last_updated = ?
            WHERE id = ?
            """,
            (
                addr["state_code"], addr["state_name"], addr["district_code"], addr["district_name"],
                addr["mandal_code"], addr["mandal_name"], addr["village_code"], addr["village_name"],
                payload.house_address.strip(), payload.house_address.strip(),
                addr["village_name"] or addr["mandal_name"], addr["district_name"],
                coords["lat"], coords["lng"], now, hh["id"],
            ),
        )
        return {"updated": True, "household_code": hh["household_code"], "address": addr}


@app.post("/api/public/checkin")
def public_checkin(payload: PublicCheckinInput, request: Request):
    check_rate_limit(f"checkin:{_client_ip(request)}", max_requests=30, window_seconds=60)
    now = _now_str()
    addr = _hydrate_admin(
        payload.state_code, payload.state_name,
        payload.district_code, payload.district_name,
        payload.mandal_code, payload.mandal_name,
        payload.village_code, payload.village_name,
    )
    v_display = addr["village_name"] or payload.village.strip() or addr["mandal_name"] or addr["district_name"]
    d_display = addr["district_name"] or "Telangana"
    coords = get_district_approx_coords(d_display)

    msg_parts = [p for p in [payload.need_tag.strip(), payload.message.strip()] if p]
    combined_msg = " — ".join(msg_parts) or (
        "Family has confirmed they are safe."
        if payload.status == "Confirmed Safe"
        else "Family has requested emergency help."
    )

    with db_session() as conn:
        hh = None
        if payload.household_code.strip():
            hh = conn.execute(
                "SELECT * FROM households WHERE UPPER(household_code) = ?",
                (payload.household_code.strip().upper(),),
            ).fetchone()
        elif payload.phone.strip():
            clean_tail = payload.phone.strip()[-6:]
            if len(clean_tail) >= 6:
                hh = conn.execute(
                    "SELECT * FROM households WHERE REPLACE(REPLACE(phone, '-', ''), ' ', '') LIKE ?",
                    (f"%{clean_tail}",),
                ).fetchone()

        if hh:
            need = combined_msg if payload.status == "Assistance Required" else ""
            if addr["district_code"] and payload.house_address.strip():
                conn.execute(
                    """
                    UPDATE households
                    SET response_status = ?, assistance_need = ?,
                        state_code = ?, state_name = ?, district_code = ?, district_name = ?,
                        mandal_code = ?, mandal_name = ?, village_code = ?, village_name = ?,
                        house_address = ?, address = ?, village = ?, area = ?, last_updated = ?
                    WHERE id = ?
                    """,
                    (
                        payload.status, need,
                        addr["state_code"], addr["state_name"], addr["district_code"], addr["district_name"],
                        addr["mandal_code"], addr["mandal_name"], addr["village_code"], addr["village_name"],
                        payload.house_address.strip(), payload.house_address.strip(),
                        v_display, d_display, now, hh["id"],
                    ),
                )
            else:
                conn.execute(
                    "UPDATE households SET response_status = ?, assistance_need = ?, last_updated = ? WHERE id = ?",
                    (payload.status, need, now, hh["id"]),
                )
            conn.execute(
                """
                INSERT INTO household_responses (
                    household_id, alert_id, status, response_channel, message, updated_by, created_at
                ) VALUES (?, ?, ?, ?, ?, ?, ?)
                """,
                (
                    hh["id"], payload.alert_id, payload.status,
                    payload.channel, combined_msg, payload.sender_name or hh["head_name"], now,
                ),
            )
            return {
                "recorded": True,
                "matched_household_code": hh["household_code"],
                "reference_code": hh["household_code"],
                "display_name": hh["head_name"],
                "status": payload.status,
                "village": v_display,
                "timestamp": now,
            }

        # Unregistered family (or unknown Family ID): record in citizen_reports so officers ALWAYS see it
        rep_code = _next_code(conn, "citizen_reports", "report_code", "REP-", 300)
        unmatched_note = (
            f"Note: Family ID '{payload.household_code.strip().upper()}' was not found, so this was saved as a new emergency report."
            if payload.household_code.strip()
            else ""
        )
        loc_line = " | ".join(
            [p for p in [payload.house_address.strip(), v_display, addr["mandal_name"], d_display] if p]
        )
        desc = f"[{payload.status}] {combined_msg} (Address: {loc_line})"
        ai = classify_report_text(desc, v_display, d_display)
        if payload.status == "Assistance Required":
            ai["ai_severity"] = "High"
        conn.execute(
            """
            INSERT INTO citizen_reports (
                report_code, reporter_name, reporter_role, phone, village, area,
                state_code, state_name, district_code, district_name,
                mandal_code, mandal_name, village_code, village_name, house_address,
                lat, lng, description, reported_category, ai_suggested_category,
                ai_severity, ai_explanation, ai_confidence, is_flagged_incomplete,
                flag_reason, verification_status, created_at
            ) VALUES (?, ?, 'Citizen', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, '', 'Pending', ?)
            """,
            (
                rep_code, payload.sender_name, payload.phone, v_display, d_display,
                addr["state_code"], addr["state_name"], addr["district_code"], addr["district_name"],
                addr["mandal_code"], addr["mandal_name"], addr["village_code"], addr["village_name"],
                payload.house_address.strip(), coords["lat"], coords["lng"], desc,
                "Emergency Help Request" if payload.status == "Assistance Required" else "Safety Confirmation",
                ai["ai_suggested_category"], ai["ai_severity"], ai["ai_explanation"], ai["ai_confidence"], now,
            ),
        )
        return {
            "recorded": True,
            "reference_code": rep_code,
            "matched_household_code": "",
            "warning": unmatched_note,
            "display_name": payload.sender_name,
            "status": payload.status,
            "village": v_display,
            "timestamp": now,
        }


@app.post("/api/public/report")
def public_submit_report(payload: PublicReportInput, request: Request):
    check_rate_limit(f"report:{_client_ip(request)}", max_requests=25, window_seconds=60)
    now = _now_str()
    addr = _hydrate_admin(
        payload.state_code, payload.state_name,
        payload.district_code, payload.district_name,
        payload.mandal_code, payload.mandal_name,
        payload.village_code, payload.village_name,
    )
    v_display = addr["village_name"] or payload.village.strip() or addr["district_name"]
    d_display = addr["district_name"] or payload.area.strip() or "Telangana"
    coords = get_district_approx_coords(d_display)
    lat = payload.lat or coords["lat"]
    lng = payload.lng or coords["lng"]

    ai = classify_report_text(payload.description, v_display, d_display)
    with db_session() as conn:
        code = _next_code(conn, "citizen_reports", "report_code", "REP-", 300)
        cur = conn.execute(
            """
            INSERT INTO citizen_reports (
                report_code, reporter_name, reporter_role, phone, village, area,
                state_code, state_name, district_code, district_name,
                mandal_code, mandal_name, village_code, village_name, house_address,
                lat, lng, description, reported_category, ai_suggested_category,
                ai_severity, ai_explanation, ai_confidence, is_flagged_incomplete,
                flag_reason, verification_status, created_at
            ) VALUES (?, ?, 'Citizen', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'Pending', ?)
            """,
            (
                code, payload.reporter_name, payload.phone, v_display, d_display,
                addr["state_code"], addr["state_name"], addr["district_code"], addr["district_name"],
                addr["mandal_code"], addr["mandal_name"], addr["village_code"], addr["village_name"],
                payload.house_address.strip(), lat, lng, payload.description, payload.reported_category,
                ai["ai_suggested_category"], ai["ai_severity"], ai["ai_explanation"],
                ai["ai_confidence"], ai["is_flagged_incomplete"], ai["flag_reason"], now,
            ),
        )
        recompute_duplicate_groups(conn)
        row = conn.execute("SELECT * FROM citizen_reports WHERE id = ?", (cur.lastrowid,)).fetchone()
        return {
            "report_code": row["report_code"],
            "ai_suggested_category": row["ai_suggested_category"],
            "ai_severity": row["ai_severity"],
            "created_at": now,
        }


@app.post("/api/public/ivr-call")
def log_ivr_call(payload: IVRCallInput, request: Request):
    check_rate_limit(f"ivr:{_client_ip(request)}", max_requests=25, window_seconds=60)
    now = _now_str()
    intent_map = {
        "1": "Family Has Confirmed They Are Safe (Phone Call)",
        "2": "Family Has Requested Emergency Help (Phone Call)",
        "3": "Asked for the Nearest Safe Shelter",
        "0": "Asked an Officer to Call Back",
    }
    intent = intent_map[payload.keypress_choice]
    addr = _hydrate_admin(
        payload.state_code, payload.state_name,
        payload.district_code, payload.district_name,
        payload.mandal_code, payload.mandal_name,
        payload.village_code, payload.village_name,
    )
    v_display = addr["village_name"] or payload.village.strip() or addr["district_name"] or "Not specified"
    d_display = addr["district_name"] or "Telangana"

    with db_session() as conn:
        call_code = _next_code(conn, "helpline_calls", "call_code", "CALL-", 500)
        conn.execute(
            """
            INSERT INTO helpline_calls (
                call_code, caller_phone, caller_name, household_code, village, area,
                state_code, state_name, district_code, district_name,
                mandal_code, mandal_name, village_code, village_name, house_address,
                helpline_number, language, keypress_choice, intent, notes, status, created_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'Logged', ?)
            """,
            (
                call_code, payload.caller_phone, payload.caller_name,
                payload.household_code.upper(), v_display, d_display,
                addr["state_code"], addr["state_name"], addr["district_code"], addr["district_name"],
                addr["mandal_code"], addr["mandal_name"], addr["village_code"], addr["village_name"],
                payload.house_address.strip(), payload.helpline_number, payload.language,
                payload.keypress_choice, intent,
                payload.notes or f"Pressed {payload.keypress_choice} on the phone menu ({payload.language})", now,
            ),
        )

        hh = None
        if payload.household_code.strip():
            hh = conn.execute(
                "SELECT * FROM households WHERE UPPER(household_code) = ?",
                (payload.household_code.strip().upper(),),
            ).fetchone()
        elif len(payload.caller_phone.strip()) >= 6:
            tail = payload.caller_phone.strip()[-6:]
            hh = conn.execute(
                "SELECT * FROM households WHERE REPLACE(REPLACE(phone, '-', ''), ' ', '') LIKE ?",
                (f"%{tail}",),
            ).fetchone()

        if hh and payload.keypress_choice in ("1", "2"):
            new_status = "Confirmed Safe" if payload.keypress_choice == "1" else "Assistance Required"
            need = f"Requested emergency help by calling {payload.helpline_number} ({payload.language})" if payload.keypress_choice == "2" else ""
            conn.execute(
                "UPDATE households SET response_status = ?, assistance_need = ?, last_updated = ? WHERE id = ?",
                (new_status, need, now, hh["id"]),
            )
            conn.execute(
                """
                INSERT INTO household_responses (
                    household_id, alert_id, status, response_channel, message, updated_by, created_at
                ) VALUES (?, NULL, ?, ?, ?, ?, ?)
                """,
                (
                    hh["id"], new_status, f"Phone Helpline ({payload.helpline_number})",
                    f"Pressed {payload.keypress_choice} ({payload.language}): {intent}",
                    payload.caller_name or hh["head_name"], now,
                ),
            )

        nearest_shelter = conn.execute(
            "SELECT name FROM incident_locations WHERE kind IN ('Shelter', 'Assistance Point') AND status = 'Open' ORDER BY CASE WHEN district_code = ? THEN 0 ELSE 1 END LIMIT 1",
            (addr["district_code"],),
        ).fetchone()

    spoken_reply = {
        "1": f"Thank you. We recorded that {payload.caller_name} is safe (call ID {call_code}).",
        "2": f"Your request for emergency help has been saved for {v_display} (call ID {call_code}). Officers have been alerted.",
        "3": f"The nearest listed shelter is: {nearest_shelter['name'] if nearest_shelter else 'your nearest government school or panchayat hall'}.",
        "0": f"Your callback request is saved (call ID {call_code}). An officer will call {payload.caller_phone} soon.",
    }[payload.keypress_choice]

    return {"call_code": call_code, "intent": intent, "spoken_reply": spoken_reply, "timestamp": now}


@app.post("/api/offline/relay-sync")
def sync_offline_packets(payload: OfflineRelaySyncInput, request: Request):
    check_rate_limit(f"relay:{_client_ip(request)}", max_requests=40, window_seconds=60)
    now = _now_str()
    results = []

    with db_session() as conn:
        for pkt in payload.packets:
            existing = conn.execute(
                "SELECT id, status FROM offline_packets WHERE packet_id = ?",
                (pkt.packet_id,),
            ).fetchone()
            if existing:
                results.append({"packet_id": pkt.packet_id, "result": "duplicate", "status": existing["status"]})
                continue

            addr = _hydrate_admin(
                pkt.state_code, pkt.state_name,
                pkt.district_code, pkt.district_name,
                pkt.mandal_code, pkt.mandal_name,
                pkt.village_code, pkt.village_name,
            )
            matched_hh = None
            if pkt.household_code.strip():
                matched_hh = conn.execute(
                    "SELECT * FROM households WHERE UPPER(household_code) = ?",
                    (pkt.household_code.strip().upper(),),
                ).fetchone()
            if matched_hh and not addr["district_code"]:
                addr = {
                    "state_code": matched_hh["state_code"],
                    "state_name": matched_hh["state_name"],
                    "district_code": matched_hh["district_code"],
                    "district_name": matched_hh["district_name"],
                    "mandal_code": matched_hh["mandal_code"],
                    "mandal_name": matched_hh["mandal_name"],
                    "village_code": matched_hh["village_code"],
                    "village_name": matched_hh["village_name"],
                }
            elif not addr["district_code"] and pkt.village.strip():
                auto_loc = resolve_village_by_name(pkt.village.strip())
                if auto_loc:
                    addr = auto_loc
            house_addr = pkt.house_address.strip() or (matched_hh["house_address"] if matched_hh else "")
            v_display = addr["village_name"] or pkt.village.strip() or addr["district_name"] or "Not specified"
            d_display = addr["district_name"] or pkt.area.strip() or "Telangana"
            coords = get_district_approx_coords(d_display)
            lat = pkt.lat or (matched_hh["lat"] if matched_hh else coords["lat"])
            lng = pkt.lng or (matched_hh["lng"] if matched_hh else coords["lng"])
            origin_ts = pkt.origin_created_at or now

            conn.execute(
                """
                INSERT INTO offline_packets (
                    packet_id, sender_name, household_code, phone, village, area,
                    state_code, state_name, district_code, district_name,
                    mandal_code, mandal_name, village_code, village_name, house_address,
                    lat, lng, signal_status, need_tag, message, channel,
                    hop_path, relayed_by, checksum, origin_created_at, synced_at, status
                ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'Received')
                """,
                (
                    pkt.packet_id, pkt.sender_name, pkt.household_code.upper(), pkt.phone,
                    v_display, d_display,
                    addr["state_code"], addr["state_name"], addr["district_code"], addr["district_name"],
                    addr["mandal_code"], addr["mandal_name"], addr["village_code"], addr["village_name"],
                    house_addr, lat, lng,
                    pkt.signal_status, pkt.need_tag, pkt.message, pkt.channel,
                    pkt.hop_path, pkt.relayed_by, pkt.checksum, origin_ts, now,
                ),
            )

            if pkt.signal_status in ("Confirmed Safe", "Assistance Required") and matched_hh:
                msg_txt = " — ".join([p for p in [pkt.need_tag, pkt.message] if p]) or pkt.signal_status
                if pkt.relayed_by:
                    msg_txt = f"[Sent through volunteer {pkt.relayed_by}] {msg_txt}"
                need = msg_txt if pkt.signal_status == "Assistance Required" else ""
                conn.execute(
                    "UPDATE households SET response_status = ?, assistance_need = ?, last_updated = ? WHERE id = ?",
                    (pkt.signal_status, need, now, matched_hh["id"]),
                )
                conn.execute(
                    """
                    INSERT INTO household_responses (
                        household_id, alert_id, status, response_channel, message, updated_by, created_at
                    ) VALUES (?, NULL, ?, ?, ?, ?, ?)
                    """,
                    (matched_hh["id"], pkt.signal_status, pkt.channel, msg_txt, pkt.relayed_by or pkt.sender_name, now),
                )
            else:
                rep_code = _next_code(conn, "citizen_reports", "report_code", "REP-", 300)
                desc = f"[Message through volunteer] {pkt.need_tag} {pkt.message}".strip()
                ai = classify_report_text(desc, v_display, d_display)
                if pkt.signal_status == "Assistance Required":
                    ai["ai_severity"] = "High"
                conn.execute(
                    """
                    INSERT INTO citizen_reports (
                        report_code, reporter_name, reporter_role, phone, village, area,
                        state_code, state_name, district_code, district_name,
                        mandal_code, mandal_name, village_code, village_name, house_address,
                        lat, lng, description, reported_category, ai_suggested_category,
                        ai_severity, ai_explanation, ai_confidence, is_flagged_incomplete,
                        flag_reason, verification_status, created_at
                    ) VALUES (?, ?, 'Volunteer Relay', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'Pending', ?)
                    """,
                    (
                        rep_code, pkt.sender_name, pkt.phone, v_display, d_display,
                        addr["state_code"], addr["state_name"], addr["district_code"], addr["district_name"],
                        addr["mandal_code"], addr["mandal_name"], addr["village_code"], addr["village_name"],
                        house_addr, lat, lng, desc, pkt.need_tag or pkt.signal_status,
                        ai["ai_suggested_category"], ai["ai_severity"], ai["ai_explanation"],
                        ai["ai_confidence"], ai["is_flagged_incomplete"], ai["flag_reason"], now,
                    ),
                )
                recompute_duplicate_groups(conn)

            results.append({"packet_id": pkt.packet_id, "result": "synced", "status": "Received"})

    return {"synced_count": sum(1 for r in results if r["result"] == "synced"), "results": results, "synced_at": now}


@app.post("/api/demo/reset")
def reset_demo(request: Request, official: Dict[str, Any] = Depends(require_departments("District Authority"))):
    reset_and_seed_demo()
    log_audit(official, "LOAD_SAMPLE_DATA", "System", "Loaded sample Telangana records (sessions preserved)", "", _client_ip(request))
    return {"status": "reset", "message": "Sample records loaded.", "timestamp": _now_str()}


@app.post("/api/admin/clear-all-cases")
def api_clear_all_cases(request: Request, official: Dict[str, Any] = Depends(require_departments("District Authority"))):
    clear_all_cases()
    log_audit(official, "CLEAR_ALL_CASES", "System", "Removed all families, reports, warnings, calls, relays, and visits", "", _client_ip(request))
    return {
        "status": "cleared",
        "message": "All cases, warnings, calls, and sample families were removed. Officer accounts and official Telangana locations are kept.",
        "timestamp": _now_str(),
    }


# ---------------- VOLUNTEER MESSAGES & HELPLINE CALLS ----------------

@app.get("/api/offline/packets")
def list_offline_packets(
    district_code: Optional[str] = None,
    official: Dict[str, Any] = Depends(require_official),
):
    with db_session() as conn:
        if district_code:
            rows = conn.execute(
                "SELECT * FROM offline_packets WHERE district_code = ? ORDER BY id DESC",
                (district_code,),
            ).fetchall()
        else:
            rows = conn.execute("SELECT * FROM offline_packets ORDER BY id DESC").fetchall()
        return {"packets": [dict(r) for r in rows]}


@app.patch("/api/offline/packets/{packet_db_id}")
def update_offline_packet(
    packet_db_id: int,
    payload: OfflinePacketStatusUpdate,
    request: Request,
    official: Dict[str, Any] = Depends(require_departments("District Authority", "Rescue / NDRF-SDRF")),
):
    with db_session() as conn:
        existing = conn.execute("SELECT * FROM offline_packets WHERE id = ?", (packet_db_id,)).fetchone()
        if not existing:
            raise HTTPException(status_code=404, detail="Message not found.")
        conn.execute("UPDATE offline_packets SET status = ? WHERE id = ?", (payload.status, packet_db_id))
        row = conn.execute("SELECT * FROM offline_packets WHERE id = ?", (packet_db_id,)).fetchone()
    log_audit(official, "UPDATE_RELAY_STATUS", "VolunteerMessage", f"Marked {existing['packet_id']} as {payload.status}", existing["packet_id"], _client_ip(request))
    return {"packet": dict(row)}


@app.get("/api/helpline/calls")
def list_helpline_calls(
    district_code: Optional[str] = None,
    official: Dict[str, Any] = Depends(require_official),
):
    with db_session() as conn:
        if district_code:
            rows = conn.execute(
                "SELECT * FROM helpline_calls WHERE district_code = ? ORDER BY id DESC",
                (district_code,),
            ).fetchall()
        else:
            rows = conn.execute("SELECT * FROM helpline_calls ORDER BY id DESC").fetchall()
        return {"calls": [dict(r) for r in rows]}


@app.patch("/api/helpline/calls/{call_id}")
def update_helpline_call(
    call_id: int,
    payload: HelplineCallStatusUpdate,
    request: Request,
    official: Dict[str, Any] = Depends(require_departments("District Authority", "Rescue / NDRF-SDRF")),
):
    with db_session() as conn:
        existing = conn.execute("SELECT * FROM helpline_calls WHERE id = ?", (call_id,)).fetchone()
        if not existing:
            raise HTTPException(status_code=404, detail="Phone call record not found.")
        conn.execute("UPDATE helpline_calls SET status = ? WHERE id = ?", (payload.status, call_id))
        row = conn.execute("SELECT * FROM helpline_calls WHERE id = ?", (call_id,)).fetchone()
    log_audit(official, "UPDATE_CALL_STATUS", "HelplineCall", f"Marked {existing['call_code']} as {payload.status}", existing["call_code"], _client_ip(request))
    return {"call": dict(row)}


# ---------------- ALL REGISTERED FAMILIES ----------------

@app.get("/api/households")
def list_households(
    state_code: Optional[str] = None,
    district_code: Optional[str] = None,
    mandal_code: Optional[str] = None,
    village_code: Optional[str] = None,
    status: Optional[str] = None,
    search: Optional[str] = None,
    official: Dict[str, Any] = Depends(require_official),
):
    with db_session() as conn:
        query = "SELECT * FROM households WHERE 1=1"
        params: List[Any] = []
        if state_code:
            query += " AND state_code = ?"
            params.append(state_code)
        if district_code:
            query += " AND district_code = ?"
            params.append(district_code)
        if mandal_code:
            query += " AND mandal_code = ?"
            params.append(mandal_code)
        if village_code:
            query += " AND village_code = ?"
            params.append(village_code)
        if status and status != "All":
            query += " AND response_status = ?"
            params.append(status)
        if search:
            like = f"%{search.strip()}%"
            query += " AND (head_name LIKE ? OR household_code LIKE ? OR village_name LIKE ? OR mandal_name LIKE ? OR district_name LIKE ? OR house_address LIKE ? OR address LIKE ?)"
            params.extend([like, like, like, like, like, like, like])
        query += " ORDER BY id ASC"
        rows = conn.execute(query, params).fetchall()
        return {"households": [_format_household(r) for r in rows]}


@app.post("/api/households")
def create_household(
    payload: HouseholdCreate,
    request: Request,
    official: Dict[str, Any] = Depends(require_departments("District Authority", "Rescue / NDRF-SDRF")),
):
    addr = _hydrate_admin(
        payload.state_code, payload.state_name,
        payload.district_code, payload.district_name,
        payload.mandal_code, payload.mandal_name,
        payload.village_code, payload.village_name,
    )
    if not addr["district_name"] or not addr["mandal_name"]:
        raise HTTPException(status_code=400, detail="Please choose a valid District and Mandal from the official list.")
    house_addr = (payload.house_address or payload.address).strip()
    if not house_addr:
        raise HTTPException(status_code=400, detail="Please type the family's house number, street, or nearby landmark.")

    coords = get_district_approx_coords(addr["district_name"])
    lat = payload.lat or coords["lat"]
    lng = payload.lng or coords["lng"]
    now = _now_str()

    with db_session() as conn:
        code = _next_code(conn, "households", "household_code", "HH-", 100)
        cur = conn.execute(
            """
            INSERT INTO households (
                household_code, head_name, age, address, village, area,
                state_code, state_name, district_code, district_name,
                mandal_code, mandal_name, village_code, village_name, house_address,
                phone, members_count, vulnerability_indicators, location_risk,
                response_status, assistance_need, lat, lng, notes, last_updated
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            """,
            (
                code, payload.head_name, payload.age, house_addr,
                addr["village_name"] or addr["mandal_name"], addr["district_name"],
                addr["state_code"], addr["state_name"], addr["district_code"], addr["district_name"],
                addr["mandal_code"], addr["mandal_name"], addr["village_code"], addr["village_name"], house_addr,
                payload.phone, payload.members_count, json.dumps(payload.vulnerability_indicators),
                payload.location_risk, payload.response_status, payload.assistance_need,
                lat, lng, payload.notes, now,
            ),
        )
        row = conn.execute("SELECT * FROM households WHERE id = ?", (cur.lastrowid,)).fetchone()
    log_audit(official, "ADD_FAMILY", "Family", f"Added {payload.head_name} in {addr['district_name']}", code, _client_ip(request))
    return {"household": _format_household(row)}


@app.put("/api/households/{household_id}")
def update_household(
    household_id: int,
    payload: HouseholdUpdate,
    request: Request,
    official: Dict[str, Any] = Depends(require_departments("District Authority", "Rescue / NDRF-SDRF")),
):
    with db_session() as conn:
        existing = conn.execute("SELECT * FROM households WHERE id = ?", (household_id,)).fetchone()
        if not existing:
            raise HTTPException(status_code=404, detail="Family record not found.")
        updates = payload.model_dump(exclude_unset=True)
        if any(k in updates for k in ("state_code", "district_code", "mandal_code", "village_code")):
            addr = _hydrate_admin(
                updates.get("state_code", existing["state_code"]),
                updates.get("state_name", existing["state_name"]),
                updates.get("district_code", existing["district_code"]),
                updates.get("district_name", existing["district_name"]),
                updates.get("mandal_code", existing["mandal_code"]),
                updates.get("mandal_name", existing["mandal_name"]),
                updates.get("village_code", existing["village_code"]),
                updates.get("village_name", existing["village_name"]),
            )
            updates.update(addr)
            updates["village"] = addr["village_name"] or addr["mandal_name"]
            updates["area"] = addr["district_name"]
            coords = get_district_approx_coords(addr["district_name"])
            updates["lat"] = coords["lat"]
            updates["lng"] = coords["lng"]
        if "house_address" in updates and updates["house_address"] is not None:
            updates["address"] = updates["house_address"]
        if "vulnerability_indicators" in updates and updates["vulnerability_indicators"] is not None:
            updates["vulnerability_indicators"] = json.dumps(updates["vulnerability_indicators"])
        if not updates:
            return {"household": _format_household(existing)}
        updates["last_updated"] = _now_str()
        set_clause = ", ".join(f"{k} = ?" for k in updates.keys())
        conn.execute(f"UPDATE households SET {set_clause} WHERE id = ?", (*updates.values(), household_id))
        row = conn.execute("SELECT * FROM households WHERE id = ?", (household_id,)).fetchone()
    log_audit(official, "UPDATE_FAMILY", "Family", f"Updated family {existing['household_code']} ({existing['head_name']})", existing["household_code"], _client_ip(request))
    return {"household": _format_household(row)}


@app.delete("/api/households/{household_id}")
def delete_household(
    household_id: int,
    request: Request,
    official: Dict[str, Any] = Depends(require_departments("District Authority")),
):
    with db_session() as conn:
        existing = conn.execute("SELECT * FROM households WHERE id = ?", (household_id,)).fetchone()
        if not existing:
            raise HTTPException(status_code=404, detail="Family record not found.")
        conn.execute("DELETE FROM households WHERE id = ?", (household_id,))
    log_audit(official, "DELETE_FAMILY", "Family", f"Removed family {existing['household_code']} ({existing['head_name']})", existing["household_code"], _client_ip(request))
    return {"deleted": True, "household_code": existing["household_code"]}


@app.get("/api/households/{household_id}/history")
def get_household_history(household_id: int, official: Dict[str, Any] = Depends(require_official)):
    with db_session() as conn:
        hh = conn.execute("SELECT * FROM households WHERE id = ?", (household_id,)).fetchone()
        if not hh:
            raise HTTPException(status_code=404, detail="Family record not found.")
        history = [
            dict(r)
            for r in conn.execute(
                """
                SELECT hr.*, da.title as alert_title, da.alert_code
                FROM household_responses hr
                LEFT JOIN disaster_alerts da ON hr.alert_id = da.id
                WHERE hr.household_id = ?
                ORDER BY hr.id DESC
                """,
                (household_id,),
            ).fetchall()
        ]
        tasks = [
            dict(r)
            for r in conn.execute(
                """
                SELECT vt.*, v.name as volunteer_name
                FROM volunteer_tasks vt
                LEFT JOIN volunteers v ON vt.assigned_volunteer_id = v.id
                WHERE vt.household_id = ?
                ORDER BY vt.id DESC
                """,
                (household_id,),
            ).fetchall()
        ]
        return {"household": _format_household(hh), "history": history, "tasks": tasks}


@app.post("/api/households/{household_id}/respond")
def record_household_response(
    household_id: int,
    payload: HouseholdResponseInput,
    request: Request,
    official: Dict[str, Any] = Depends(require_departments("District Authority", "Rescue / NDRF-SDRF")),
):
    now = _now_str()
    with db_session() as conn:
        hh = conn.execute("SELECT * FROM households WHERE id = ?", (household_id,)).fetchone()
        if not hh:
            raise HTTPException(status_code=404, detail="Family record not found.")
        need = payload.message if payload.status == "Assistance Required" else ""
        conn.execute(
            "UPDATE households SET response_status = ?, assistance_need = ?, last_updated = ? WHERE id = ?",
            (payload.status, need, now, household_id),
        )
        conn.execute(
            """
            INSERT INTO household_responses (
                household_id, alert_id, status, response_channel, message, updated_by, created_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?)
            """,
            (
                household_id, payload.alert_id, payload.status, payload.response_channel,
                payload.message or "Updated by officer.", official["full_name"], now,
            ),
        )
        updated = conn.execute("SELECT * FROM households WHERE id = ?", (household_id,)).fetchone()
    log_audit(official, "UPDATE_SAFETY", "Family", f"Set {hh['household_code']} safety to {payload.status}", hh["household_code"], _client_ip(request))
    return {"household": _format_household(updated)}


# ---------------- WARNINGS, APPROVAL, ALL-CLEAR & CAP 1.2 XML ----------------

VALID_TRANSITIONS = {
    "Draft": "Authority Review",
    "Authority Review": "Approved",
    "Approved": "Published",
}


@app.get("/api/alerts")
def list_alerts(
    district_code: Optional[str] = None,
    status: Optional[str] = None,
    disaster_type: Optional[str] = None,
    official: Dict[str, Any] = Depends(require_official),
):
    with db_session() as conn:
        query = "SELECT * FROM disaster_alerts WHERE 1=1"
        params: List[Any] = []
        if district_code:
            query += " AND (district_code = ? OR district_code = '')"
            params.append(district_code)
        if status and status != "All":
            query += " AND status = ?"
            params.append(status)
        if disaster_type and disaster_type != "All":
            query += " AND disaster_type = ?"
            params.append(disaster_type)
        query += " ORDER BY id DESC"
        rows = conn.execute(query, params).fetchall()
        logs = [dict(r) for r in conn.execute("SELECT * FROM notification_logs ORDER BY id DESC LIMIT 30").fetchall()]
        return {"alerts": [dict(r) for r in rows], "notification_logs": logs}


@app.post("/api/alerts")
def create_alert(
    payload: AlertCreate,
    request: Request,
    official: Dict[str, Any] = Depends(require_departments("IMD / Weather", "District Authority")),
):
    addr = _hydrate_admin(
        payload.state_code, payload.state_name,
        payload.district_code, payload.district_name,
        payload.mandal_code, payload.mandal_name,
        payload.village_code, payload.village_name,
    )
    area_label = addr["district_name"] or payload.area or "All Districts"
    village_label = addr["village_name"] or payload.village or "All Villages"
    now_dt = datetime.now()
    valid_until = (now_dt + timedelta(hours=payload.validity_hours)).strftime("%Y-%m-%d %H:%M:%S")
    now = now_dt.strftime("%Y-%m-%d %H:%M:%S")
    author = f"{official['full_name']} ({official['department']})"

    with db_session() as conn:
        code = _next_code(conn, "disaster_alerts", "alert_code", "ALT-", 200)
        cur = conn.execute(
            """
            INSERT INTO disaster_alerts (
                alert_code, title, disaster_type, severity, area, village,
                state_code, state_name, district_code, district_name,
                mandal_code, mandal_name, village_code, village_name,
                description, emergency_instructions, validity_hours, valid_until,
                status, created_by, created_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'Draft', ?, ?)
            """,
            (
                code, payload.title, payload.disaster_type, payload.severity, area_label, village_label,
                addr["state_code"], addr["state_name"], addr["district_code"], addr["district_name"],
                addr["mandal_code"], addr["mandal_name"], addr["village_code"], addr["village_name"],
                payload.description, payload.emergency_instructions, payload.validity_hours, valid_until, author, now,
            ),
        )
        row = conn.execute("SELECT * FROM disaster_alerts WHERE id = ?", (cur.lastrowid,)).fetchone()
    log_audit(official, "DRAFT_WARNING", "Warning", f"Drafted {code}: {payload.title}", code, _client_ip(request))
    return {"alert": dict(row)}


@app.put("/api/alerts/{alert_id}")
def update_draft_alert(
    alert_id: int,
    payload: AlertUpdate,
    request: Request,
    official: Dict[str, Any] = Depends(require_departments("IMD / Weather", "District Authority")),
):
    with db_session() as conn:
        existing = conn.execute("SELECT * FROM disaster_alerts WHERE id = ?", (alert_id,)).fetchone()
        if not existing:
            raise HTTPException(status_code=404, detail="Warning not found.")
        if existing["status"] not in ("Draft", "Authority Review"):
            raise HTTPException(status_code=400, detail="Only draft warnings can be edited. For live warnings, cancel and send a new update.")
        updates = payload.model_dump(exclude_unset=True)
        if not updates:
            return {"alert": dict(existing)}
        if "validity_hours" in updates and updates["validity_hours"]:
            updates["valid_until"] = (datetime.now() + timedelta(hours=updates["validity_hours"])).strftime("%Y-%m-%d %H:%M:%S")
        set_clause = ", ".join(f"{k} = ?" for k in updates.keys())
        conn.execute(f"UPDATE disaster_alerts SET {set_clause} WHERE id = ?", (*updates.values(), alert_id))
        row = conn.execute("SELECT * FROM disaster_alerts WHERE id = ?", (alert_id,)).fetchone()
    log_audit(official, "EDIT_WARNING", "Warning", f"Edited draft warning {existing['alert_code']}", existing["alert_code"], _client_ip(request))
    return {"alert": dict(row)}


@app.get("/api/alerts/{alert_id}/cap.xml")
def export_single_cap_xml(alert_id: int, official: Dict[str, Any] = Depends(require_official)):
    with db_session() as conn:
        row = conn.execute("SELECT * FROM disaster_alerts WHERE id = ?", (alert_id,)).fetchone()
    if not row:
        raise HTTPException(status_code=404, detail="Warning not found.")
    xml_body = build_cap_alert_xml(dict(row))
    return Response(
        content=xml_body,
        media_type="application/cap+xml; charset=utf-8",
        headers={"Content-Disposition": f'attachment; filename="{row["alert_code"]}-cap12.xml"'},
    )


@app.post("/api/alerts/{alert_id}/transition")
def transition_alert(
    alert_id: int,
    payload: AlertTransition,
    request: Request,
    official: Dict[str, Any] = Depends(require_departments("IMD / Weather", "District Authority")),
):
    now = _now_str()
    actor = f"{official['full_name']} ({official['department']})"

    # Strict RBAC: IMD may send Draft -> Authority Review; ONLY District Authority may Approve, Publish, or Cancel.
    if payload.target_status in ("Approved", "Published", "Cancelled") and official["department"] != "District Authority":
        raise HTTPException(
            status_code=403,
            detail="Only District Authority officers can approve, send live, or cancel an official warning.",
        )

    cancelled_result = None
    with db_session() as conn:
        alert = conn.execute("SELECT * FROM disaster_alerts WHERE id = ?", (alert_id,)).fetchone()
        if not alert:
            raise HTTPException(status_code=404, detail="Warning not found.")

        # Handle All-Clear / Cancel Warning
        if payload.target_status == "Cancelled":
            if alert["status"] != "Published":
                raise HTTPException(status_code=400, detail="Only live warnings can be cancelled with an All Clear notice.")
            reason = payload.cancel_reason.strip() or "Danger has passed — All Clear announced by District Authority."
            conn.execute(
                "UPDATE disaster_alerts SET status = 'Cancelled', cancelled_at = ?, cancel_reason = ? WHERE id = ?",
                (now, reason, alert_id),
            )
            scope_label = alert["village_name"] or alert["mandal_name"] or alert["district_name"] or "Telangana"
            conn.execute(
                """
                INSERT INTO notification_logs (
                    alert_id, channel, recipient_summary, area, status, message, created_at
                ) VALUES (?, 'All Clear Notice', ?, ?, 'Simulated Sent', ?, ?)
                """,
                (alert_id, f"Families in {scope_label}", scope_label, f"ALL CLEAR ({alert['alert_code']}): {reason}", now),
            )
            updated = conn.execute("SELECT * FROM disaster_alerts WHERE id = ?", (alert_id,)).fetchone()
            cancelled_result = (dict(updated), alert["alert_code"], reason)
        else:
            expected_next = VALID_TRANSITIONS.get(alert["status"])
            if expected_next != payload.target_status:
                raise HTTPException(
                    status_code=400,
                    detail="This warning must move step by step: Written -> Senior Officer Review -> Approved -> Sent Live.",
                )

            reviewed_by = alert["reviewed_by"]
            approved_by = alert["approved_by"]
            published_at = alert["published_at"]
            if payload.target_status == "Authority Review":
                reviewed_by = actor
            elif payload.target_status == "Approved":
                approved_by = actor
            elif payload.target_status == "Published":
                if not approved_by:
                    approved_by = actor
                published_at = now

            conn.execute(
                "UPDATE disaster_alerts SET status = ?, reviewed_by = ?, approved_by = ?, published_at = ? WHERE id = ?",
                (payload.target_status, reviewed_by, approved_by, published_at, alert_id),
            )

            if payload.target_status == "Published":
                if alert["village_code"]:
                    hh_rows = conn.execute("SELECT * FROM households WHERE village_code = ?", (alert["village_code"],)).fetchall()
                elif alert["mandal_code"]:
                    hh_rows = conn.execute("SELECT * FROM households WHERE mandal_code = ?", (alert["mandal_code"],)).fetchall()
                elif alert["district_code"]:
                    hh_rows = conn.execute("SELECT * FROM households WHERE district_code = ?", (alert["district_code"],)).fetchall()
                else:
                    hh_rows = conn.execute("SELECT * FROM households").fetchall()

                hh_count = len(hh_rows)
                vuln_count = 0
                for hh in hh_rows:
                    try:
                        v_list = json.loads(hh["vulnerability_indicators"] or "[]")
                    except Exception:
                        v_list = []
                    if v_list:
                        vuln_count += 1
                    if hh["response_status"] != "Assistance Required":
                        conn.execute(
                            "UPDATE households SET response_status = 'Not Yet Contacted', last_updated = ? WHERE id = ?",
                            (now, hh["id"]),
                        )
                        conn.execute(
                            """
                            INSERT INTO household_responses (
                                household_id, alert_id, status, response_channel, message, updated_by, created_at
                            ) VALUES (?, ?, 'Not Yet Contacted', 'System', ?, ?, ?)
                            """,
                            (hh["id"], alert_id, f"Sent warning {alert['alert_code']}: {alert['title']}", actor, now),
                        )

                scope_label = alert["village_name"] or alert["mandal_name"] or alert["district_name"] or "Telangana"
                for channel, rec in [
                    ("Text Message (SMS)", f"{hh_count} registered families in {scope_label}"),
                    ("Website Alert", f"Live warning shown for {scope_label}"),
                    ("Voice Call (1077)", f"{max(1, vuln_count)} families who may need extra help in {scope_label}"),
                ]:
                    conn.execute(
                        """
                        INSERT INTO notification_logs (
                            alert_id, channel, recipient_summary, area, status, message, created_at
                        ) VALUES (?, ?, ?, ?, 'Simulated Sent', ?, ?)
                        """,
                        (
                            alert_id, channel, rec, scope_label,
                            f"{alert['title']}: {alert['emergency_instructions'][:120]}", now,
                        ),
                    )

            updated = conn.execute("SELECT * FROM disaster_alerts WHERE id = ?", (alert_id,)).fetchone()
    if cancelled_result is not None:
        alert_dict, a_code, reason = cancelled_result
        log_audit(official, "CANCEL_WARNING", "Warning", f"Sent All Clear / cancelled {a_code}: {reason}", a_code, _client_ip(request))
        return {"alert": alert_dict}
    log_audit(official, f"WARNING_{payload.target_status.upper().replace(' ', '_')}", "Warning", f"Moved {alert['alert_code']} to {payload.target_status}", alert["alert_code"], _client_ip(request))
    return {"alert": dict(updated)}


@app.post("/api/alerts/{alert_id}/simulate-no-response")
def simulate_no_response_window(
    alert_id: int,
    request: Request,
    official: Dict[str, Any] = Depends(require_departments("District Authority")),
):
    now = _now_str()
    with db_session() as conn:
        alert = conn.execute("SELECT * FROM disaster_alerts WHERE id = ?", (alert_id,)).fetchone()
        if not alert:
            raise HTTPException(status_code=404, detail="Warning not found.")
        if alert["status"] != "Published":
            raise HTTPException(status_code=400, detail="Send the warning live to families first.")

        if alert["village_code"]:
            pending_hh = conn.execute(
                "SELECT * FROM households WHERE village_code = ? AND response_status = 'Not Yet Contacted'",
                (alert["village_code"],),
            ).fetchall()
        elif alert["mandal_code"]:
            pending_hh = conn.execute(
                "SELECT * FROM households WHERE mandal_code = ? AND response_status = 'Not Yet Contacted'",
                (alert["mandal_code"],),
            ).fetchall()
        elif alert["district_code"]:
            pending_hh = conn.execute(
                "SELECT * FROM households WHERE district_code = ? AND response_status = 'Not Yet Contacted'",
                (alert["district_code"],),
            ).fetchall()
        else:
            pending_hh = conn.execute(
                "SELECT * FROM households WHERE response_status = 'Not Yet Contacted'"
            ).fetchall()

        updated_ids = []
        for hh in pending_hh:
            conn.execute(
                "UPDATE households SET response_status = 'No Response', last_updated = ? WHERE id = ?",
                (now, hh["id"]),
            )
            conn.execute(
                """
                INSERT INTO household_responses (
                    household_id, alert_id, status, response_channel, message, updated_by, created_at
                ) VALUES (?, ?, 'No Response', 'System', ?, 'SURAKSHA Monitor', ?)
                """,
                (hh["id"], alert_id, f"Family has not responded to safety check for {alert['alert_code']}", now),
            )
            updated_ids.append(hh["household_code"])

    log_audit(official, "FLAG_UNCONFIRMED", "Warning", f"Flagged {len(updated_ids)} unconfirmed families for {alert['alert_code']}", alert["alert_code"], _client_ip(request))
    return {
        "marked_no_response": len(updated_ids),
        "household_codes": updated_ids,
        "message": f"Marked {len(updated_ids)} family(ies) whose safety is still unconfirmed.",
    }


# ---------------- REPORTS & PRIORITY ----------------

@app.get("/api/reports")
def list_reports(
    district_code: Optional[str] = None,
    reporter_role: Optional[str] = None,
    official: Dict[str, Any] = Depends(require_official),
):
    with db_session() as conn:
        query = "SELECT * FROM citizen_reports WHERE 1=1"
        params: List[Any] = []
        if district_code:
            query += " AND district_code = ?"
            params.append(district_code)
        if reporter_role:
            query += " AND reporter_role = ?"
            params.append(reporter_role)
        query += " ORDER BY id DESC"
        rows = conn.execute(query, params).fetchall()
        return {"reports": [dict(r) for r in rows]}


@app.patch("/api/reports/{report_id}/verify")
def verify_report(
    report_id: int,
    payload: ReportVerifyInput,
    request: Request,
    official: Dict[str, Any] = Depends(require_official),
):
    with db_session() as conn:
        existing = conn.execute("SELECT * FROM citizen_reports WHERE id = ?", (report_id,)).fetchone()
        if not existing:
            raise HTTPException(status_code=404, detail="Report not found.")
        if payload.officer_analysis_note is not None:
            conn.execute(
                "UPDATE citizen_reports SET verification_status = ?, officer_analysis_note = ? WHERE id = ?",
                (payload.verification_status, payload.officer_analysis_note.strip(), report_id),
            )
        else:
            conn.execute(
                "UPDATE citizen_reports SET verification_status = ? WHERE id = ?",
                (payload.verification_status, report_id),
            )
        row = conn.execute("SELECT * FROM citizen_reports WHERE id = ?", (report_id,)).fetchone()
    log_audit(official, "REVIEW_REPORT", "PublicReport", f"Marked {existing['report_code']} as {payload.verification_status}", existing["report_code"], _client_ip(request))
    return {"report": dict(row)}


@app.post("/api/ai/classify")
def ai_classify_preview(payload: AnalyzeTextInput, official: Dict[str, Any] = Depends(require_official)):
    return classify_report_text(payload.description, payload.village, payload.area)


@app.post("/api/ai/translate")
def ai_translate(payload: TranslateInput, official: Dict[str, Any] = Depends(require_official)):
    res = translate_instructions(payload.text, payload.target_language)
    res["human_reviewed"] = payload.human_reviewed
    return res


@app.get("/api/ai/overview")
def get_ai_intelligence_overview(
    state_code: Optional[str] = None,
    district_code: Optional[str] = None,
    mandal_code: Optional[str] = None,
    village_code: Optional[str] = None,
    official: Dict[str, Any] = Depends(require_official),
):
    with db_session() as conn:
        hh_q = "SELECT * FROM households WHERE 1=1"
        rep_q = "SELECT * FROM citizen_reports WHERE 1=1"
        params_hh: List[Any] = []
        params_rep: List[Any] = []
        for col, val in [
            ("state_code", state_code),
            ("district_code", district_code),
            ("mandal_code", mandal_code),
            ("village_code", village_code),
        ]:
            if val:
                hh_q += f" AND {col} = ?"
                rep_q += f" AND {col} = ?"
                params_hh.append(val)
                params_rep.append(val)

        households = [_format_household(r) for r in conn.execute(hh_q, params_hh).fetchall()]
        reports = [dict(r) for r in conn.execute(rep_q + " ORDER BY id DESC", params_rep).fetchall()]
        alerts = [dict(r) for r in conn.execute("SELECT * FROM disaster_alerts ORDER BY id DESC").fetchall()]
        volunteers = [dict(r) for r in conn.execute("SELECT * FROM volunteers ORDER BY id ASC").fetchall()]
        tasks = [dict(r) for r in conn.execute("SELECT * FROM volunteer_tasks ORDER BY id DESC").fetchall()]

        priorities = []
        for hh in households:
            p = calculate_household_priority(hh, alerts)
            p["house_address"] = hh.get("house_address", hh.get("address", ""))
            p["village_name"] = hh.get("village_name", hh.get("village", ""))
            p["mandal_name"] = hh.get("mandal_name", "")
            p["district_name"] = hh.get("district_name", hh.get("area", ""))
            priorities.append(p)
        priorities.sort(key=lambda p: p["priority_score"], reverse=True)

        dup_map: Dict[str, List[Dict[str, Any]]] = {}
        for r in reports:
            gid = r.get("duplicate_group_id") or ""
            if gid:
                dup_map.setdefault(gid, []).append(r)

        duplicate_groups = [
            {"group_id": gid, "category": items[0]["ai_suggested_category"], "village": items[0]["village"], "count": len(items), "reports": items}
            for gid, items in dup_map.items()
        ]

        insights = generate_ai_insights(households, reports, alerts, volunteers, tasks, priorities)
        return {
            "engine_mode": "External AI" if is_external_ai_configured() else "Rule-Based Triage",
            "classified_reports": reports,
            "duplicate_groups": duplicate_groups,
            "household_priorities": priorities,
            "insights": insights,
        }


# ---------------- RESCUE WORKERS, VISITS & SAFE SHELTERS ----------------

@app.get("/api/volunteers")
def list_volunteers(district_code: Optional[str] = None, official: Dict[str, Any] = Depends(require_official)):
    with db_session() as conn:
        query = "SELECT * FROM volunteers WHERE is_active = 1"
        params: List[Any] = []
        if district_code:
            query += " AND district_code = ?"
            params.append(district_code)
        query += " ORDER BY id ASC"
        vols = [dict(r) for r in conn.execute(query, params).fetchall()]
        tasks = [dict(r) for r in conn.execute("SELECT * FROM volunteer_tasks").fetchall()]
        reports = [dict(r) for r in conn.execute("SELECT * FROM citizen_reports WHERE reporter_role = 'Volunteer' OR volunteer_id IS NOT NULL").fetchall()]
        for v in vols:
            v.pop("pin_hash", None)
            v_tasks = [t for t in tasks if t["assigned_volunteer_id"] == v["id"]]
            v["active_tasks"] = sum(1 for t in v_tasks if t["status"] not in ("Completed", "Escalated"))
            v["completed_tasks"] = sum(1 for t in v_tasks if t["status"] == "Completed")
            v["escalated_tasks"] = sum(1 for t in v_tasks if t["status"] == "Escalated")
            v_reps = [r for r in reports if r.get("volunteer_id") == v["id"] or (r.get("reporter_name") or "").strip().lower() == v["name"].strip().lower()]
            v["reports_submitted"] = len(v_reps)
            v["reports_verified"] = sum(1 for r in v_reps if r["verification_status"] == "Verified")
        return {"volunteers": vols}


@app.post("/api/volunteers")
def create_volunteer(
    payload: VolunteerCreateInput,
    request: Request,
    official: Dict[str, Any] = Depends(require_departments("District Authority", "Rescue / NDRF-SDRF")),
):
    addr = _hydrate_admin(
        payload.state_code, payload.state_name,
        payload.district_code, payload.district_name,
        payload.mandal_code, payload.mandal_name,
    )
    coords = get_district_approx_coords(addr["district_name"])
    ver_status = "Verified" if official["department"] == "District Authority" else "Pending"
    pin = (payload.login_pin or "1234").strip()
    with db_session() as conn:
        code = _next_code(conn, "volunteers", "volunteer_code", "VOL-", 0, pad=2)
        cur = conn.execute(
            """
            INSERT INTO volunteers (
                volunteer_code, name, phone, assigned_area, village,
                state_code, state_name, district_code, district_name, mandal_code, mandal_name,
                availability, verification_status, skills, lat, lng, pin_hash, is_active
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'Available', ?, ?, ?, ?, ?, 1)
            """,
            (
                code, payload.name.strip(), payload.phone.strip(), addr["district_name"],
                addr["mandal_name"] or addr["district_name"],
                addr["state_code"], addr["state_name"], addr["district_code"], addr["district_name"],
                addr["mandal_code"], addr["mandal_name"], ver_status, payload.skills.strip(),
                coords["lat"], coords["lng"], hash_password(pin),
            ),
        )
        row = conn.execute("SELECT * FROM volunteers WHERE id = ?", (cur.lastrowid,)).fetchone()
    v_out = dict(row)
    v_out.pop("pin_hash", None)
    log_audit(official, "ADD_WORKER", "RescueWorker", f"Added local volunteer {payload.name} ({code}, {ver_status})", code, _client_ip(request))
    return {"volunteer": v_out, "login_id": code, "initial_pin": pin}


@app.patch("/api/volunteers/{volunteer_id}")
def update_volunteer(
    volunteer_id: int,
    payload: VolunteerUpdateInput,
    request: Request,
    official: Dict[str, Any] = Depends(require_departments("District Authority", "Rescue / NDRF-SDRF")),
):
    if payload.verification_status is not None and official["department"] != "District Authority":
        raise HTTPException(
            status_code=403,
            detail="Only District Authority officers can verify or un-verify rescue workers.",
        )
    with db_session() as conn:
        existing = conn.execute("SELECT * FROM volunteers WHERE id = ?", (volunteer_id,)).fetchone()
        if not existing:
            raise HTTPException(status_code=404, detail="Volunteer not found.")
        updates = payload.model_dump(exclude_unset=True)
        if not updates:
            d = dict(existing)
            d.pop("pin_hash", None)
            return {"volunteer": d}
        set_clause = ", ".join(f"{k} = ?" for k in updates.keys())
        conn.execute(f"UPDATE volunteers SET {set_clause} WHERE id = ?", (*updates.values(), volunteer_id))
        row = conn.execute("SELECT * FROM volunteers WHERE id = ?", (volunteer_id,)).fetchone()
    d = dict(row)
    d.pop("pin_hash", None)
    log_audit(official, "UPDATE_WORKER", "RescueWorker", f"Updated {existing['name']} ({', '.join(updates.keys())})", existing["volunteer_code"], _client_ip(request))
    return {"volunteer": d}


@app.post("/api/volunteers/{volunteer_id}/reset-pin")
def reset_volunteer_pin(
    volunteer_id: int,
    payload: VolunteerPinResetInput,
    request: Request,
    official: Dict[str, Any] = Depends(require_departments("District Authority", "Rescue / NDRF-SDRF")),
):
    with db_session() as conn:
        existing = conn.execute("SELECT * FROM volunteers WHERE id = ?", (volunteer_id,)).fetchone()
        if not existing:
            raise HTTPException(status_code=404, detail="Volunteer not found.")
        conn.execute(
            "UPDATE volunteers SET pin_hash = ? WHERE id = ?",
            (hash_password(payload.new_pin.strip()), volunteer_id),
        )
    delete_sessions_for_volunteer(volunteer_id)
    log_audit(official, "RESET_VOLUNTEER_PIN", "RescueWorker", f"Reset login PIN for {existing['name']}", existing["volunteer_code"], _client_ip(request))
    return {"updated": True, "volunteer_code": existing["volunteer_code"]}


@app.delete("/api/volunteers/{volunteer_id}")
def delete_volunteer(
    volunteer_id: int,
    request: Request,
    official: Dict[str, Any] = Depends(require_departments("District Authority", "Rescue / NDRF-SDRF")),
):
    with db_session() as conn:
        existing = conn.execute("SELECT * FROM volunteers WHERE id = ?", (volunteer_id,)).fetchone()
        if not existing:
            raise HTTPException(status_code=404, detail="Volunteer not found.")
        conn.execute(
            "UPDATE volunteer_tasks SET assigned_volunteer_id = NULL, status = 'Pending', updated_at = ? WHERE assigned_volunteer_id = ? AND status NOT IN ('Completed', 'Escalated')",
            (_now_str(), volunteer_id),
        )
        conn.execute("DELETE FROM volunteer_sessions WHERE volunteer_id = ?", (volunteer_id,))
        conn.execute("DELETE FROM volunteers WHERE id = ?", (volunteer_id,))
    log_audit(official, "REMOVE_WORKER", "RescueWorker", f"Removed volunteer {existing['name']} ({existing['volunteer_code']})", existing["volunteer_code"], _client_ip(request))
    return {"deleted": True, "volunteer_code": existing["volunteer_code"]}


@app.get("/api/volunteers/{volunteer_id}/analysis")
def get_volunteer_analysis(
    volunteer_id: int,
    official: Dict[str, Any] = Depends(require_official),
):
    with db_session() as conn:
        v = conn.execute("SELECT * FROM volunteers WHERE id = ?", (volunteer_id,)).fetchone()
        if not v:
            raise HTTPException(status_code=404, detail="Volunteer not found.")
        v_dict = dict(v)
        v_dict.pop("pin_hash", None)

        tasks = [
            _format_task_row(r)
            for r in conn.execute(
                "SELECT * FROM volunteer_tasks WHERE assigned_volunteer_id = ? ORDER BY id DESC",
                (volunteer_id,),
            ).fetchall()
        ]
        reports = [
            dict(r)
            for r in conn.execute(
                """
                SELECT * FROM citizen_reports
                WHERE volunteer_id = ? OR (reporter_role = 'Volunteer' AND LOWER(reporter_name) = LOWER(?))
                ORDER BY id DESC
                """,
                (volunteer_id, v["name"]),
            ).fetchall()
        ]
    verified_reps = sum(1 for r in reports if r["verification_status"] == "Verified")
    dismissed_reps = sum(1 for r in reports if r["verification_status"] == "Dismissed")
    pending_reps = sum(1 for r in reports if r["verification_status"] == "Pending")
    accuracy_pct = round((verified_reps / (verified_reps + dismissed_reps)) * 100) if (verified_reps + dismissed_reps) > 0 else None

    return {
        "volunteer": v_dict,
        "summary": {
            "total_tasks": len(tasks),
            "active_tasks": sum(1 for t in tasks if t["status"] not in ("Completed", "Escalated")),
            "completed_tasks": sum(1 for t in tasks if t["status"] == "Completed"),
            "escalated_tasks": sum(1 for t in tasks if t["status"] == "Escalated"),
            "reports_submitted": len(reports),
            "reports_verified": verified_reps,
            "reports_dismissed": dismissed_reps,
            "reports_pending": pending_reps,
            "verified_accuracy_pct": accuracy_pct,
        },
        "tasks": tasks,
        "reports": reports,
    }


@app.get("/api/tasks")
def list_tasks(
    district_code: Optional[str] = None,
    status: Optional[str] = None,
    official: Dict[str, Any] = Depends(require_official),
):
    with db_session() as conn:
        query = """
            SELECT vt.*, v.name as volunteer_name, v.volunteer_code, v.verification_status as volunteer_verified,
                   h.head_name as household_name, h.household_code, h.response_status as household_status,
                   h.district_code as household_district_code
            FROM volunteer_tasks vt
            LEFT JOIN volunteers v ON vt.assigned_volunteer_id = v.id
            LEFT JOIN households h ON vt.household_id = h.id
            WHERE 1=1
        """
        params: List[Any] = []
        if district_code:
            query += " AND (h.district_code = ? OR LOWER(vt.area) IN (SELECT LOWER(district_name) FROM lgd_districts WHERE district_code = ?))"
            params.extend([district_code, district_code])
        if status and status != "All":
            query += " AND vt.status = ?"
            params.append(status)
        query += " ORDER BY vt.id DESC"
        rows = conn.execute(query, params).fetchall()
        return {"tasks": [_format_task_row(r) for r in rows]}


@app.post("/api/tasks")
def create_task(
    payload: VolunteerTaskCreate,
    request: Request,
    official: Dict[str, Any] = Depends(require_departments("District Authority", "Rescue / NDRF-SDRF")),
):
    now = _now_str()
    with db_session() as conn:
        vol_name = ""
        if payload.assigned_volunteer_id:
            vol = conn.execute("SELECT * FROM volunteers WHERE id = ?", (payload.assigned_volunteer_id,)).fetchone()
            if not vol or vol["verification_status"] != "Verified":
                raise HTTPException(status_code=400, detail="Only verified volunteers can be assigned.")
            vol_name = vol["name"]

        code = _next_code(conn, "volunteer_tasks", "task_code", "TSK-", 400)
        tl = _append_timeline(
            "[]",
            "Pending",
            official["full_name"],
            f"Assigned to {vol_name}" if vol_name else "Task created (unassigned)",
            now,
        )
        cur = conn.execute(
            """
            INSERT INTO volunteer_tasks (
                task_code, household_id, report_id, alert_id, title, location, area,
                assistance_description, priority, assigned_volunteer_id, status,
                follow_up_notes, issue_outcome, timeline_json, created_at, updated_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'Pending', '', '', ?, ?, ?)
            """,
            (
                code, payload.household_id, payload.report_id, payload.alert_id,
                payload.title, payload.location, payload.area, payload.assistance_description,
                payload.priority, payload.assigned_volunteer_id, tl, now, now,
            ),
        )
        if payload.report_id and payload.assigned_volunteer_id:
            conn.execute(
                "UPDATE citizen_reports SET assigned_volunteer_id = ? WHERE id = ?",
                (payload.assigned_volunteer_id, payload.report_id),
            )
        row = conn.execute(
            """
            SELECT vt.*, v.name as volunteer_name, h.head_name as household_name, h.household_code
            FROM volunteer_tasks vt
            LEFT JOIN volunteers v ON vt.assigned_volunteer_id = v.id
            LEFT JOIN households h ON vt.household_id = h.id
            WHERE vt.id = ?
            """,
            (cur.lastrowid,),
        ).fetchone()
    log_audit(official, "ASSIGN_RESCUE", "RescueVisit", f"Created {code}: {payload.title}", code, _client_ip(request))
    return {"task": _format_task_row(row)}


@app.patch("/api/tasks/{task_id}")
def update_task(
    task_id: int,
    payload: VolunteerTaskUpdate,
    request: Request,
    official: Dict[str, Any] = Depends(require_departments("District Authority", "Rescue / NDRF-SDRF")),
):
    now = _now_str()
    with db_session() as conn:
        existing = conn.execute("SELECT * FROM volunteer_tasks WHERE id = ?", (task_id,)).fetchone()
        if not existing:
            raise HTTPException(status_code=404, detail="Visit record not found.")

        new_status = payload.status or existing["status"]
        new_vol_id = payload.assigned_volunteer_id if payload.assigned_volunteer_id is not None else existing["assigned_volunteer_id"]
        new_notes = payload.follow_up_notes if payload.follow_up_notes is not None else existing["follow_up_notes"]
        new_outcome = payload.issue_outcome if payload.issue_outcome is not None else (existing["issue_outcome"] or "")

        en_route_at = existing["en_route_at"] or (now if new_status == "On the Way" else "")
        reached_at = existing["reached_at"] or (now if new_status in ("Reached", "In Progress") else "")
        completed_at = now if new_status in ("Completed", "Escalated") else (existing["completed_at"] or "")
        tl = _append_timeline(
            existing["timeline_json"] or "[]",
            new_status,
            official["full_name"],
            new_notes or new_outcome or f"Status updated to {new_status}",
            now,
        )

        conn.execute(
            """
            UPDATE volunteer_tasks
            SET status = ?, assigned_volunteer_id = ?, follow_up_notes = ?, issue_outcome = ?,
                en_route_at = ?, reached_at = ?, completed_at = ?, timeline_json = ?, updated_at = ?
            WHERE id = ?
            """,
            (new_status, new_vol_id, new_notes, new_outcome, en_route_at, reached_at, completed_at, tl, now, task_id),
        )

        if new_vol_id is not None:
            if new_status in ("Accepted", "On the Way", "Reached", "In Progress"):
                conn.execute("UPDATE volunteers SET availability = 'On Task' WHERE id = ?", (new_vol_id,))
            elif new_status in ("Completed", "Escalated"):
                other_active = conn.execute(
                    "SELECT COUNT(*) FROM volunteer_tasks WHERE assigned_volunteer_id = ? AND status IN ('Accepted', 'On the Way', 'Reached', 'In Progress') AND id != ?",
                    (new_vol_id, task_id),
                ).fetchone()[0]
                if other_active == 0:
                    conn.execute("UPDATE volunteers SET availability = 'Available' WHERE id = ?", (new_vol_id,))

        if existing["household_id"] and payload.household_status_update:
            hh_id = existing["household_id"]
            need = new_notes if payload.household_status_update == "Assistance Required" else ""
            conn.execute(
                "UPDATE households SET response_status = ?, assistance_need = ?, last_updated = ? WHERE id = ?",
                (payload.household_status_update, need, now, hh_id),
            )
            conn.execute(
                """
                INSERT INTO household_responses (
                    household_id, alert_id, status, response_channel, message, updated_by, created_at
                ) VALUES (?, ?, ?, 'Rescue Team Visit', ?, ?, ?)
                """,
                (hh_id, existing["alert_id"], payload.household_status_update, new_notes or "Updated after rescue team visit.", official["full_name"], now),
            )

        row = conn.execute(
            """
            SELECT vt.*, v.name as volunteer_name, h.head_name as household_name, h.household_code, h.response_status as household_status
            FROM volunteer_tasks vt
            LEFT JOIN volunteers v ON vt.assigned_volunteer_id = v.id
            LEFT JOIN households h ON vt.household_id = h.id
            WHERE vt.id = ?
            """,
            (task_id,),
        ).fetchone()
    log_audit(official, "UPDATE_VISIT", "RescueVisit", f"Updated {existing['task_code']} to {new_status}", existing["task_code"], _client_ip(request))
    return {"task": _format_task_row(row)}


# ---------------- DEDICATED LOCAL VOLUNTEER PORTAL APIs ----------------

@app.post("/api/volunteer-auth/login")
def volunteer_login(payload: VolunteerLoginInput, request: Request):
    ip = _client_ip(request)
    ident = payload.identifier.strip()
    check_rate_limit(f"vollogin:{ip}:{ident.lower()}", max_requests=12, window_seconds=300)
    digits = "".join(ch for ch in ident if ch.isdigit())

    with db_session() as conn:
        row = conn.execute(
            "SELECT * FROM volunteers WHERE is_active = 1 AND UPPER(volunteer_code) = ?",
            (ident.upper(),),
        ).fetchone()
        if not row and len(digits) >= 6:
            row = conn.execute(
                "SELECT * FROM volunteers WHERE is_active = 1 AND REPLACE(REPLACE(REPLACE(phone, '-', ''), ' ', ''), '+', '') LIKE ?",
                (f"%{digits[-10:]}",),
            ).fetchone()

    if not row or not row["pin_hash"] or not verify_password(payload.pin.strip(), row["pin_hash"]):
        raise HTTPException(
            status_code=401,
            detail="Volunteer ID / phone number or PIN is incorrect. Ask your District Officer if you need a PIN reset.",
        )
    sess = create_volunteer_session(row["id"])
    v_out = dict(row)
    v_out.pop("pin_hash", None)
    return {"token": sess["token"], "expires_at": sess["expires_at"], "volunteer": v_out}


@app.post("/api/volunteer-auth/logout")
def volunteer_logout(authorization: Optional[str] = Header(default=None)):
    tok = _extract_bearer(authorization)
    if tok:
        delete_volunteer_session(tok)
    return {"status": "logged_out"}


@app.get("/api/volunteer-portal/me")
def volunteer_portal_me(volunteer: Dict[str, Any] = Depends(require_volunteer)):
    with db_session() as conn:
        tasks = [
            _format_task_row(r)
            for r in conn.execute(
                """
                SELECT vt.*, h.head_name as household_name, h.household_code,
                       h.phone as household_phone, h.response_status as household_status
                FROM volunteer_tasks vt
                LEFT JOIN households h ON vt.household_id = h.id
                WHERE vt.assigned_volunteer_id = ?
                ORDER BY CASE WHEN vt.status IN ('Completed', 'Escalated') THEN 1 ELSE 0 END, vt.id DESC
                """,
                (volunteer["id"],),
            ).fetchall()
        ]
        reports = [
            dict(r)
            for r in conn.execute(
                """
                SELECT * FROM citizen_reports
                WHERE volunteer_id = ? OR (reporter_role = 'Volunteer' AND LOWER(reporter_name) = LOWER(?))
                ORDER BY id DESC
                """,
                (volunteer["id"], volunteer["name"]),
            ).fetchall()
        ]
        shelters = [
            dict(r)
            for r in conn.execute(
                "SELECT id, name, kind, district_code, district_name, mandal_name, village_name, capacity, occupied, status, description FROM incident_locations WHERE kind IN ('Shelter', 'Assistance Point') AND status != 'Closed' ORDER BY CASE WHEN district_code = ? THEN 0 ELSE 1 END, id ASC",
                (volunteer["district_code"],),
            ).fetchall()
        ]
    return {
        "volunteer": volunteer,
        "summary": {
            "active_tasks": sum(1 for t in tasks if t["status"] not in ("Completed", "Escalated")),
            "completed_tasks": sum(1 for t in tasks if t["status"] == "Completed"),
            "reports_submitted": len(reports),
        },
        "tasks": tasks,
        "reports": reports,
        "shelters": shelters,
    }


@app.patch("/api/volunteer-portal/availability")
def volunteer_update_availability(
    payload: VolunteerAvailabilityInput,
    volunteer: Dict[str, Any] = Depends(require_volunteer),
):
    with db_session() as conn:
        conn.execute(
            "UPDATE volunteers SET availability = ? WHERE id = ?",
            (payload.availability, volunteer["id"]),
        )
        row = conn.execute("SELECT * FROM volunteers WHERE id = ?", (volunteer["id"],)).fetchone()
    v_out = dict(row)
    v_out.pop("pin_hash", None)
    return {"volunteer": v_out}


@app.patch("/api/volunteer-portal/tasks/{task_id}")
def volunteer_update_own_task(
    task_id: int,
    payload: VolunteerTaskUpdate,
    volunteer: Dict[str, Any] = Depends(require_volunteer),
):
    now = _now_str()
    with db_session() as conn:
        existing = conn.execute("SELECT * FROM volunteer_tasks WHERE id = ?", (task_id,)).fetchone()
        if not existing:
            raise HTTPException(status_code=404, detail="Assigned task not found.")
        if existing["assigned_volunteer_id"] != volunteer["id"]:
            raise HTTPException(status_code=403, detail="You can only update tasks assigned to you.")

        new_status = payload.status or existing["status"]
        new_notes = payload.follow_up_notes if payload.follow_up_notes is not None else existing["follow_up_notes"]
        new_outcome = payload.issue_outcome if payload.issue_outcome is not None else (existing["issue_outcome"] or "")
        en_route_at = existing["en_route_at"] or (now if new_status == "On the Way" else "")
        reached_at = existing["reached_at"] or (now if new_status in ("Reached", "In Progress") else "")
        completed_at = now if new_status in ("Completed", "Escalated") else (existing["completed_at"] or "")
        tl = _append_timeline(
            existing["timeline_json"] or "[]",
            new_status,
            f"{volunteer['name']} ({volunteer['volunteer_code']})",
            new_notes or new_outcome or f"Volunteer marked: {new_status}",
            now,
        )

        conn.execute(
            """
            UPDATE volunteer_tasks
            SET status = ?, follow_up_notes = ?, issue_outcome = ?,
                en_route_at = ?, reached_at = ?, completed_at = ?,
                timeline_json = ?, updated_at = ?
            WHERE id = ?
            """,
            (new_status, new_notes, new_outcome, en_route_at, reached_at, completed_at, tl, now, task_id),
        )

        if new_status in ("Accepted", "On the Way", "Reached", "In Progress"):
            conn.execute("UPDATE volunteers SET availability = 'On Task' WHERE id = ?", (volunteer["id"],))
        elif new_status in ("Completed", "Escalated"):
            other_active = conn.execute(
                "SELECT COUNT(*) FROM volunteer_tasks WHERE assigned_volunteer_id = ? AND status IN ('Accepted', 'On the Way', 'Reached', 'In Progress') AND id != ?",
                (volunteer["id"], task_id),
            ).fetchone()[0]
            if other_active == 0:
                conn.execute("UPDATE volunteers SET availability = 'Available' WHERE id = ?", (volunteer["id"],))

        if existing["household_id"] and payload.household_status_update:
            hh_id = existing["household_id"]
            need = new_notes if payload.household_status_update == "Assistance Required" else ""
            conn.execute(
                "UPDATE households SET response_status = ?, assistance_need = ?, last_updated = ? WHERE id = ?",
                (payload.household_status_update, need, now, hh_id),
            )
            conn.execute(
                """
                INSERT INTO household_responses (
                    household_id, alert_id, status, response_channel, message, updated_by, created_at
                ) VALUES (?, ?, ?, 'Volunteer Field Visit', ?, ?, ?)
                """,
                (
                    hh_id, existing["alert_id"], payload.household_status_update,
                    new_notes or f"Updated by volunteer {volunteer['name']}: {new_status}",
                    f"{volunteer['name']} ({volunteer['volunteer_code']})", now,
                ),
            )

        if existing["report_id"] and new_status == "Completed":
            conn.execute(
                "UPDATE citizen_reports SET verification_status = 'Verified' WHERE id = ? AND verification_status = 'Pending'",
                (existing["report_id"],),
            )

        row = conn.execute("SELECT * FROM volunteer_tasks WHERE id = ?", (task_id,)).fetchone()
    return {"task": _format_task_row(row)}


@app.post("/api/volunteer-portal/reports")
def volunteer_submit_field_report(
    payload: VolunteerFieldReportInput,
    request: Request,
    volunteer: Dict[str, Any] = Depends(require_volunteer),
):
    check_rate_limit(f"volrep:{_client_ip(request)}", max_requests=30, window_seconds=60)
    now = _now_str()
    addr = _hydrate_admin(
        payload.state_code or volunteer["state_code"] or "36",
        payload.state_name or volunteer["state_name"] or "Telangana",
        payload.district_code or volunteer["district_code"],
        payload.district_name or volunteer["district_name"],
        payload.mandal_code or volunteer["mandal_code"],
        payload.mandal_name or volunteer["mandal_name"],
        payload.village_code,
        payload.village_name,
    )
    v_display = addr["village_name"] or addr["mandal_name"] or addr["district_name"]
    d_display = addr["district_name"] or "Telangana"
    coords = get_district_approx_coords(d_display)
    ai = classify_report_text(payload.description, v_display, d_display)

    with db_session() as conn:
        code = _next_code(conn, "citizen_reports", "report_code", "REP-", 300)
        cur = conn.execute(
            """
            INSERT INTO citizen_reports (
                report_code, reporter_name, reporter_role, volunteer_id, phone, village, area,
                state_code, state_name, district_code, district_name,
                mandal_code, mandal_name, village_code, village_name, house_address,
                lat, lng, description, reported_category, ai_suggested_category,
                ai_severity, ai_explanation, ai_confidence, is_flagged_incomplete,
                flag_reason, verification_status, created_at
            ) VALUES (?, ?, 'Volunteer', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'Pending', ?)
            """,
            (
                code, volunteer["name"], volunteer["id"], volunteer["phone"], v_display, d_display,
                addr["state_code"], addr["state_name"], addr["district_code"], addr["district_name"],
                addr["mandal_code"], addr["mandal_name"], addr["village_code"], addr["village_name"],
                payload.house_address.strip(), coords["lat"], coords["lng"], payload.description.strip(),
                payload.reported_category, ai["ai_suggested_category"], ai["ai_severity"],
                ai["ai_explanation"], ai["ai_confidence"], ai["is_flagged_incomplete"], ai["flag_reason"], now,
            ),
        )
        recompute_duplicate_groups(conn)
        row = conn.execute("SELECT * FROM citizen_reports WHERE id = ?", (cur.lastrowid,)).fetchone()
    return {"report": dict(row)}


# ---------------- SAFE SHELTERS CRUD ----------------

@app.get("/api/shelters")
def list_shelters(district_code: Optional[str] = None, official: Dict[str, Any] = Depends(require_official)):
    with db_session() as conn:
        query = "SELECT * FROM incident_locations WHERE 1=1"
        params: List[Any] = []
        if district_code:
            query += " AND district_code = ?"
            params.append(district_code)
        query += " ORDER BY kind ASC, district_name ASC, id DESC"
        rows = conn.execute(query, params).fetchall()
        return {"shelters": [dict(r) for r in rows]}


@app.post("/api/shelters")
def create_shelter(
    payload: ShelterCreateInput,
    request: Request,
    official: Dict[str, Any] = Depends(require_departments("District Authority", "Rescue / NDRF-SDRF")),
):
    addr = _hydrate_admin(
        payload.state_code, payload.state_name,
        payload.district_code, payload.district_name,
        payload.mandal_code, payload.mandal_name,
        payload.village_code, payload.village_name,
    )
    coords = get_district_approx_coords(addr["district_name"])
    v_display = addr["village_name"] or addr["mandal_name"] or addr["district_name"]
    with db_session() as conn:
        cur = conn.execute(
            """
            INSERT INTO incident_locations (
                name, kind, disaster_type, severity, lat, lng, area, village,
                state_code, state_name, district_code, district_name,
                mandal_code, mandal_name, village_code, village_name,
                capacity, occupied, status, description
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            """,
            (
                payload.name.strip(), payload.kind, payload.disaster_type, payload.severity,
                coords["lat"], coords["lng"], addr["district_name"], v_display,
                addr["state_code"], addr["state_name"], addr["district_code"], addr["district_name"],
                addr["mandal_code"], addr["mandal_name"], addr["village_code"], addr["village_name"],
                payload.capacity, min(payload.occupied, payload.capacity) if payload.capacity > 0 else 0,
                payload.status, payload.description.strip(),
            ),
        )
        row = conn.execute("SELECT * FROM incident_locations WHERE id = ?", (cur.lastrowid,)).fetchone()
    log_audit(official, "ADD_SHELTER", "Shelter", f"Added {payload.kind}: {payload.name} ({addr['district_name']})", str(cur.lastrowid), _client_ip(request))
    return {"shelter": dict(row)}


@app.patch("/api/shelters/{shelter_id}")
def update_shelter(
    shelter_id: int,
    payload: ShelterUpdateInput,
    request: Request,
    official: Dict[str, Any] = Depends(require_departments("District Authority", "Rescue / NDRF-SDRF")),
):
    with db_session() as conn:
        existing = conn.execute("SELECT * FROM incident_locations WHERE id = ?", (shelter_id,)).fetchone()
        if not existing:
            raise HTTPException(status_code=404, detail="Shelter record not found.")
        updates = payload.model_dump(exclude_unset=True)
        if not updates:
            return {"shelter": dict(existing)}
        cap = updates.get("capacity", existing["capacity"])
        if "occupied" in updates and cap > 0:
            updates["occupied"] = min(updates["occupied"], cap)
            if updates["occupied"] >= cap and "status" not in updates and existing["kind"] != "Incident":
                updates["status"] = "Full"
        set_clause = ", ".join(f"{k} = ?" for k in updates.keys())
        conn.execute(f"UPDATE incident_locations SET {set_clause} WHERE id = ?", (*updates.values(), shelter_id))
        row = conn.execute("SELECT * FROM incident_locations WHERE id = ?", (shelter_id,)).fetchone()
    log_audit(official, "UPDATE_SHELTER", "Shelter", f"Updated {existing['name']}", str(shelter_id), _client_ip(request))
    return {"shelter": dict(row)}


@app.delete("/api/shelters/{shelter_id}")
def delete_shelter(
    shelter_id: int,
    request: Request,
    official: Dict[str, Any] = Depends(require_departments("District Authority")),
):
    with db_session() as conn:
        existing = conn.execute("SELECT * FROM incident_locations WHERE id = ?", (shelter_id,)).fetchone()
        if not existing:
            raise HTTPException(status_code=404, detail="Shelter record not found.")
        conn.execute("DELETE FROM incident_locations WHERE id = ?", (shelter_id,))
    log_audit(official, "DELETE_SHELTER", "Shelter", f"Removed {existing['name']}", str(shelter_id), _client_ip(request))
    return {"deleted": True}


# ---------------- CSV SHIFT-HANDOVER EXPORTS ----------------

@app.get("/api/export/{dataset}")
def export_csv(
    dataset: str,
    district_code: Optional[str] = None,
    official: Dict[str, Any] = Depends(require_official),
):
    with db_session() as conn:
        if dataset == "families":
            q = "SELECT * FROM households" + (" WHERE district_code = ?" if district_code else "") + " ORDER BY id ASC"
            rows = conn.execute(q, (district_code,) if district_code else ()).fetchall()
            return _make_csv_response(
                "suraksha-families.csv",
                ["Family ID", "Head Name", "Age", "Phone", "Members", "State", "District", "Mandal", "Village", "LGD Village Code", "House Address", "Extra Help Needed", "Safety Status", "Help Request", "Updated At"],
                [[r["household_code"], r["head_name"], r["age"], r["phone"], r["members_count"], r["state_name"], r["district_name"], r["mandal_name"], r["village_name"], r["village_code"], r["house_address"], r["vulnerability_indicators"], r["response_status"], r["assistance_need"], r["last_updated"]] for r in rows],
            )
        if dataset == "reports":
            q = "SELECT * FROM citizen_reports" + (" WHERE district_code = ?" if district_code else "") + " ORDER BY id DESC"
            rows = conn.execute(q, (district_code,) if district_code else ()).fetchall()
            return _make_csv_response(
                "suraksha-public-reports.csv",
                ["Report ID", "Reporter", "Phone", "District", "Mandal", "Village", "House Address", "Category", "Danger Level", "Description", "Review Status", "Created At"],
                [[r["report_code"], r["reporter_name"], r["phone"], r["district_name"], r["mandal_name"], r["village_name"], r["house_address"], r["reported_category"] or r["ai_suggested_category"], r["ai_severity"], r["description"], r["verification_status"], r["created_at"]] for r in rows],
            )
        if dataset == "alerts":
            rows = conn.execute("SELECT * FROM disaster_alerts ORDER BY id DESC").fetchall()
            return _make_csv_response(
                "suraksha-warnings.csv",
                ["Warning ID", "Title", "Type", "Danger Level", "Status", "District", "Mandal", "Village", "Instructions", "Created By", "Approved By", "Published At", "Cancelled At", "Cancel Reason"],
                [[r["alert_code"], r["title"], r["disaster_type"], r["severity"], r["status"], r["district_name"], r["mandal_name"], r["village_name"], r["emergency_instructions"], r["created_by"], r["approved_by"], r["published_at"], r["cancelled_at"], r["cancel_reason"]] for r in rows],
            )
        if dataset == "calls":
            rows = conn.execute("SELECT * FROM helpline_calls ORDER BY id DESC").fetchall()
            return _make_csv_response(
                "suraksha-helpline-calls.csv",
                ["Call ID", "Caller", "Phone", "Helpline", "Key Pressed", "Language", "Intent", "District", "Mandal", "Village", "Status", "Created At"],
                [[r["call_code"], r["caller_name"], r["caller_phone"], r["helpline_number"], r["keypress_choice"], r["language"], r["intent"], r["district_name"], r["mandal_name"], r["village_name"], r["status"], r["created_at"]] for r in rows],
            )
        if dataset == "relays":
            rows = conn.execute("SELECT * FROM offline_packets ORDER BY id DESC").fetchall()
            return _make_csv_response(
                "suraksha-volunteer-messages.csv",
                ["Packet ID", "Sender", "Phone", "District", "Mandal", "Village", "House Address", "Signal Status", "Need", "Message", "Channel", "Message Journey", "Status", "Synced At"],
                [[r["packet_id"], r["sender_name"], r["phone"], r["district_name"], r["mandal_name"], r["village_name"], r["house_address"], r["signal_status"], r["need_tag"], r["message"], r["channel"], r["hop_path"], r["status"], r["synced_at"]] for r in rows],
            )
        if dataset == "visits":
            rows = conn.execute(
                "SELECT vt.*, v.name as worker_name FROM volunteer_tasks vt LEFT JOIN volunteers v ON vt.assigned_volunteer_id = v.id ORDER BY vt.id DESC"
            ).fetchall()
            return _make_csv_response(
                "suraksha-rescue-visits.csv",
                ["Visit ID", "Title", "Address", "Area", "Priority", "Assigned Rescue Worker", "Status", "Notes", "Updated At"],
                [[r["task_code"], r["title"], r["location"], r["area"], r["priority"], r["worker_name"], r["status"], r["follow_up_notes"], r["updated_at"]] for r in rows],
            )
        if dataset == "shelters":
            rows = conn.execute("SELECT * FROM incident_locations ORDER BY district_name ASC, id ASC").fetchall()
            return _make_csv_response(
                "suraksha-shelters.csv",
                ["Name", "Type", "District", "Mandal", "Village", "Capacity", "Occupied", "Status", "Notes"],
                [[r["name"], r["kind"], r["district_name"], r["mandal_name"], r["village_name"], r["capacity"], r["occupied"], r["status"], r["description"]] for r in rows],
            )
        if dataset == "audit":
            if official["department"] != "District Authority":
                raise HTTPException(status_code=403, detail="Only District Authority officers can export the activity audit log.")
            rows = conn.execute("SELECT * FROM audit_logs ORDER BY id DESC").fetchall()
            return _make_csv_response(
                "suraksha-audit-log.csv",
                ["Timestamp", "Officer", "Department", "Badge ID", "Action", "Record Type", "Record ID", "Summary", "IP"],
                [[r["created_at"], r["actor_name"], r["department"], r["badge_id"], r["action"], r["entity_type"], r["entity_id"], r["summary"], r["client_ip"]] for r in rows],
            )
    raise HTTPException(status_code=404, detail="Unknown export dataset.")


# ---------------- MAP & EMERGENCY RESPONSE DASHBOARD ----------------

@app.get("/api/map")
def get_map_data(
    district_code: Optional[str] = None,
    mandal_code: Optional[str] = None,
    village_code: Optional[str] = None,
    official: Dict[str, Any] = Depends(require_official),
):
    with db_session() as conn:
        hh_q = "SELECT * FROM households WHERE 1=1"
        loc_q = "SELECT * FROM incident_locations WHERE 1=1"
        vol_q = "SELECT * FROM volunteers WHERE 1=1"
        rep_q = "SELECT * FROM citizen_reports WHERE 1=1"
        params_hh: List[Any] = []
        params_loc: List[Any] = []
        params_vol: List[Any] = []
        params_rep: List[Any] = []

        if district_code:
            hh_q += " AND district_code = ?"
            loc_q += " AND district_code = ?"
            vol_q += " AND district_code = ?"
            rep_q += " AND district_code = ?"
            params_hh.append(district_code)
            params_loc.append(district_code)
            params_vol.append(district_code)
            params_rep.append(district_code)
        if mandal_code:
            hh_q += " AND mandal_code = ?"
            rep_q += " AND mandal_code = ?"
            params_hh.append(mandal_code)
            params_rep.append(mandal_code)
        if village_code:
            hh_q += " AND village_code = ?"
            rep_q += " AND village_code = ?"
            params_hh.append(village_code)
            params_rep.append(village_code)

        center = {"lat": 17.65, "lng": 79.45}
        zoom = 7
        if district_code:
            d_row = conn.execute("SELECT district_name FROM lgd_districts WHERE district_code = ?", (district_code,)).fetchone()
            if d_row:
                center = get_district_approx_coords(d_row["district_name"])
                zoom = 10

        return {
            "center": center,
            "zoom": zoom,
            "households": [_format_household(r) for r in conn.execute(hh_q, params_hh).fetchall()],
            "locations": [dict(r) for r in conn.execute(loc_q, params_loc).fetchall()],
            "volunteers": [dict(r) for r in conn.execute(vol_q, params_vol).fetchall()],
            "reports": [dict(r) for r in conn.execute(rep_q + " ORDER BY id DESC", params_rep).fetchall()],
        }


@app.get("/api/dashboard/overview")
def get_dashboard_overview(
    district_code: Optional[str] = None,
    mandal_code: Optional[str] = None,
    village_code: Optional[str] = None,
    official: Dict[str, Any] = Depends(require_official),
):
    with db_session() as conn:
        hh_q = "SELECT * FROM households WHERE 1=1"
        al_q = "SELECT * FROM disaster_alerts WHERE 1=1"
        rep_q = "SELECT * FROM citizen_reports WHERE 1=1"
        vol_q = "SELECT * FROM volunteers WHERE 1=1"
        pkt_q = "SELECT * FROM offline_packets WHERE 1=1"
        call_q = "SELECT * FROM helpline_calls WHERE 1=1"
        sh_q = "SELECT * FROM incident_locations WHERE kind IN ('Shelter', 'Assistance Point')"
        params_hh: List[Any] = []
        params_d: List[Any] = []

        if district_code:
            hh_q += " AND district_code = ?"
            al_q += " AND (district_code = ? OR district_code = '')"
            rep_q += " AND district_code = ?"
            vol_q += " AND district_code = ?"
            pkt_q += " AND district_code = ?"
            call_q += " AND district_code = ?"
            sh_q += " AND district_code = ?"
            params_hh.append(district_code)
            params_d.append(district_code)
        if mandal_code:
            hh_q += " AND mandal_code = ?"
            params_hh.append(mandal_code)
        if village_code:
            hh_q += " AND village_code = ?"
            params_hh.append(village_code)

        households = [_format_household(r) for r in conn.execute(hh_q, params_hh).fetchall()]
        alerts = [dict(r) for r in conn.execute(al_q + " ORDER BY id DESC", params_d).fetchall()]
        reports = [dict(r) for r in conn.execute(rep_q + " ORDER BY id DESC", params_d).fetchall()]
        volunteers = [dict(r) for r in conn.execute(vol_q + " ORDER BY id ASC", params_d).fetchall()]
        offline_pkts = [dict(r) for r in conn.execute(pkt_q + " ORDER BY id DESC", params_d).fetchall()]
        calls = [dict(r) for r in conn.execute(call_q + " ORDER BY id DESC", params_d).fetchall()]
        shelters = [dict(r) for r in conn.execute(sh_q, params_d).fetchall()]

        published_alerts = [a for a in alerts if a["status"] == "Published"]

        by_district: Dict[str, Dict[str, Any]] = {}
        for h in households:
            key = h.get("district_name") or h.get("area") or "Other"
            if key not in by_district:
                by_district[key] = {
                    "village": key,
                    "Confirmed Safe": 0,
                    "Assistance Required": 0,
                    "No Response": 0,
                    "Not Yet Contacted": 0,
                }
            by_district[key][h["response_status"]] += 1

        priorities = []
        for hh in households:
            p = calculate_household_priority(hh, alerts)
            p["house_address"] = hh.get("house_address", hh.get("address", ""))
            p["village_name"] = hh.get("village_name", hh.get("village", ""))
            p["mandal_name"] = hh.get("mandal_name", "")
            p["district_name"] = hh.get("district_name", hh.get("area", ""))
            priorities.append(p)
        priorities.sort(key=lambda p: p["priority_score"], reverse=True)

        return {
            "metrics": {
                "active_alerts": len(published_alerts),
                "need_help": sum(1 for h in households if h["response_status"] == "Assistance Required"),
                "no_response": sum(1 for h in households if h["response_status"] == "No Response"),
                "confirmed_safe": sum(1 for h in households if h["response_status"] == "Confirmed Safe"),
                "not_yet_contacted": sum(1 for h in households if h["response_status"] == "Not Yet Contacted"),
                "total_households": len(households),
                "total_reports": len(reports),
                "pending_reports": sum(1 for r in reports if r["verification_status"] == "Pending"),
                "offline_relay_count": len(offline_pkts),
                "helpline_call_count": len(calls),
                "open_shelters": sum(1 for s in shelters if s["status"] == "Open"),
                "shelter_free_spaces": sum(max(0, (s["capacity"] or 0) - (s["occupied"] or 0)) for s in shelters if s["status"] == "Open"),
                "available_volunteers": sum(
                    1 for v in volunteers if v["verification_status"] == "Verified" and v["availability"] == "Available"
                ),
            },
            "recent_alerts": alerts[:4],
            "recent_reports": reports[:12],
            "response_by_village": list(by_district.values()),
            "top_priorities": priorities[:4],
            "recent_offline_packets": offline_pkts[:4],
            "recent_calls": calls[:4],
        }
