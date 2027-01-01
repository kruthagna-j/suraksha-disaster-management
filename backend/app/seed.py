import json
from datetime import datetime, timedelta
from app.database import db_session, init_db
from app.ai_engine import classify_report_text, recompute_duplicate_groups
from app.auth import hash_password
from app.locations import ensure_lgd_loaded, get_district_approx_coords


def _iso(dt: datetime) -> str:
    return dt.strftime("%Y-%m-%d %H:%M:%S")


def ensure_official_accounts() -> None:
    now_str = _iso(datetime.now())
    accounts = [
        (
            "officer@suraksha.gov.in",
            "Admin@2026!",
            "Rajesh Sharma",
            "District Authority",
            "District Disaster Management Officer",
            "All Telangana Districts",
            "DDMA-TG-001",
            "+91-98490-00001",
        ),
        (
            "imd@suraksha.gov.in",
            "Imd@2026!",
            "Dr. Meenakshi Rao",
            "IMD / Weather",
            "Senior Meteorologist — Weather Warning Division",
            "All Telangana Districts",
            "IMD-TG-104",
            "+91-98490-00002",
        ),
        (
            "rescue@suraksha.gov.in",
            "Rescue@2026!",
            "Cmdr. Vikram Singh",
            "Rescue / NDRF-SDRF",
            "Rescue Team Coordinator",
            "All Telangana Districts",
            "NDRF-TG-07",
            "+91-98490-00003",
        ),
    ]
    with db_session() as conn:
        for email, pwd, name, dept, desig, area, badge, phone in accounts:
            exists = conn.execute(
                "SELECT id FROM official_accounts WHERE email = ?", (email,)
            ).fetchone()
            if not exists:
                conn.execute(
                    """
                    INSERT INTO official_accounts (
                        email, password_hash, full_name, department, designation,
                        operating_area, badge_id, phone, is_active, created_at
                    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 1, ?)
                    """,
                    (email, hash_password(pwd), name, dept, desig, area, badge, phone, now_str),
                )


def ensure_volunteer_pins() -> None:
    """Assign default demo login PIN '1234' (scrypt-hashed) to volunteers created before PIN login existed."""
    with db_session() as conn:
        rows = conn.execute("SELECT id FROM volunteers WHERE pin_hash IS NULL OR pin_hash = ''").fetchall()
        for r in rows:
            conn.execute(
                "UPDATE volunteers SET pin_hash = ?, is_active = 1 WHERE id = ?",
                (hash_password("1234"), r["id"]),
            )


def clear_all_cases() -> None:
    """Remove all family, report, warning, call, relay, visit, and emergency location records.
    Preserves official LGD location data, officer login accounts, active sessions, and rescue workers.
    """
    init_db()
    with db_session() as conn:
        for t in [
            "helpline_calls",
            "offline_packets",
            "notification_logs",
            "volunteer_tasks",
            "household_responses",
            "citizen_reports",
            "disaster_alerts",
            "incident_locations",
            "households",
        ]:
            conn.execute(f"DELETE FROM {t};")
            conn.execute("DELETE FROM sqlite_sequence WHERE name = ?;", (t,))


def reset_and_seed_demo() -> None:
    init_db()
    ensure_lgd_loaded()
    now = datetime.now()

    # Preserve auth_sessions & official_accounts so resetting sample records never logs the officer out.
    with db_session() as conn:
        tables = [
            "helpline_calls",
            "offline_packets",
            "notification_logs",
            "volunteer_tasks",
            "household_responses",
            "citizen_reports",
            "disaster_alerts",
            "incident_locations",
            "volunteers",
            "households",
            "users",
        ]
        for t in tables:
            conn.execute(f"DELETE FROM {t};")
            conn.execute("DELETE FROM sqlite_sequence WHERE name = ?;", (t,))

        # 1. Sample Registered Families (placed in real Telangana LGD Districts/Mandals/Villages)
        families = [
            # (code, name, age, house_address, d_code, d_name, m_code, m_name, v_code, v_name, phone, members, extra_help, risk, status, need, notes)
            ("HH-101", "Sample Family 1 (Venkata Rao)", 46, "H.No. 2-4-15, Main Road, near Panchayat Office",
             "507", "Hyderabad", "4502", "Amberpet", "927773", "Amberpet",
             "+91-90000-10101", 4, [], "Moderate", "Confirmed Safe", "", "Confirmed safe on the website."),
            ("HH-102", "Sample Family 2 (Padmavathi S.)", 54, "H.No. 8-1-22, Temple Lane, near Bus Stop",
             "507", "Hyderabad", "4497", "Ameerpet", "927758", "Ameerpet",
             "+91-90000-10102", 3, [], "Moderate", "Confirmed Safe", "", "Safe indoors with supplies."),
            ("HH-103", "Sample Family 3 (Subbaiah G.)", 72, "H.No. 1-5-8, River Road, near Anganwadi",
             "690", "Bhadradri Kothagudem", "6267", "Allapalli", "579411", "Allapalli",
             "+91-90000-10103", 2, ["Elderly (65+)", "Needs Medical Power"], "High",
             "Assistance Required", "Needs backup battery for oxygen machine", "Needs power backup during heavy rain."),
            ("HH-104", "Sample Family 4 (Lakshmi Devi)", 68, "H.No. 3-2-14, School Street, near Water Tank",
             "720", "Mulugu", "4685", "Eturunagaram", "577906", "Akulavari Ghanpur",
             "+91-90000-10104", 1, ["Elderly (65+)", "Lives Alone", "Needs Mobility Help"], "High",
             "Not Yet Contacted", "", "68-year-old living alone; priority check during heavy rain."),
            ("HH-105", "Sample Family 5 (Ramesh Babu)", 39, "H.No. 4-1-31, Market Road",
             "509", "Khammam", "4765", "Bonakal", "579844", "Bonakal",
             "+91-90000-10105", 5, [], "Moderate", "Not Yet Contacted", "", "Registered during village survey."),
            ("HH-106", "Sample Family 6 (Anitha Kumari)", 34, "H.No. 5-3-19, Primary School Lane",
             "509", "Khammam", "4760", "Chinthakani", "579737", "Ananthasagar",
             "+91-90000-10106", 4, ["Infant"], "Moderate", "Confirmed Safe", "", "Stayed safely at relative's concrete house."),
            ("HH-107", "Sample Family 7 (Srinivasulu K.)", 61, "H.No. 2-1-102, Canal Road",
             "522", "Warangal", "4712", "Chennaraopet", "578485", "Chennaraopet",
             "+91-90000-10107", 2, ["Low-Lying Area"], "High", "No Response", "", "Did not reply to the safety check."),
            ("HH-108", "Sample Family 8 (Meerabai P.)", 70, "H.No. 1-2-7, Old Post Office Street",
             "514", "Nalgonda", "4660", "Anumula", "577411", "Annaram",
             "+91-90000-10108", 2, ["Elderly (65+)", "Difficulty Seeing"], "Moderate",
             "Assistance Required", "Needs wheelchair transport to shelter", "Requested transport through 1077 helpline."),
            ("HH-109", "Sample Family 9 (Prakash Reddy)", 42, "H.No. 6-4-44, Station Road",
             "508", "Karimnagar", "4424", "Choppadandi", "572241", "Arnakonda",
             "+91-90000-10109", 4, [], "Low", "Confirmed Safe", "", "Safe and dry at home."),
            ("HH-110", "Sample Family 10 (Savitriamma M.)", 66, "H.No. 1-4-11, Near Village Well",
             "501", "Adilabad", "6221", "Adilabad Rural", "569005", "Ankapur",
             "+91-90000-10110", 1, ["Elderly (65+)", "Lives Alone"], "High",
             "No Response", "", "No reply to the rain warning phone call."),
        ]

        for idx, f in enumerate(families):
            coords = get_district_approx_coords(f[5])
            lat = round(coords["lat"] + (idx % 3 - 1) * 0.015, 5)
            lng = round(coords["lng"] + (idx % 2 - 0.5) * 0.018, 5)
            conn.execute(
                """
                INSERT INTO households (
                    household_code, head_name, age, address, village, area,
                    state_code, state_name, district_code, district_name,
                    mandal_code, mandal_name, village_code, village_name, house_address,
                    phone, members_count, vulnerability_indicators, location_risk,
                    response_status, assistance_need, lat, lng, notes, last_updated
                ) VALUES (?, ?, ?, ?, ?, ?, '36', 'Telangana', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                """,
                (
                    f[0], f[1], f[2], f[3], f[9], f[5],
                    f[4], f[5], f[6], f[7], f[8], f[9], f[3],
                    f[10], f[11], json.dumps(f[12]), f[13],
                    f[14], f[15], lat, lng, f[16], _iso(now - timedelta(minutes=25 + idx * 12)),
                ),
            )

        lakshmi_id = conn.execute(
            "SELECT id FROM households WHERE household_code = 'HH-104'"
        ).fetchone()["id"]

        # 2. Assigned Rescue Workers / Volunteers (real Telangana districts & mandals)
        vols = [
            ("VOL-01", "Arun Kumar", "+91-90000-30001", "Mulugu", "Eturunagaram", "720", "Mulugu", "4685", "Eturunagaram",
             "Available", "Verified", "Water Rescue, First Aid, Helping Elderly Families"),
            ("VOL-02", "Priya Nair", "+91-90000-30002", "Bhadradri Kothagudem", "Allapalli", "690", "Bhadradri Kothagudem", "6267", "Allapalli",
             "Available", "Verified", "First Aid, Telugu and Hindi Translation"),
            ("VOL-03", "Ravi Teja", "+91-90000-30003", "Nalgonda", "Anumula", "514", "Nalgonda", "4660", "Anumula",
             "On Task", "Verified", "Transport to Shelters, Emergency Supplies"),
            ("VOL-04", "Meena Kumari", "+91-90000-30004", "Khammam", "Bonakal", "509", "Khammam", "4765", "Bonakal",
             "Available", "Verified", "Door-to-Door Safety Checks, Shelter Support"),
            ("VOL-05", "Karthik Rao", "+91-90000-30005", "Hyderabad", "Amberpet", "507", "Hyderabad", "4502", "Amberpet",
             "Available", "Verified", "Heat Relief & Drinking Water Support"),
            ("VOL-06", "Deepak S.", "+91-90000-30006", "Warangal", "Chennaraopet", "522", "Warangal", "4712", "Chennaraopet",
             "Offline", "Pending", "Food & Supply Delivery"),
        ]
        for idx, v in enumerate(vols):
            coords = get_district_approx_coords(v[6])
            conn.execute(
                """
                INSERT INTO volunteers (
                    volunteer_code, name, phone, assigned_area, village,
                    state_code, state_name, district_code, district_name, mandal_code, mandal_name,
                    availability, verification_status, skills, lat, lng, pin_hash, is_active
                ) VALUES (?, ?, ?, ?, ?, '36', 'Telangana', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1)
                """,
                (
                    v[0], v[1], v[2], v[3], v[4], v[5], v[6], v[7], v[8],
                    v[9], v[10], v[11], round(coords["lat"] + 0.01, 5), round(coords["lng"] - 0.01, 5),
                    hash_password("1234"),
                ),
            )

        # 3. Reference users table
        users_data = [
            ("Rajesh Sharma", "Authority", "District Disaster Management Officer", "All Telangana Districts",
             "+91-98490-00001", "officer@suraksha.gov.in", None, None),
            ("Arun Kumar", "Volunteer", "Verified Rescue Worker", "Mulugu",
             "+91-90000-30001", "arun.kumar@suraksha.local", 1, None),
            ("Sample Family 4", "Citizen", "Registered Family (HH-104)", "Mulugu",
             "+91-90000-10104", "family104@suraksha.local", None, lakshmi_id),
        ]
        for u in users_data:
            conn.execute(
                """
                INSERT INTO users (name, role, title, area, phone, email, volunteer_id, household_id)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?)
                """,
                u,
            )

        # 4. Official Warnings (real Telangana LGD districts)
        alerts_data = [
            (
                "ALT-201",
                "Heavy Rain & Flood Warning — Low-Lying Areas in Bhadradri Kothagudem",
                "Flood", "High", "Bhadradri Kothagudem", "All Villages",
                "690", "Bhadradri Kothagudem", "", "", "", "",
                "Heavy upstream rain has raised stream and river water levels near Allapalli and neighboring mandals.",
                "Move to the nearest elevated shelter immediately if water enters your home. Keep drinking water, a torch, and medicines ready.",
                24, _iso(now + timedelta(hours=20)), "Published",
                "Dr. Meenakshi Rao (IMD / Weather)", "Rajesh Sharma", "Rajesh Sharma",
                _iso(now - timedelta(hours=4)), _iso(now - timedelta(hours=3, minutes=30)),
            ),
            (
                "ALT-202",
                "Extreme Heat Safety Advisory — Hyderabad District",
                "Heatwave", "Low", "Hyderabad", "All Villages",
                "507", "Hyderabad", "", "", "", "",
                "Daytime temperatures are expected above 41°C across parts of Hyderabad.",
                "Drink plenty of water and avoid outdoor work between 11 AM and 4 PM. Let officers know you are safe using the website or by calling 1077.",
                36, _iso(now + timedelta(hours=30)), "Published",
                "Dr. Meenakshi Rao (IMD / Weather)", "Rajesh Sharma", "Rajesh Sharma",
                _iso(now - timedelta(hours=6)), _iso(now - timedelta(hours=5)),
            ),
            (
                "ALT-203",
                "Strong Wind & Heavy Rain Watch — Mulugu District",
                "Cyclone", "Medium", "Mulugu", "All Villages",
                "720", "Mulugu", "4685", "Eturunagaram", "", "",
                "Weather forecast shows strong winds and heavy showers around Eturunagaram mandal.",
                "Stay indoors away from windows and avoid flooded roads or fallen power lines.",
                18, _iso(now + timedelta(hours=18)), "Authority Review",
                "Dr. Meenakshi Rao (IMD / Weather)", "", "",
                _iso(now - timedelta(minutes=50)), "",
            ),
        ]
        for a in alerts_data:
            conn.execute(
                """
                INSERT INTO disaster_alerts (
                    alert_code, title, disaster_type, severity, area, village,
                    state_code, state_name, district_code, district_name,
                    mandal_code, mandal_name, village_code, village_name,
                    description, emergency_instructions, validity_hours, valid_until,
                    status, created_by, reviewed_by, approved_by, created_at, published_at
                ) VALUES (?, ?, ?, ?, ?, ?, '36', 'Telangana', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                """,
                a,
            )

        # 5. Emergency Reports Received from the Public
        raw_reports = [
            ("REP-301", "Sample Reporter A", "Citizen", "+91-90000-22001",
             "720", "Mulugu", "4685", "Eturunagaram", "577906", "Akulavari Ghanpur",
             "Main Road near bus stand",
             "Strong storm winds knocked down a tree and blocked the road near Akulavari Ghanpur.",
             "Road blockage", "Pending", _iso(now - timedelta(minutes=42))),
            ("REP-302", "Arun Kumar", "Volunteer", "+91-90000-30001",
             "690", "Bhadradri Kothagudem", "6267", "Allapalli", "579411", "Allapalli",
             "Near Anganwadi lane",
             "Rising flood water on low-lying lane in Allapalli; elderly families need a safety check.",
             "Flood", "Verified", _iso(now - timedelta(minutes=28))),
            ("REP-303", "Sample Reporter B", "Citizen", "+91-90000-22003",
             "690", "Bhadradri Kothagudem", "6267", "Allapalli", "579411", "Allapalli",
             "Lower street near drain",
             "Rainwater overflowing the drain and flooding the road in Allapalli.",
             "Flood", "Pending", _iso(now - timedelta(minutes=16))),
            ("REP-304", "Sample Reporter C", "Citizen", "+91-90000-22004",
             "522", "Warangal", "4712", "Chennaraopet", "578485", "Chennaraopet",
             "Near culvert crossing",
             "Fallen electric pole and road blocked near Chennaraopet crossing.",
             "Road blockage", "Pending", _iso(now - timedelta(minutes=55))),
        ]

        for r in raw_reports:
            coords = get_district_approx_coords(r[5])
            ai = classify_report_text(r[11], r[9], r[5])
            conn.execute(
                """
                INSERT INTO citizen_reports (
                    report_code, reporter_name, reporter_role, phone, village, area,
                    state_code, state_name, district_code, district_name,
                    mandal_code, mandal_name, village_code, village_name, house_address,
                    lat, lng, description, reported_category, ai_suggested_category,
                    ai_severity, ai_explanation, ai_confidence, is_flagged_incomplete,
                    flag_reason, verification_status, created_at
                ) VALUES (?, ?, ?, ?, ?, ?, '36', 'Telangana', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                """,
                (
                    r[0], r[1], r[2], r[3], r[9], r[5],
                    r[4], r[5], r[6], r[7], r[8], r[9], r[10],
                    coords["lat"], coords["lng"], r[11], r[12],
                    ai["ai_suggested_category"], ai["ai_severity"], ai["ai_explanation"],
                    ai["ai_confidence"], ai["is_flagged_incomplete"], ai["flag_reason"],
                    r[13], r[14],
                ),
            )
        recompute_duplicate_groups(conn)

        # 6. History of Family Safety Updates
        responses_seed = [
            (1, None, "Confirmed Safe", "Citizen Website", "Family confirmed they are safe at home.", "Sample Family 1", _iso(now - timedelta(minutes=45))),
            (2, None, "Confirmed Safe", "Text Message (SMS)", "SAFE", "Sample Family 2", _iso(now - timedelta(minutes=38))),
            (3, None, "Assistance Required", "Offline Mesh Relay", "Relayed by Volunteer Arun: needs backup battery for oxygen machine.", "Sample Family 3", _iso(now - timedelta(minutes=25))),
            (6, None, "Confirmed Safe", "Citizen Website", "Safe at relative's house.", "Sample Family 6", _iso(now - timedelta(minutes=20))),
            (8, None, "Assistance Required", "Voice Helpline (1077)", "Pressed 2 for wheelchair transport.", "Sample Family 8", _iso(now - timedelta(minutes=50))),
            (9, None, "Confirmed Safe", "Citizen Website", "All family members safe.", "Sample Family 9", _iso(now - timedelta(hours=1))),
            (10, None, "No Response", "System", "Family has not responded to the safety check.", "SURAKSHA Monitor", _iso(now - timedelta(hours=2))),
        ]
        for hr in responses_seed:
            conn.execute(
                """
                INSERT INTO household_responses (
                    household_id, alert_id, status, response_channel, message, updated_by, created_at
                ) VALUES (?, ?, ?, ?, ?, ?, ?)
                """,
                hr,
            )

        # 7. Rescue Team Visits
        tasks_seed = [
            (
                "TSK-401", 8, None, None,
                "Rescue Team's Visit to Sample Family 8 (Meerabai P.)",
                "H.No. 1-2-7, Old Post Office Street, Annaram, Anumula, Nalgonda", "Nalgonda",
                "Help resident travel safely to the shelter with wheelchair support.",
                "High", 3, "In Progress",
                "Assigned rescue worker Ravi Teja is on the way.",
                _iso(now - timedelta(minutes=40)), _iso(now - timedelta(minutes=15)),
            ),
            (
                "TSK-402", 10, None, None,
                "Rescue Team's Visit to Sample Family 10 (Savitriamma M.)",
                "H.No. 1-4-11, Near Village Well, Ankapur, Adilabad Rural, Adilabad", "Adilabad",
                "Check on elderly resident living alone who has not replied to the safety check.",
                "High", None, "Pending", "",
                _iso(now - timedelta(minutes=30)), _iso(now - timedelta(minutes=30)),
            ),
        ]
        for t in tasks_seed:
            conn.execute(
                """
                INSERT INTO volunteer_tasks (
                    task_code, household_id, report_id, alert_id, title, location, area,
                    assistance_description, priority, assigned_volunteer_id, status,
                    follow_up_notes, created_at, updated_at
                ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                """,
                t,
            )

        # 8. Safe Shelters & Reported Emergency Locations (approximate district coordinates)
        locations_seed = [
            ("Example Shelter — Allapalli Govt School Hall", "Shelter", "Flood", "Low",
             "690", "Bhadradri Kothagudem", "6267", "Allapalli", "579411", "Allapalli",
             220, 48, "Open", "Sample elevated shelter record — verify locally before opening."),
            ("Example Shelter — Eturunagaram Community Hall", "Shelter", "Flood", "Low",
             "720", "Mulugu", "4685", "Eturunagaram", "577906", "Akulavari Ghanpur",
             180, 32, "Open", "Sample shelter record for Mulugu district."),
            ("Example Aid Point — Amberpet Health Center", "Assistance Point", "Heatwave", "Low",
             "507", "Hyderabad", "4502", "Amberpet", "927773", "Amberpet",
             120, 20, "Open", "Sample cooling and drinking water aid point."),
            ("Example Reported Flooding — Allapalli Low Lane", "Incident", "Flood", "High",
             "690", "Bhadradri Kothagudem", "6267", "Allapalli", "579411", "Allapalli",
             0, 0, "Active", "Reported waterlogging along low-lying lane."),
        ]
        for loc in locations_seed:
            coords = get_district_approx_coords(loc[5])
            conn.execute(
                """
                INSERT INTO incident_locations (
                    name, kind, disaster_type, severity, lat, lng, area, village,
                    state_code, state_name, district_code, district_name,
                    mandal_code, mandal_name, village_code, village_name,
                    capacity, occupied, status, description
                ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, '36', 'Telangana', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                """,
                (
                    loc[0], loc[1], loc[2], loc[3], coords["lat"], coords["lng"], loc[5], loc[9],
                    loc[4], loc[5], loc[6], loc[7], loc[8], loc[9], loc[10], loc[11], loc[12], loc[13],
                ),
            )

        # 9. History of Warnings and Messages Sent
        logs_seed = [
            (
                1, "Text Message (SMS)", "Registered families in Bhadradri Kothagudem", "Bhadradri Kothagudem",
                "Simulated Sent",
                "Heavy Rain & Flood Warning: Move to a safe elevated shelter if water enters your home.",
                _iso(now - timedelta(hours=3, minutes=28)),
            ),
            (
                1, "Voice Call (1077)", "Elderly families in Bhadradri Kothagudem", "Bhadradri Kothagudem",
                "Simulated Delivered",
                "Recorded Telugu and Hindi voice warning for Bhadradri Kothagudem district.",
                _iso(now - timedelta(hours=3, minutes=25)),
            ),
        ]
        for lg in logs_seed:
            conn.execute(
                """
                INSERT INTO notification_logs (
                    alert_id, channel, recipient_summary, area, status, message, created_at
                ) VALUES (?, ?, ?, ?, ?, ?, ?)
                """,
                lg,
            )

        # 10. Sample Message Sent Through a Volunteer + Sample 1077 Phone Call
        conn.execute(
            """
            INSERT INTO offline_packets (
                packet_id, sender_name, household_code, phone, village, area,
                state_code, state_name, district_code, district_name,
                mandal_code, mandal_name, village_code, village_name, house_address,
                lat, lng, signal_status, need_tag, message, channel, hop_path, relayed_by,
                checksum, origin_created_at, synced_at, status
            ) VALUES (?, ?, ?, ?, ?, ?, '36', 'Telangana', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            """,
            (
                "SRK-DEMO-01", "Sample Family 3 (Subbaiah G.)", "HH-103", "+91-90000-10103",
                "Allapalli", "Bhadradri Kothagudem",
                "690", "Bhadradri Kothagudem", "6267", "Allapalli", "579411", "Allapalli",
                "H.No. 1-5-8, River Road, near Anganwadi",
                17.5513, 80.6197,
                "Assistance Required", "Medical Help", "Power cut — needs backup battery for oxygen machine.",
                "Offline Mesh Relay", "Family QR Code -> Arun Kumar (Volunteer) -> Emergency Desk",
                "Arun Kumar (VOL-01)", "A71C",
                _iso(now - timedelta(minutes=34)), _iso(now - timedelta(minutes=25)), "Acknowledged",
            ),
        )

        conn.execute(
            """
            INSERT INTO helpline_calls (
                call_code, caller_phone, caller_name, household_code, village, area,
                state_code, state_name, district_code, district_name,
                mandal_code, mandal_name, village_code, village_name, house_address,
                helpline_number, language, keypress_choice, intent, notes, status, created_at
            ) VALUES (?, ?, ?, ?, ?, ?, '36', 'Telangana', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            """,
            (
                "CALL-501", "+91-90000-10108", "Sample Family 8 (Meerabai P.)", "HH-108",
                "Annaram", "Nalgonda",
                "514", "Nalgonda", "4660", "Anumula", "577411", "Annaram",
                "H.No. 1-2-7, Old Post Office Street",
                "1077", "Telugu", "2",
                "Family Has Requested Emergency Help (1077 Call)",
                "Pressed 2 on keypad phone — requested wheelchair transport.",
                "Dispatched", _iso(now - timedelta(minutes=52)),
            ),
        )

    ensure_official_accounts()
