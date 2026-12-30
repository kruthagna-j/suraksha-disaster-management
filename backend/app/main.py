import json
from datetime import datetime, timedelta
from typing import Optional, List, Dict, Any
from fastapi import FastAPI, HTTPException, Header, Depends
from fastapi.middleware.cors import CORSMiddleware

from app.database import db_session, init_db
from app.locations import (
    ensure_lgd_loaded,
    get_locations_meta,
    list_states,
    list_districts,
    list_mandals,
    list_villages,
    resolve_hierarchy_by_codes,
    get_district_approx_coords,
)
from app.auth import (
    verify_password,
    create_session,
    delete_session,
    require_official,
    _extract_bearer,
    _sanitize_official,
)
from app.models import (
    LoginInput,
    PublicCheckinInput,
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
    AlertTransition,
    ReportVerifyInput,
    AnalyzeTextInput,
    TranslateInput,
    VolunteerTaskCreate,
    VolunteerTaskUpdate,
)
from app.ai_engine import (
    classify_report_text,
    recompute_duplicate_groups,
    calculate_household_priority,
    translate_instructions,
    generate_ai_insights,
    is_external_ai_configured,
)
from app.seed import reset_and_seed_demo, clear_all_cases, ensure_official_accounts

app = FastAPI(
    title="SURAKSHA API",
    description="Simple Emergency Warning, Family Safety & Volunteer Relay API with Real LGD Indian Administrative Locations",
    version="3.0.0",
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

EMERGENCY_NUMBERS = [
    {"number": "112", "label": "National Emergency", "detail": "Free call with zero balance across any working tower"},
    {"number": "1077", "label": "District Helpline", "detail": "24-hour voice menu (Press 1 Safe / Press 2 Need Help)"},
    {"number": "108", "label": "Ambulance", "detail": "Emergency medical transport"},
]


def _now_str() -> str:
    return datetime.now().strftime("%Y-%m-%d %H:%M:%S")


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


@app.on_event("startup")
def on_startup() -> None:
    init_db()
    ensure_lgd_loaded()
    ensure_official_accounts()


@app.get("/api/health")
def health_check():
    return {
        "status": "ok",
        "service": "SURAKSHA Backend",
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


# ---------------- OFFICIAL LOGIN / LOGOUT ----------------

@app.post("/api/auth/login")
def official_login(payload: LoginInput):
    email = payload.email.strip().lower()
    with db_session() as conn:
        row = conn.execute(
            "SELECT * FROM official_accounts WHERE LOWER(email) = ? AND is_active = 1",
            (email,),
        ).fetchone()
    if not row or not verify_password(payload.password, row["password_hash"]):
        raise HTTPException(
            status_code=401,
            detail="Email or password is incorrect. Only weather, district, and rescue officers can sign in.",
        )
    sess = create_session(row["id"])
    return {
        "token": sess["token"],
        "expires_at": sess["expires_at"],
        "official": _sanitize_official(row),
    }


@app.post("/api/auth/logout")
def official_logout(authorization: Optional[str] = Header(default=None)):
    token = _extract_bearer(authorization)
    if token:
        delete_session(token)
    return {"status": "logged_out"}


@app.get("/api/auth/me")
def get_me(official: Dict[str, Any] = Depends(require_official)):
    return {"official": official}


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
                "created_by": r["created_by"],
            }
            for r in conn.execute(
                "SELECT * FROM disaster_alerts WHERE status = 'Published' ORDER BY id DESC"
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
                "SELECT * FROM incident_locations WHERE kind IN ('Shelter', 'Assistance Point') ORDER BY district_name ASC, id ASC"
            ).fetchall()
        ]

    return {
        "emergency_numbers": EMERGENCY_NUMBERS,
        "alerts": alerts,
        "shelters": shelters,
        "server_time": _now_str(),
    }


@app.post("/api/public/translate")
def public_translate(payload: TranslateInput):
    return translate_instructions(payload.text, payload.target_language)


@app.put("/api/public/family/address")
def public_update_family_address(payload: PublicFamilyUpdateInput):
    """Allows a family with a known Family ID to update their real address."""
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
                detail="We could not find that Family ID. Please check the code or ask your village officer.",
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
def public_checkin(payload: PublicCheckinInput):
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
            # Also save latest real address if supplied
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
                "display_name": hh["head_name"],
                "status": payload.status,
                "village": v_display,
                "timestamp": now,
            }

        # New / unregistered family: create a public emergency report so nothing is lost
        max_id = conn.execute("SELECT COALESCE(MAX(id), 300) FROM citizen_reports").fetchone()[0]
        rep_code = f"REP-{301 + max_id}"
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
            "display_name": payload.sender_name,
            "status": payload.status,
            "village": v_display,
            "timestamp": now,
        }


@app.post("/api/public/report")
def public_submit_report(payload: PublicReportInput):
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
        max_id = conn.execute("SELECT COALESCE(MAX(id), 300) FROM citizen_reports").fetchone()[0]
        code = f"REP-{301 + max_id}"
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
def log_ivr_call(payload: IVRCallInput):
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
        max_id = conn.execute("SELECT COALESCE(MAX(id), 500) FROM helpline_calls").fetchone()[0]
        call_code = f"CALL-{501 + max_id}"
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
            "SELECT name FROM incident_locations WHERE kind IN ('Shelter', 'Assistance Point') AND (district_code = ? OR 1=1) ORDER BY CASE WHEN district_code = ? THEN 0 ELSE 1 END LIMIT 1",
            (addr["district_code"], addr["district_code"]),
        ).fetchone()

    spoken_reply = {
        "1": f"Thank you. We recorded that {payload.caller_name} is safe (call ID {call_code}).",
        "2": f"Your request for emergency help has been saved for {v_display} (call ID {call_code}). Officers have been alerted.",
        "3": f"The nearest listed shelter is: {nearest_shelter['name'] if nearest_shelter else 'your nearest government school or panchayat hall'}.",
        "0": f"Your callback request is saved (call ID {call_code}). An officer will call {payload.caller_phone} soon.",
    }[payload.keypress_choice]

    return {"call_code": call_code, "intent": intent, "spoken_reply": spoken_reply, "timestamp": now}


@app.post("/api/offline/relay-sync")
def sync_offline_packets(payload: OfflineRelaySyncInput):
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

            if pkt.signal_status in ("Confirmed Safe", "Assistance Required"):
                hh = matched_hh
                if hh:
                    msg_txt = " — ".join([p for p in [pkt.need_tag, pkt.message] if p]) or pkt.signal_status
                    if pkt.relayed_by:
                        msg_txt = f"[Sent through volunteer {pkt.relayed_by}] {msg_txt}"
                    need = msg_txt if pkt.signal_status == "Assistance Required" else ""
                    conn.execute(
                        "UPDATE households SET response_status = ?, assistance_need = ?, last_updated = ? WHERE id = ?",
                        (pkt.signal_status, need, now, hh["id"]),
                    )
                    conn.execute(
                        """
                        INSERT INTO household_responses (
                            household_id, alert_id, status, response_channel, message, updated_by, created_at
                        ) VALUES (?, NULL, ?, ?, ?, ?, ?)
                        """,
                        (hh["id"], pkt.signal_status, pkt.channel, msg_txt, pkt.relayed_by or pkt.sender_name, now),
                    )
                else:
                    max_id = conn.execute("SELECT COALESCE(MAX(id), 300) FROM citizen_reports").fetchone()[0]
                    rep_code = f"REP-{301 + max_id}"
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
                        ) VALUES (?, ?, 'Volunteer Relay', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, '', 'Pending', ?)
                        """,
                        (
                            rep_code, pkt.sender_name, pkt.phone, v_display, d_display,
                            addr["state_code"], addr["state_name"], addr["district_code"], addr["district_name"],
                            addr["mandal_code"], addr["mandal_name"], addr["village_code"], addr["village_name"],
                            pkt.house_address.strip(), lat, lng, desc, pkt.signal_status,
                            ai["ai_suggested_category"], ai["ai_severity"], ai["ai_explanation"], ai["ai_confidence"], now,
                        ),
                    )
            else:
                max_id = conn.execute("SELECT COALESCE(MAX(id), 300) FROM citizen_reports").fetchone()[0]
                rep_code = f"REP-{301 + max_id}"
                desc = f"[Report saved without internet] {pkt.message}".strip()
                ai = classify_report_text(desc, v_display, d_display)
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
                        pkt.house_address.strip(), lat, lng, desc, pkt.need_tag or ai["ai_suggested_category"],
                        ai["ai_suggested_category"], ai["ai_severity"], ai["ai_explanation"],
                        ai["ai_confidence"], ai["is_flagged_incomplete"], ai["flag_reason"], now,
                    ),
                )
                recompute_duplicate_groups(conn)

            results.append({"packet_id": pkt.packet_id, "result": "synced", "status": "Received"})

    return {"synced_count": sum(1 for r in results if r["result"] == "synced"), "results": results, "synced_at": now}


@app.post("/api/demo/reset")
def reset_demo(official: Dict[str, Any] = Depends(require_official)):
    reset_and_seed_demo()
    return {"status": "reset", "message": "Sample records restored.", "timestamp": _now_str()}


@app.post("/api/admin/clear-all-cases")
def api_clear_all_cases(official: Dict[str, Any] = Depends(require_official)):
    clear_all_cases()
    return {
        "status": "cleared",
        "message": "All cases, warnings, calls, and sample families were removed. Officer accounts and official Telangana locations are kept.",
        "timestamp": _now_str(),
    }


# ---------------- VOLUNTEER MESSAGES & HELPLINE CALLS (OFFICERS ONLY) ----------------

@app.get("/api/offline/packets")
def list_offline_packets(official: Dict[str, Any] = Depends(require_official)):
    with db_session() as conn:
        rows = conn.execute("SELECT * FROM offline_packets ORDER BY id DESC").fetchall()
        return {"packets": [dict(r) for r in rows]}


@app.patch("/api/offline/packets/{packet_db_id}")
def update_offline_packet(
    packet_db_id: int,
    payload: OfflinePacketStatusUpdate,
    official: Dict[str, Any] = Depends(require_official),
):
    with db_session() as conn:
        existing = conn.execute("SELECT * FROM offline_packets WHERE id = ?", (packet_db_id,)).fetchone()
        if not existing:
            raise HTTPException(status_code=404, detail="Message not found.")
        conn.execute("UPDATE offline_packets SET status = ? WHERE id = ?", (payload.status, packet_db_id))
        row = conn.execute("SELECT * FROM offline_packets WHERE id = ?", (packet_db_id,)).fetchone()
        return {"packet": dict(row)}


@app.get("/api/helpline/calls")
def list_helpline_calls(official: Dict[str, Any] = Depends(require_official)):
    with db_session() as conn:
        rows = conn.execute("SELECT * FROM helpline_calls ORDER BY id DESC").fetchall()
        return {"calls": [dict(r) for r in rows]}


@app.patch("/api/helpline/calls/{call_id}")
def update_helpline_call(
    call_id: int,
    payload: HelplineCallStatusUpdate,
    official: Dict[str, Any] = Depends(require_official),
):
    with db_session() as conn:
        existing = conn.execute("SELECT * FROM helpline_calls WHERE id = ?", (call_id,)).fetchone()
        if not existing:
            raise HTTPException(status_code=404, detail="Phone call record not found.")
        conn.execute("UPDATE helpline_calls SET status = ? WHERE id = ?", (payload.status, call_id))
        row = conn.execute("SELECT * FROM helpline_calls WHERE id = ?", (call_id,)).fetchone()
        return {"call": dict(row)}


# ---------------- ALL REGISTERED FAMILIES (OFFICERS ONLY) ----------------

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
def create_household(payload: HouseholdCreate, official: Dict[str, Any] = Depends(require_official)):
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
        max_id = conn.execute("SELECT COALESCE(MAX(id), 100) FROM households").fetchone()[0]
        code = f"HH-{101 + max_id}"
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
        return {"household": _format_household(row)}


@app.put("/api/households/{household_id}")
def update_household(
    household_id: int,
    payload: HouseholdUpdate,
    official: Dict[str, Any] = Depends(require_official),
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
        return {"household": _format_household(row)}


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
    official: Dict[str, Any] = Depends(require_official),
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
        return {"household": _format_household(updated)}


# ---------------- WARNINGS & MESSAGES (OFFICERS ONLY) ----------------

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
def create_alert(payload: AlertCreate, official: Dict[str, Any] = Depends(require_official)):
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
        max_id = conn.execute("SELECT COALESCE(MAX(id), 200) FROM disaster_alerts").fetchone()[0]
        code = f"ALT-{201 + max_id}"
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
        return {"alert": dict(row)}


@app.post("/api/alerts/{alert_id}/transition")
def transition_alert(
    alert_id: int,
    payload: AlertTransition,
    official: Dict[str, Any] = Depends(require_official),
):
    now = _now_str()
    actor = f"{official['full_name']} ({official['department']})"

    with db_session() as conn:
        alert = conn.execute("SELECT * FROM disaster_alerts WHERE id = ?", (alert_id,)).fetchone()
        if not alert:
            raise HTTPException(status_code=404, detail="Warning not found.")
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
        return {"alert": dict(updated)}


@app.post("/api/alerts/{alert_id}/simulate-no-response")
def simulate_no_response_window(alert_id: int, official: Dict[str, Any] = Depends(require_official)):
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

        return {
            "marked_no_response": len(updated_ids),
            "household_codes": updated_ids,
            "message": f"Marked {len(updated_ids)} family(ies) whose safety is still unconfirmed.",
        }


# ---------------- REPORTS & PRIORITY (OFFICERS ONLY) ----------------

@app.get("/api/reports")
def list_reports(district_code: Optional[str] = None, official: Dict[str, Any] = Depends(require_official)):
    with db_session() as conn:
        query = "SELECT * FROM citizen_reports WHERE 1=1"
        params: List[Any] = []
        if district_code:
            query += " AND district_code = ?"
            params.append(district_code)
        query += " ORDER BY id DESC"
        rows = conn.execute(query, params).fetchall()
        return {"reports": [dict(r) for r in rows]}


@app.patch("/api/reports/{report_id}/verify")
def verify_report(
    report_id: int,
    payload: ReportVerifyInput,
    official: Dict[str, Any] = Depends(require_official),
):
    with db_session() as conn:
        existing = conn.execute("SELECT * FROM citizen_reports WHERE id = ?", (report_id,)).fetchone()
        if not existing:
            raise HTTPException(status_code=404, detail="Report not found.")
        conn.execute("UPDATE citizen_reports SET verification_status = ? WHERE id = ?", (payload.verification_status, report_id))
        row = conn.execute("SELECT * FROM citizen_reports WHERE id = ?", (report_id,)).fetchone()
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

        hh_lookup = {h["id"]: h for h in households}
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


# ---------------- RESCUE WORKERS & VISITS (OFFICERS ONLY) ----------------

@app.get("/api/volunteers")
def list_volunteers(district_code: Optional[str] = None, official: Dict[str, Any] = Depends(require_official)):
    with db_session() as conn:
        query = "SELECT * FROM volunteers WHERE 1=1"
        params: List[Any] = []
        if district_code:
            query += " AND district_code = ?"
            params.append(district_code)
        query += " ORDER BY id ASC"
        vols = [dict(r) for r in conn.execute(query, params).fetchall()]
        tasks = [dict(r) for r in conn.execute("SELECT * FROM volunteer_tasks").fetchall()]
        for v in vols:
            v["active_tasks"] = sum(1 for t in tasks if t["assigned_volunteer_id"] == v["id"] and t["status"] != "Completed")
            v["completed_tasks"] = sum(1 for t in tasks if t["assigned_volunteer_id"] == v["id"] and t["status"] == "Completed")
        return {"volunteers": vols}


@app.get("/api/tasks")
def list_tasks(
    district_code: Optional[str] = None,
    status: Optional[str] = None,
    official: Dict[str, Any] = Depends(require_official),
):
    with db_session() as conn:
        query = """
            SELECT vt.*, v.name as volunteer_name, v.verification_status as volunteer_verified,
                   h.head_name as household_name, h.household_code, h.response_status as household_status,
                   h.district_code as household_district_code
            FROM volunteer_tasks vt
            LEFT JOIN volunteers v ON vt.assigned_volunteer_id = v.id
            LEFT JOIN households h ON vt.household_id = h.id
            WHERE 1=1
        """
        params: List[Any] = []
        if district_code:
            query += " AND h.district_code = ?"
            params.append(district_code)
        if status and status != "All":
            query += " AND vt.status = ?"
            params.append(status)
        query += " ORDER BY vt.id DESC"
        rows = conn.execute(query, params).fetchall()
        return {"tasks": [dict(r) for r in rows]}


@app.post("/api/tasks")
def create_task(payload: VolunteerTaskCreate, official: Dict[str, Any] = Depends(require_official)):
    now = _now_str()
    with db_session() as conn:
        if payload.assigned_volunteer_id:
            vol = conn.execute("SELECT * FROM volunteers WHERE id = ?", (payload.assigned_volunteer_id,)).fetchone()
            if not vol or vol["verification_status"] != "Verified":
                raise HTTPException(status_code=400, detail="Only verified rescue workers can be assigned.")

        max_id = conn.execute("SELECT COALESCE(MAX(id), 400) FROM volunteer_tasks").fetchone()[0]
        code = f"TSK-{401 + max_id}"
        cur = conn.execute(
            """
            INSERT INTO volunteer_tasks (
                task_code, household_id, report_id, alert_id, title, location, area,
                assistance_description, priority, assigned_volunteer_id, status,
                follow_up_notes, created_at, updated_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'Pending', '', ?, ?)
            """,
            (
                code, payload.household_id, payload.report_id, payload.alert_id,
                payload.title, payload.location, payload.area, payload.assistance_description,
                payload.priority, payload.assigned_volunteer_id, now, now,
            ),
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
        return {"task": dict(row)}


@app.patch("/api/tasks/{task_id}")
def update_task(
    task_id: int,
    payload: VolunteerTaskUpdate,
    official: Dict[str, Any] = Depends(require_official),
):
    now = _now_str()
    with db_session() as conn:
        existing = conn.execute("SELECT * FROM volunteer_tasks WHERE id = ?", (task_id,)).fetchone()
        if not existing:
            raise HTTPException(status_code=404, detail="Visit record not found.")

        new_status = payload.status or existing["status"]
        new_vol_id = payload.assigned_volunteer_id if payload.assigned_volunteer_id is not None else existing["assigned_volunteer_id"]
        new_notes = payload.follow_up_notes if payload.follow_up_notes is not None else existing["follow_up_notes"]

        conn.execute(
            "UPDATE volunteer_tasks SET status = ?, assigned_volunteer_id = ?, follow_up_notes = ?, updated_at = ? WHERE id = ?",
            (new_status, new_vol_id, new_notes, now, task_id),
        )

        if new_vol_id is not None:
            if new_status in ("Accepted", "In Progress"):
                conn.execute("UPDATE volunteers SET availability = 'On Task' WHERE id = ?", (new_vol_id,))
            elif new_status == "Completed":
                other_active = conn.execute(
                    "SELECT COUNT(*) FROM volunteer_tasks WHERE assigned_volunteer_id = ? AND status IN ('Accepted', 'In Progress') AND id != ?",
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
        return {"task": dict(row)}


# ---------------- MAP & EMERGENCY RESPONSE DASHBOARD (OFFICERS ONLY) ----------------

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

        return {
            "center": {"lat": 17.65, "lng": 79.45},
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
        params_hh: List[Any] = []
        params_d: List[Any] = []

        if district_code:
            hh_q += " AND district_code = ?"
            al_q += " AND (district_code = ? OR district_code = '')"
            rep_q += " AND district_code = ?"
            vol_q += " AND district_code = ?"
            pkt_q += " AND district_code = ?"
            call_q += " AND district_code = ?"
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
