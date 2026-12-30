import json
from datetime import datetime, timedelta
from typing import Optional, List, Dict, Any
from fastapi import FastAPI, HTTPException, Header, Query, Depends
from fastapi.middleware.cors import CORSMiddleware

from app.database import db_session, init_db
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
from app.seed import reset_and_seed_demo, ensure_official_accounts

app = FastAPI(
    title="SURAKSHA API",
    description="Clean Emergency Alert, Two-Way Safety Check-in & Offline Relay API",
    version="2.0.0",
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

VILLAGE_COORDS: Dict[str, Dict[str, Any]] = {
    "Kaveripuram": {"area": "Coastal Delta Zone", "lat": 16.5120, "lng": 81.5210},
    "Narsapur": {"area": "Coastal Delta Zone", "lat": 16.4400, "lng": 81.6960},
    "Amalapuram": {"area": "Godavari Basin", "lat": 16.5800, "lng": 82.0080},
    "Rajahmundry": {"area": "Inland Plains", "lat": 17.0010, "lng": 81.7820},
}

EMERGENCY_NUMBERS = [
    {"number": "112", "label": "National Emergency (ERSS)", "detail": "Works with zero SIM balance & across any tower"},
    {"number": "1077", "label": "District Disaster Helpline", "detail": "24×7 Toll-Free Voice Line (Press 1 Safe / Press 2 Help)"},
    {"number": "108", "label": "Ambulance & Medical", "detail": "Emergency medical transport"},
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


def _resolve_village(village: str) -> Dict[str, Any]:
    return VILLAGE_COORDS.get(village, VILLAGE_COORDS["Kaveripuram"])


@app.on_event("startup")
def on_startup() -> None:
    init_db()
    with db_session() as conn:
        count = conn.execute("SELECT COUNT(*) FROM households").fetchone()[0]
    if count == 0:
        reset_and_seed_demo()
    else:
        ensure_official_accounts()


@app.get("/api/health")
def health_check():
    return {
        "status": "ok",
        "service": "SURAKSHA Backend",
        "ai_mode": "External AI" if is_external_ai_configured() else "Rule-Based Triage",
        "timestamp": _now_str(),
    }


# ---------------- OFFICIAL AUTHENTICATION ----------------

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
            detail="Invalid official email or password. Access is restricted to IMD, Weather, Rescue, and District officials.",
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


# ---------------- PUBLIC CITIZEN & VILLAGE PORTAL (NO LOGIN) ----------------

@app.get("/api/public/feed")
def get_public_feed():
    """Public read-only feed: published alerts, open shelters, helpline numbers, village list. Zero PII."""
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
                "capacity": r["capacity"],
                "occupied": r["occupied"],
                "status": r["status"],
                "description": r["description"],
                "lat": r["lat"],
                "lng": r["lng"],
            }
            for r in conn.execute(
                "SELECT * FROM incident_locations WHERE kind IN ('Shelter', 'Assistance Point') ORDER BY village ASC, id ASC"
            ).fetchall()
        ]
        # Safe public household selector labels (no phone numbers, no street addresses)
        quick_profiles = [
            {
                "household_code": r["household_code"],
                "display_name": r["head_name"],
                "village": r["village"],
                "response_status": r["response_status"],
            }
            for r in conn.execute(
                "SELECT household_code, head_name, village, response_status FROM households ORDER BY id ASC"
            ).fetchall()
        ]

    return {
        "emergency_numbers": EMERGENCY_NUMBERS,
        "villages": list(VILLAGE_COORDS.keys()),
        "alerts": alerts,
        "shelters": shelters,
        "quick_profiles": quick_profiles,
        "server_time": _now_str(),
    }


@app.post("/api/public/translate")
def public_translate(payload: TranslateInput):
    return translate_instructions(payload.text, payload.target_language)


@app.post("/api/public/checkin")
def public_checkin(payload: PublicCheckinInput):
    """Two-way citizen check-in (I AM SAFE / I NEED HELP). No login needed."""
    now = _now_str()
    code = payload.household_code.strip().upper()
    msg_parts = [p for p in [payload.need_tag.strip(), payload.message.strip()] if p]
    combined_msg = " — ".join(msg_parts) or (
        "Marked safe via Citizen Website." if payload.status == "Confirmed Safe" else "Requested urgent help via Citizen Website."
    )
    meta = _resolve_village(payload.village)

    with db_session() as conn:
        hh = None
        if code:
            hh = conn.execute(
                "SELECT * FROM households WHERE UPPER(household_code) = ?", (code,)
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
                    hh["id"],
                    payload.alert_id,
                    payload.status,
                    payload.channel,
                    combined_msg,
                    payload.sender_name or hh["head_name"],
                    now,
                ),
            )
            return {
                "recorded": True,
                "matched_household_code": hh["household_code"],
                "display_name": hh["head_name"],
                "status": payload.status,
                "village": hh["village"],
                "timestamp": now,
            }

        # Unregistered resident: create an urgent citizen report so zero requests are ever lost
        max_id = conn.execute("SELECT COALESCE(MAX(id), 300) FROM citizen_reports").fetchone()[0]
        rep_code = f"REP-{301 + max_id}"
        desc = f"[{payload.status}] {combined_msg}"
        ai = classify_report_text(desc, payload.village, meta["area"])
        if payload.status == "Assistance Required":
            ai["ai_severity"] = "High"
        conn.execute(
            """
            INSERT INTO citizen_reports (
                report_code, reporter_name, reporter_role, phone, village, area,
                lat, lng, description, reported_category, ai_suggested_category,
                ai_severity, ai_explanation, ai_confidence, is_flagged_incomplete,
                flag_reason, verification_status, created_at
            ) VALUES (?, ?, 'Citizen', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, '', 'Pending', ?)
            """,
            (
                rep_code,
                payload.sender_name,
                payload.phone,
                payload.village,
                meta["area"],
                meta["lat"],
                meta["lng"],
                desc,
                "Help Request" if payload.status == "Assistance Required" else "Safety Check-in",
                ai["ai_suggested_category"],
                ai["ai_severity"],
                ai["ai_explanation"],
                ai["ai_confidence"],
                now,
            ),
        )
        return {
            "recorded": True,
            "reference_code": rep_code,
            "display_name": payload.sender_name,
            "status": payload.status,
            "village": payload.village,
            "timestamp": now,
        }


@app.post("/api/public/report")
def public_submit_report(payload: PublicReportInput):
    now = _now_str()
    meta = _resolve_village(payload.village)
    area = payload.area or meta["area"]
    ai = classify_report_text(payload.description, payload.village, area)
    with db_session() as conn:
        max_id = conn.execute("SELECT COALESCE(MAX(id), 300) FROM citizen_reports").fetchone()[0]
        code = f"REP-{301 + max_id}"
        cur = conn.execute(
            """
            INSERT INTO citizen_reports (
                report_code, reporter_name, reporter_role, phone, village, area,
                lat, lng, description, reported_category, ai_suggested_category,
                ai_severity, ai_explanation, ai_confidence, is_flagged_incomplete,
                flag_reason, verification_status, created_at
            ) VALUES (?, ?, 'Citizen', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'Pending', ?)
            """,
            (
                code,
                payload.reporter_name,
                payload.phone,
                payload.village,
                area,
                payload.lat or meta["lat"],
                payload.lng or meta["lng"],
                payload.description,
                payload.reported_category,
                ai["ai_suggested_category"],
                ai["ai_severity"],
                ai["ai_explanation"],
                ai["ai_confidence"],
                ai["is_flagged_incomplete"],
                ai["flag_reason"],
                now,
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
    """Logs a keypad/voice helpline call (1077/112) from a village phone."""
    now = _now_str()
    intent_map = {
        "1": "Confirmed Safe (Voice IVR)",
        "2": "Needs Help (Evacuation / Rescue)",
        "3": "Requested Nearest Shelter Info",
        "0": "Requested Officer Callback",
    }
    intent = intent_map[payload.keypress_choice]
    meta = _resolve_village(payload.village)

    with db_session() as conn:
        max_id = conn.execute("SELECT COALESCE(MAX(id), 500) FROM helpline_calls").fetchone()[0]
        call_code = f"CALL-{501 + max_id}"
        conn.execute(
            """
            INSERT INTO helpline_calls (
                call_code, caller_phone, caller_name, household_code, village, area,
                helpline_number, language, keypress_choice, intent, notes, status, created_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'Logged', ?)
            """,
            (
                call_code,
                payload.caller_phone,
                payload.caller_name,
                payload.household_code.upper(),
                payload.village,
                meta["area"],
                payload.helpline_number,
                payload.language,
                payload.keypress_choice,
                intent,
                payload.notes or f"Keypad press {payload.keypress_choice} ({payload.language})",
                now,
            ),
        )

        # Link to household if known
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
            need = f"1077 Voice IVR Help Request ({payload.language})" if payload.keypress_choice == "2" else ""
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
                    hh["id"],
                    new_status,
                    f"Voice IVR ({payload.helpline_number})",
                    f"Pressed {payload.keypress_choice} in {payload.language}: {intent}",
                    payload.caller_name or hh["head_name"],
                    now,
                ),
            )

        nearest_shelter = conn.execute(
            "SELECT name, description FROM incident_locations WHERE kind IN ('Shelter', 'Assistance Point') AND village = ? LIMIT 1",
            (payload.village,),
        ).fetchone()

    spoken_reply = {
        "1": f"Recorded: {payload.caller_name} is SAFE. Thank you for calling {payload.helpline_number}.",
        "2": f"Emergency help logged for {payload.village} ({call_code}). A rescue team has been alerted immediately.",
        "3": f"Nearest open shelter in {payload.village}: {nearest_shelter['name'] if nearest_shelter else 'Check village panchayat high school'}.",
        "0": f"Callback request {call_code} logged. A district officer will call {payload.caller_phone} shortly.",
    }[payload.keypress_choice]

    return {
        "call_code": call_code,
        "intent": intent,
        "spoken_reply": spoken_reply,
        "timestamp": now,
    }


@app.post("/api/offline/relay-sync")
def sync_offline_packets(payload: OfflineRelaySyncInput):
    """
    Idempotent batch sync for offline-queued citizen alerts, QR/mesh-relayed SOS packets,
    and external SMS/LoRaWAN gateway packets. Public so any passing relay phone can forward SOS.
    """
    now = _now_str()
    results = []

    with db_session() as conn:
        for pkt in payload.packets:
            existing = conn.execute(
                "SELECT id, status FROM offline_packets WHERE packet_id = ?",
                (pkt.packet_id,),
            ).fetchone()
            if existing:
                results.append(
                    {"packet_id": pkt.packet_id, "result": "duplicate", "status": existing["status"]}
                )
                continue

            meta = _resolve_village(pkt.village)
            area = pkt.area or meta["area"]
            lat = pkt.lat or meta["lat"]
            lng = pkt.lng or meta["lng"]
            origin_ts = pkt.origin_created_at or now

            conn.execute(
                """
                INSERT INTO offline_packets (
                    packet_id, sender_name, household_code, phone, village, area,
                    lat, lng, signal_status, need_tag, message, channel,
                    hop_path, relayed_by, checksum, origin_created_at, synced_at, status
                ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'Received')
                """,
                (
                    pkt.packet_id,
                    pkt.sender_name,
                    pkt.household_code.upper(),
                    pkt.phone,
                    pkt.village,
                    area,
                    lat,
                    lng,
                    pkt.signal_status,
                    pkt.need_tag,
                    pkt.message,
                    pkt.channel,
                    pkt.hop_path,
                    pkt.relayed_by,
                    pkt.checksum,
                    origin_ts,
                    now,
                ),
            )

            # Update linked household or file a hazard report
            if pkt.signal_status in ("Confirmed Safe", "Assistance Required"):
                hh = None
                if pkt.household_code.strip():
                    hh = conn.execute(
                        "SELECT * FROM households WHERE UPPER(household_code) = ?",
                        (pkt.household_code.strip().upper(),),
                    ).fetchone()
                if hh:
                    msg_txt = " — ".join(
                        [p for p in [pkt.need_tag, pkt.message] if p]
                    ) or pkt.signal_status
                    if pkt.relayed_by:
                        msg_txt = f"[Relayed by {pkt.relayed_by}] {msg_txt}"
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
                        (
                            hh["id"],
                            pkt.signal_status,
                            pkt.channel,
                            msg_txt,
                            pkt.relayed_by or pkt.sender_name,
                            now,
                        ),
                    )
                else:
                    # Unknown household code: still surface inside citizen reports for officers
                    max_id = conn.execute("SELECT COALESCE(MAX(id), 300) FROM citizen_reports").fetchone()[0]
                    rep_code = f"REP-{301 + max_id}"
                    desc = f"[{pkt.channel} • {pkt.signal_status}] {pkt.need_tag} {pkt.message}".strip()
                    ai = classify_report_text(desc, pkt.village, area)
                    if pkt.signal_status == "Assistance Required":
                        ai["ai_severity"] = "High"
                    conn.execute(
                        """
                        INSERT INTO citizen_reports (
                            report_code, reporter_name, reporter_role, phone, village, area,
                            lat, lng, description, reported_category, ai_suggested_category,
                            ai_severity, ai_explanation, ai_confidence, is_flagged_incomplete,
                            flag_reason, verification_status, created_at
                        ) VALUES (?, ?, 'Relay', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, '', 'Pending', ?)
                        """,
                        (
                            rep_code,
                            pkt.sender_name,
                            pkt.phone,
                            pkt.village,
                            area,
                            lat,
                            lng,
                            desc,
                            pkt.signal_status,
                            ai["ai_suggested_category"],
                            ai["ai_severity"],
                            ai["ai_explanation"],
                            ai["ai_confidence"],
                            now,
                        ),
                    )
            else:
                # Hazard Report from offline queue
                max_id = conn.execute("SELECT COALESCE(MAX(id), 300) FROM citizen_reports").fetchone()[0]
                rep_code = f"REP-{301 + max_id}"
                desc = f"[{pkt.channel}] {pkt.message}".strip()
                ai = classify_report_text(desc, pkt.village, area)
                conn.execute(
                    """
                    INSERT INTO citizen_reports (
                        report_code, reporter_name, reporter_role, phone, village, area,
                        lat, lng, description, reported_category, ai_suggested_category,
                        ai_severity, ai_explanation, ai_confidence, is_flagged_incomplete,
                        flag_reason, verification_status, created_at
                    ) VALUES (?, ?, 'Relay', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'Pending', ?)
                    """,
                    (
                        rep_code,
                        pkt.sender_name,
                        pkt.phone,
                        pkt.village,
                        area,
                        lat,
                        lng,
                        desc,
                        pkt.need_tag or ai["ai_suggested_category"],
                        ai["ai_suggested_category"],
                        ai["ai_severity"],
                        ai["ai_explanation"],
                        ai["ai_confidence"],
                        ai["is_flagged_incomplete"],
                        ai["flag_reason"],
                        now,
                    ),
                )
                recompute_duplicate_groups(conn)

            results.append({"packet_id": pkt.packet_id, "result": "synced", "status": "Received"})

    return {"synced_count": sum(1 for r in results if r["result"] == "synced"), "results": results, "synced_at": now}


# ---------------- DEMO RESET (OFFICIAL ONLY) ----------------

@app.post("/api/demo/reset")
def reset_demo(official: Dict[str, Any] = Depends(require_official)):
    reset_and_seed_demo()
    return {
        "status": "reset",
        "message": "Demo data restored to baseline.",
        "timestamp": _now_str(),
    }


# ---------------- OFFLINE PACKETS & HELPLINE CALLS (OFFICIAL) ----------------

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
            raise HTTPException(status_code=404, detail="Offline packet not found.")
        conn.execute(
            "UPDATE offline_packets SET status = ? WHERE id = ?",
            (payload.status, packet_db_id),
        )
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
            raise HTTPException(status_code=404, detail="Helpline call not found.")
        conn.execute("UPDATE helpline_calls SET status = ? WHERE id = ?", (payload.status, call_id))
        row = conn.execute("SELECT * FROM helpline_calls WHERE id = ?", (call_id,)).fetchone()
        return {"call": dict(row)}


# ---------------- HOUSEHOLDS (OFFICIAL) ----------------

@app.get("/api/households")
def list_households(
    area: Optional[str] = None,
    village: Optional[str] = None,
    status: Optional[str] = None,
    search: Optional[str] = None,
    official: Dict[str, Any] = Depends(require_official),
):
    with db_session() as conn:
        query = "SELECT * FROM households WHERE 1=1"
        params: List[Any] = []
        if area and area != "All Areas":
            query += " AND area = ?"
            params.append(area)
        if village and village != "All Villages":
            query += " AND village = ?"
            params.append(village)
        if status and status != "All":
            query += " AND response_status = ?"
            params.append(status)
        if search:
            like = f"%{search.strip()}%"
            query += " AND (head_name LIKE ? OR household_code LIKE ? OR village LIKE ? OR address LIKE ?)"
            params.extend([like, like, like, like])
        query += " ORDER BY id ASC"
        rows = conn.execute(query, params).fetchall()
        return {"households": [_format_household(r) for r in rows]}


@app.post("/api/households")
def create_household(payload: HouseholdCreate, official: Dict[str, Any] = Depends(require_official)):
    now = _now_str()
    with db_session() as conn:
        max_id = conn.execute("SELECT COALESCE(MAX(id), 100) FROM households").fetchone()[0]
        code = f"HH-{101 + max_id}"
        cur = conn.execute(
            """
            INSERT INTO households (
                household_code, head_name, age, address, village, area, phone,
                members_count, vulnerability_indicators, location_risk, response_status,
                assistance_need, lat, lng, notes, last_updated
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            """,
            (
                code,
                payload.head_name,
                payload.age,
                payload.address,
                payload.village,
                payload.area,
                payload.phone,
                payload.members_count,
                json.dumps(payload.vulnerability_indicators),
                payload.location_risk,
                payload.response_status,
                payload.assistance_need,
                payload.lat,
                payload.lng,
                payload.notes,
                now,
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
            raise HTTPException(status_code=404, detail="Household not found.")
        updates = payload.model_dump(exclude_unset=True)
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
            raise HTTPException(status_code=404, detail="Household not found.")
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
            raise HTTPException(status_code=404, detail="Household not found.")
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
                household_id,
                payload.alert_id,
                payload.status,
                payload.response_channel,
                payload.message or f"Status updated to {payload.status}",
                official["full_name"],
                now,
            ),
        )
        updated = conn.execute("SELECT * FROM households WHERE id = ?", (household_id,)).fetchone()
        return {"household": _format_household(updated)}


# ---------------- DISASTER ALERTS (OFFICIAL) ----------------

VALID_TRANSITIONS = {
    "Draft": "Authority Review",
    "Authority Review": "Approved",
    "Approved": "Published",
}


@app.get("/api/alerts")
def list_alerts(
    area: Optional[str] = None,
    status: Optional[str] = None,
    disaster_type: Optional[str] = None,
    official: Dict[str, Any] = Depends(require_official),
):
    with db_session() as conn:
        query = "SELECT * FROM disaster_alerts WHERE 1=1"
        params: List[Any] = []
        if area and area != "All Areas":
            query += " AND area = ?"
            params.append(area)
        if status and status != "All":
            query += " AND status = ?"
            params.append(status)
        if disaster_type and disaster_type != "All":
            query += " AND disaster_type = ?"
            params.append(disaster_type)
        query += " ORDER BY id DESC"
        rows = conn.execute(query, params).fetchall()
        logs = [
            dict(r)
            for r in conn.execute("SELECT * FROM notification_logs ORDER BY id DESC LIMIT 30").fetchall()
        ]
        return {"alerts": [dict(r) for r in rows], "notification_logs": logs}


@app.post("/api/alerts")
def create_alert(payload: AlertCreate, official: Dict[str, Any] = Depends(require_official)):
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
                description, emergency_instructions, validity_hours, valid_until,
                status, created_by, created_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'Draft', ?, ?)
            """,
            (
                code,
                payload.title,
                payload.disaster_type,
                payload.severity,
                payload.area,
                payload.village,
                payload.description,
                payload.emergency_instructions,
                payload.validity_hours,
                valid_until,
                author,
                now,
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
            raise HTTPException(status_code=404, detail="Alert not found.")
        current_status = alert["status"]
        expected_next = VALID_TRANSITIONS.get(current_status)
        if expected_next != payload.target_status:
            raise HTTPException(
                status_code=400,
                detail=f"Invalid workflow transition: {current_status} -> {payload.target_status}.",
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
            """
            UPDATE disaster_alerts
            SET status = ?, reviewed_by = ?, approved_by = ?, published_at = ?
            WHERE id = ?
            """,
            (payload.target_status, reviewed_by, approved_by, published_at, alert_id),
        )

        if payload.target_status == "Published":
            target_village = alert["village"]
            if target_village and target_village != "All Villages":
                hh_rows = conn.execute(
                    "SELECT * FROM households WHERE village = ?", (target_village,)
                ).fetchall()
            else:
                hh_rows = conn.execute(
                    "SELECT * FROM households WHERE area = ?", (alert["area"],)
                ).fetchall()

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
                        (hh["id"], alert_id, f"Dispatched {alert['alert_code']}: {alert['title']}", actor, now),
                    )

            scope_label = target_village if target_village != "All Villages" else alert["area"]
            for channel, rec in [
                ("SMS", f"{hh_count} registered households in {scope_label}"),
                ("Push", f"{hh_count} web/PWA subscribers in {scope_label}"),
                ("Voice", f"{max(1, vuln_count)} elderly/priority household(s) in {scope_label} (IVR 1077)"),
            ]:
                conn.execute(
                    """
                    INSERT INTO notification_logs (
                        alert_id, channel, recipient_summary, area, status, message, created_at
                    ) VALUES (?, ?, ?, ?, 'Simulated Sent', ?, ?)
                    """,
                    (
                        alert_id,
                        channel,
                        rec,
                        alert["area"],
                        f"[{channel}] {alert['title']} ({alert['severity']} {alert['disaster_type']}): {alert['emergency_instructions'][:120]}",
                        now,
                    ),
                )

            existing_inc = conn.execute(
                "SELECT id FROM incident_locations WHERE kind = 'Incident' AND village = ? AND disaster_type = ?",
                (target_village if target_village != "All Villages" else alert["area"], alert["disaster_type"]),
            ).fetchone()
            if not existing_inc and hh_rows:
                conn.execute(
                    """
                    INSERT INTO incident_locations (
                        name, kind, disaster_type, severity, lat, lng, area, village,
                        capacity, occupied, status, description
                    ) VALUES (?, 'Incident', ?, ?, ?, ?, ?, ?, 0, 0, 'Active', ?)
                    """,
                    (
                        alert["title"],
                        alert["disaster_type"],
                        alert["severity"],
                        hh_rows[0]["lat"],
                        hh_rows[0]["lng"],
                        alert["area"],
                        hh_rows[0]["village"],
                        alert["description"],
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
            raise HTTPException(status_code=404, detail="Alert not found.")
        if alert["status"] != "Published":
            raise HTTPException(status_code=400, detail="Alert must be Published first.")

        if alert["village"] and alert["village"] != "All Villages":
            pending_hh = conn.execute(
                "SELECT * FROM households WHERE village = ? AND response_status = 'Not Yet Contacted'",
                (alert["village"],),
            ).fetchall()
        else:
            pending_hh = conn.execute(
                "SELECT * FROM households WHERE area = ? AND response_status = 'Not Yet Contacted'",
                (alert["area"],),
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
                (hh["id"], alert_id, f"No response within check window for {alert['alert_code']}", now),
            )
            updated_ids.append(hh["household_code"])

        return {
            "marked_no_response": len(updated_ids),
            "household_codes": updated_ids,
            "message": f"Flagged {len(updated_ids)} unacknowledged household(s) as No Response.",
        }


# ---------------- REPORTS & PRIORITY (OFFICIAL) ----------------

@app.get("/api/reports")
def list_reports(
    area: Optional[str] = None,
    category: Optional[str] = None,
    official: Dict[str, Any] = Depends(require_official),
):
    with db_session() as conn:
        query = "SELECT * FROM citizen_reports WHERE 1=1"
        params: List[Any] = []
        if area and area != "All Areas":
            query += " AND area = ?"
            params.append(area)
        if category and category != "All":
            query += " AND ai_suggested_category = ?"
            params.append(category)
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
        conn.execute(
            "UPDATE citizen_reports SET verification_status = ? WHERE id = ?",
            (payload.verification_status, report_id),
        )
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
    area: Optional[str] = None,
    official: Dict[str, Any] = Depends(require_official),
):
    with db_session() as conn:
        hh_q = "SELECT * FROM households"
        rep_q = "SELECT * FROM citizen_reports"
        params_hh: List[Any] = []
        params_rep: List[Any] = []
        if area and area != "All Areas":
            hh_q += " WHERE area = ?"
            rep_q += " WHERE area = ?"
            params_hh.append(area)
            params_rep.append(area)

        households = [_format_household(r) for r in conn.execute(hh_q, params_hh).fetchall()]
        reports = [dict(r) for r in conn.execute(rep_q + " ORDER BY id DESC", params_rep).fetchall()]
        alerts = [dict(r) for r in conn.execute("SELECT * FROM disaster_alerts ORDER BY id DESC").fetchall()]
        volunteers = [dict(r) for r in conn.execute("SELECT * FROM volunteers ORDER BY id ASC").fetchall()]
        tasks = [dict(r) for r in conn.execute("SELECT * FROM volunteer_tasks ORDER BY id DESC").fetchall()]

        priorities = [calculate_household_priority(hh, alerts) for hh in households]
        priorities.sort(key=lambda p: p["priority_score"], reverse=True)

        dup_map: Dict[str, List[Dict[str, Any]]] = {}
        for r in reports:
            gid = r.get("duplicate_group_id") or ""
            if gid:
                dup_map.setdefault(gid, []).append(r)

        duplicate_groups = [
            {
                "group_id": gid,
                "category": items[0]["ai_suggested_category"],
                "village": items[0]["village"],
                "area": items[0]["area"],
                "count": len(items),
                "reports": items,
            }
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


# ---------------- VOLUNTEERS & RESCUE TASKS (OFFICIAL) ----------------

@app.get("/api/volunteers")
def list_volunteers(
    area: Optional[str] = None,
    official: Dict[str, Any] = Depends(require_official),
):
    with db_session() as conn:
        query = "SELECT * FROM volunteers WHERE 1=1"
        params: List[Any] = []
        if area and area != "All Areas":
            query += " AND assigned_area = ?"
            params.append(area)
        query += " ORDER BY id ASC"
        vols = [dict(r) for r in conn.execute(query, params).fetchall()]
        tasks = [dict(r) for r in conn.execute("SELECT * FROM volunteer_tasks").fetchall()]
        for v in vols:
            v["active_tasks"] = sum(
                1 for t in tasks if t["assigned_volunteer_id"] == v["id"] and t["status"] != "Completed"
            )
            v["completed_tasks"] = sum(
                1 for t in tasks if t["assigned_volunteer_id"] == v["id"] and t["status"] == "Completed"
            )
        return {"volunteers": vols}


@app.get("/api/tasks")
def list_tasks(
    area: Optional[str] = None,
    status: Optional[str] = None,
    official: Dict[str, Any] = Depends(require_official),
):
    with db_session() as conn:
        query = """
            SELECT vt.*, v.name as volunteer_name, v.verification_status as volunteer_verified,
                   h.head_name as household_name, h.household_code, h.response_status as household_status
            FROM volunteer_tasks vt
            LEFT JOIN volunteers v ON vt.assigned_volunteer_id = v.id
            LEFT JOIN households h ON vt.household_id = h.id
            WHERE 1=1
        """
        params: List[Any] = []
        if area and area != "All Areas":
            query += " AND vt.area = ?"
            params.append(area)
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
            if not vol:
                raise HTTPException(status_code=404, detail="Volunteer not found.")
            if vol["verification_status"] != "Verified":
                raise HTTPException(status_code=400, detail="Only Verified volunteers can be assigned.")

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
                code,
                payload.household_id,
                payload.report_id,
                payload.alert_id,
                payload.title,
                payload.location,
                payload.area,
                payload.assistance_description,
                payload.priority,
                payload.assigned_volunteer_id,
                now,
                now,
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
            raise HTTPException(status_code=404, detail="Task not found.")

        new_status = payload.status or existing["status"]
        new_vol_id = (
            payload.assigned_volunteer_id
            if payload.assigned_volunteer_id is not None
            else existing["assigned_volunteer_id"]
        )
        new_notes = (
            payload.follow_up_notes
            if payload.follow_up_notes is not None
            else existing["follow_up_notes"]
        )

        if new_vol_id is not None:
            vol = conn.execute("SELECT * FROM volunteers WHERE id = ?", (new_vol_id,)).fetchone()
            if not vol or vol["verification_status"] != "Verified":
                raise HTTPException(status_code=400, detail="Assigned volunteer must be Verified.")

        conn.execute(
            """
            UPDATE volunteer_tasks
            SET status = ?, assigned_volunteer_id = ?, follow_up_notes = ?, updated_at = ?
            WHERE id = ?
            """,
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
                ) VALUES (?, ?, ?, 'Rescue Field Visit', ?, ?, ?)
                """,
                (
                    hh_id,
                    existing["alert_id"],
                    payload.household_status_update,
                    new_notes or f"Field visit updated status to {payload.household_status_update}",
                    official["full_name"],
                    now,
                ),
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


# ---------------- MAP & COMMAND OVERVIEW (OFFICIAL) ----------------

@app.get("/api/map")
def get_map_data(area: Optional[str] = None, official: Dict[str, Any] = Depends(require_official)):
    with db_session() as conn:
        hh_q = "SELECT * FROM households"
        loc_q = "SELECT * FROM incident_locations"
        rep_q = "SELECT * FROM citizen_reports"
        vol_q = "SELECT * FROM volunteers"
        params: List[Any] = []
        if area and area != "All Areas":
            hh_q += " WHERE area = ?"
            loc_q += " WHERE area = ?"
            rep_q += " WHERE area = ?"
            vol_q += " WHERE assigned_area = ?"
            params = [area]

        return {
            "center": {"lat": 16.53, "lng": 81.65},
            "households": [_format_household(r) for r in conn.execute(hh_q, params).fetchall()],
            "locations": [dict(r) for r in conn.execute(loc_q, params).fetchall()],
            "reports": [dict(r) for r in conn.execute(rep_q, params).fetchall()],
            "volunteers": [dict(r) for r in conn.execute(vol_q, params).fetchall()],
            "published_alerts": [
                dict(r) for r in conn.execute("SELECT * FROM disaster_alerts WHERE status = 'Published'").fetchall()
            ],
        }


@app.get("/api/dashboard/overview")
def get_dashboard_overview(area: Optional[str] = None, official: Dict[str, Any] = Depends(require_official)):
    with db_session() as conn:
        hh_q = "SELECT * FROM households"
        al_q = "SELECT * FROM disaster_alerts"
        rep_q = "SELECT * FROM citizen_reports"
        vol_q = "SELECT * FROM volunteers"
        pkt_q = "SELECT * FROM offline_packets"
        call_q = "SELECT * FROM helpline_calls"
        params: List[Any] = []

        if area and area != "All Areas":
            hh_q += " WHERE area = ?"
            al_q += " WHERE area = ?"
            rep_q += " WHERE area = ?"
            vol_q += " WHERE assigned_area = ?"
            pkt_q += " WHERE area = ?"
            call_q += " WHERE area = ?"
            params = [area]

        households = [_format_household(r) for r in conn.execute(hh_q, params).fetchall()]
        alerts = [dict(r) for r in conn.execute(al_q + " ORDER BY id DESC", params).fetchall()]
        reports = [dict(r) for r in conn.execute(rep_q + " ORDER BY id DESC", params).fetchall()]
        volunteers = [dict(r) for r in conn.execute(vol_q + " ORDER BY id ASC", params).fetchall()]
        offline_pkts = [dict(r) for r in conn.execute(pkt_q + " ORDER BY id DESC", params).fetchall()]
        calls = [dict(r) for r in conn.execute(call_q + " ORDER BY id DESC", params).fetchall()]

        published_alerts = [a for a in alerts if a["status"] == "Published"]
        confirmed_safe = sum(1 for h in households if h["response_status"] == "Confirmed Safe")
        assistance_req = sum(1 for h in households if h["response_status"] == "Assistance Required")
        no_response = sum(1 for h in households if h["response_status"] == "No Response")
        not_contacted = sum(1 for h in households if h["response_status"] == "Not Yet Contacted")

        villages: Dict[str, Dict[str, Any]] = {}
        for h in households:
            v = h["village"]
            if v not in villages:
                villages[v] = {
                    "village": v,
                    "Confirmed Safe": 0,
                    "Assistance Required": 0,
                    "No Response": 0,
                    "Not Yet Contacted": 0,
                }
            villages[v][h["response_status"]] += 1

        priorities = [calculate_household_priority(hh, alerts) for hh in households]
        priorities.sort(key=lambda p: p["priority_score"], reverse=True)

        return {
            "metrics": {
                "active_alerts": len(published_alerts),
                "need_help": assistance_req,
                "no_response": no_response,
                "confirmed_safe": confirmed_safe,
                "not_yet_contacted": not_contacted,
                "total_households": len(households),
                "pending_reports": sum(1 for r in reports if r["verification_status"] == "Pending"),
                "offline_relay_count": len(offline_pkts),
                "helpline_call_count": len(calls),
                "available_volunteers": sum(
                    1 for v in volunteers if v["verification_status"] == "Verified" and v["availability"] == "Available"
                ),
            },
            "recent_alerts": alerts[:4],
            "response_by_village": list(villages.values()),
            "top_priorities": priorities[:4],
            "recent_offline_packets": offline_pkts[:4],
            "recent_calls": calls[:4],
        }
