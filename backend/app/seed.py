import json
from datetime import datetime, timedelta
from app.database import db_session, init_db
from app.ai_engine import classify_report_text, recompute_duplicate_groups
from app.auth import hash_password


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
            "All Areas",
            "DDMA-AP-001",
            "+91-98490-00001",
        ),
        (
            "imd@suraksha.gov.in",
            "Imd@2026!",
            "Dr. Meenakshi Rao",
            "IMD / Weather",
            "Senior Meteorologist — Cyclone Warning Division",
            "All Areas",
            "IMD-CWD-104",
            "+91-98490-00002",
        ),
        (
            "rescue@suraksha.gov.in",
            "Rescue@2026!",
            "Cmdr. Vikram Singh",
            "Rescue / NDRF-SDRF",
            "Field Rescue & Response Coordinator",
            "All Areas",
            "NDRF-10BN-07",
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


def reset_and_seed_demo() -> None:
    init_db()
    now = datetime.now()

    with db_session() as conn:
        tables = [
            "auth_sessions",
            "official_accounts",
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

        # 1. Households (Coastal Delta & Godavari Demonstration Region)
        households_data = [
            (
                "HH-101", "Venkata Rao", 46, "22 Main Bazar Street", "Kaveripuram",
                "Coastal Delta Zone", "+91-98480-10101", 4, [], "Moderate",
                "Confirmed Safe", "", 16.5142, 81.5230,
                "Confirmed safety via Citizen Website.", _iso(now - timedelta(minutes=45))
            ),
            (
                "HH-102", "Padmavathi S.", 54, "8 Temple Lane", "Kaveripuram",
                "Coastal Delta Zone", "+91-98480-10102", 3, [], "Moderate",
                "Confirmed Safe", "", 16.5150, 81.5198,
                "Family stocked with 48-hour emergency supplies.", _iso(now - timedelta(minutes=38))
            ),
            (
                "HH-103", "Subbaiah G.", 72, "5 Fisherman Colony", "Kaveripuram",
                "Coastal Delta Zone", "+91-98480-10103", 2,
                ["Elderly (65+)", "Chronic Medical Need"], "Coastal Low-Lying",
                "Assistance Required", "Needs backup battery for oxygen concentrator",
                16.5095, 81.5270, "Requires regular medical power support.", _iso(now - timedelta(minutes=25))
            ),
            (
                "HH-104", "Lakshmi Devi", 68, "14 Canal Bank Road", "Kaveripuram",
                "Coastal Delta Zone", "+91-98480-10104", 1,
                ["Elderly (65+)", "Mobility Assistance", "Lives Alone"], "Coastal Low-Lying",
                "Not Yet Contacted", "", 16.5118, 81.5205,
                "68-year-old resident living alone near eastern canal embankment. Priority check during cyclones.",
                _iso(now - timedelta(hours=2))
            ),
            (
                "HH-105", "Ramesh Babu", 39, "31 Panchayat Road", "Kaveripuram",
                "Coastal Delta Zone", "+91-98480-10105", 5, [], "Moderate",
                "Not Yet Contacted", "", 16.5168, 81.5222,
                "Registered via village panchayat drive.", _iso(now - timedelta(hours=3))
            ),
            (
                "HH-106", "Anitha Kumari", 34, "19 School Cross Road", "Kaveripuram",
                "Coastal Delta Zone", "+91-98480-10106", 4, ["Infant"], "Moderate",
                "Confirmed Safe", "", 16.5175, 81.5260,
                "Moved to relative's concrete home.", _iso(now - timedelta(minutes=20))
            ),
            (
                "HH-107", "Srinivasulu K.", 61, "102 Riverfront Layout", "Narsapur",
                "Coastal Delta Zone", "+91-98480-10107", 2, ["Floodplain Zone"], "Floodplain",
                "No Response", "", 16.4375, 81.6930,
                "No acknowledgment to preliminary coastal advisory.", _iso(now - timedelta(hours=1, minutes=15))
            ),
            (
                "HH-108", "Meerabai P.", 70, "7 Ferry Ghat Road", "Narsapur",
                "Coastal Delta Zone", "+91-98480-10108", 2,
                ["Elderly (65+)", "Visual Impairment"], "Coastal Low-Lying",
                "Assistance Required", "Needs wheelchair-accessible evacuation transport",
                16.4418, 81.6992, "Volunteer transport requested via 1077 helpline.", _iso(now - timedelta(minutes=50))
            ),
            (
                "HH-109", "Prakash Reddy", 42, "44 Station Road", "Amalapuram",
                "Godavari Basin", "+91-98480-10109", 4, [], "Low",
                "Confirmed Safe", "", 16.5765, 82.0040,
                "Safe; ground floor dry.", _iso(now - timedelta(hours=1))
            ),
            (
                "HH-110", "Savitriamma M.", 66, "11 Old Canal Street", "Amalapuram",
                "Godavari Basin", "+91-98480-10110", 1,
                ["Elderly (65+)", "Lives Alone"], "Floodplain",
                "No Response", "", 16.5812, 82.0115,
                "Did not respond to Godavari flood watch SMS/Voice call.", _iso(now - timedelta(hours=2))
            ),
            (
                "HH-111", "Harish Verma", 50, "88 Gandhi Nagar", "Rajahmundry",
                "Inland Plains", "+91-98480-10111", 3, [], "Low",
                "Confirmed Safe", "", 17.0020, 81.7805,
                "Confirmed cool shelter access.", _iso(now - timedelta(hours=1, minutes=30))
            ),
            (
                "HH-112", "Kavitha Devi", 29, "15 Market Yard", "Rajahmundry",
                "Inland Plains", "+91-98480-10112", 3, ["Pregnant"], "Moderate",
                "Not Yet Contacted", "", 16.9985, 81.7845,
                "Maternal health flag registered.", _iso(now - timedelta(hours=4))
            ),
        ]

        for h in households_data:
            conn.execute(
                """
                INSERT INTO households (
                    household_code, head_name, age, address, village, area, phone,
                    members_count, vulnerability_indicators, location_risk, response_status,
                    assistance_need, lat, lng, notes, last_updated
                ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                """,
                (
                    h[0], h[1], h[2], h[3], h[4], h[5], h[6], h[7],
                    json.dumps(h[8]), h[9], h[10], h[11], h[12], h[13], h[14], h[15]
                ),
            )

        lakshmi_id = conn.execute(
            "SELECT id FROM households WHERE household_code = 'HH-104'"
        ).fetchone()["id"]

        # 2. Volunteers
        volunteers_data = [
            ("VOL-01", "Arun Kumar", "+91-99120-30001", "Coastal Delta Zone", "Kaveripuram",
             "Available", "Verified", "Swift Water Rescue, First Aid, Elderly Evacuation", 16.5135, 81.5245),
            ("VOL-02", "Priya Nair", "+91-99120-30002", "Coastal Delta Zone", "Kaveripuram",
             "Available", "Verified", "Medical Triage, Telugu/Hindi Translation", 16.5152, 81.5185),
            ("VOL-03", "Ravi Teja", "+91-99120-30003", "Coastal Delta Zone", "Narsapur",
             "On Task", "Verified", "Evacuation Transport, Emergency Kit Delivery", 16.4395, 81.6968),
            ("VOL-04", "Meena Kumari", "+91-99120-30004", "Godavari Basin", "Amalapuram",
             "Available", "Verified", "Door-to-Door Check, Shelter Coordination", 16.5790, 82.0080),
            ("VOL-05", "Karthik Rao", "+91-99120-30005", "Inland Plains", "Rajahmundry",
             "Available", "Verified", "Heatwave Hydration Camps, Paramedic Support", 17.0010, 81.7820),
            ("VOL-06", "Deepak S.", "+91-99120-30006", "Coastal Delta Zone", "Narsapur",
             "Offline", "Pending", "Logistics & Supply Distribution", 16.4430, 81.7010),
        ]
        for v in volunteers_data:
            conn.execute(
                """
                INSERT INTO volunteers (
                    volunteer_code, name, phone, assigned_area, village, availability,
                    verification_status, skills, lat, lng
                ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                """,
                v,
            )

        # 3. Legacy Users (kept for reference compatibility)
        users_data = [
            ("Rajesh Sharma", "Authority", "District Disaster Management Officer", "Coastal Delta Zone",
             "+91-98490-00001", "officer@suraksha.gov.in", None, None),
            ("Arun Kumar", "Volunteer", "Verified Community Responder", "Coastal Delta Zone",
             "+91-99120-30001", "arun.kumar@suraksha.demo", 1, None),
            ("Lakshmi Devi", "Citizen", "Resident — Kaveripuram (HH-104)", "Coastal Delta Zone",
             "+91-98480-10104", "lakshmi.citizen@suraksha.demo", None, lakshmi_id),
        ]
        for u in users_data:
            conn.execute(
                """
                INSERT INTO users (name, role, title, area, phone, email, volunteer_id, household_id)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?)
                """,
                u,
            )

        # 4. Disaster Alerts
        alerts_data = [
            (
                "ALT-201",
                "Godavari Basin Flood Watch — Low-Lying Drain Overflow",
                "Flood",
                "Medium",
                "Godavari Basin",
                "Amalapuram",
                "Continuous upstream rainfall has raised canal water levels in Amalapuram low-lying wards.",
                "Move to the nearest elevated cyclone shelter immediately if water enters your home. Keep emergency kit, drinking water, flashlight, and medicines ready.",
                24,
                _iso(now + timedelta(hours=20)),
                "Published",
                "Dr. Meenakshi Rao (IMD)",
                "Rajesh Sharma",
                "Rajesh Sharma",
                _iso(now - timedelta(hours=4)),
                _iso(now - timedelta(hours=3, minutes=30)),
            ),
            (
                "ALT-202",
                "Inland Plains Heatwave Health Advisory",
                "Heatwave",
                "Low",
                "Inland Plains",
                "Rajahmundry",
                "Daytime temperatures forecast above 42°C across Rajahmundry urban wards.",
                "Drink plenty of water and avoid outdoor work between 11 AM and 4 PM. Confirm your safety on the SURAKSHA Citizen Portal or press I NEED HELP for volunteer support.",
                36,
                _iso(now + timedelta(hours=30)),
                "Published",
                "Dr. Meenakshi Rao (IMD)",
                "Rajesh Sharma",
                "Rajesh Sharma",
                _iso(now - timedelta(hours=6)),
                _iso(now - timedelta(hours=5)),
            ),
            (
                "ALT-203",
                "Narsapur Coastal Squall & High Tide Advisory",
                "Cyclone",
                "Medium",
                "Coastal Delta Zone",
                "Narsapur",
                "Meteorological bulletin indicates 55-65 km/h coastal gusts near Narsapur harbour.",
                "Stay indoors away from windows and secure loose outdoor items. Avoid flooded roads, fallen power lines, and coastal embankments.",
                18,
                _iso(now + timedelta(hours=18)),
                "Authority Review",
                "Dr. Meenakshi Rao (IMD)",
                "",
                "",
                _iso(now - timedelta(minutes=50)),
                "",
            ),
        ]
        for a in alerts_data:
            conn.execute(
                """
                INSERT INTO disaster_alerts (
                    alert_code, title, disaster_type, severity, area, village,
                    description, emergency_instructions, validity_hours, valid_until,
                    status, created_by, reviewed_by, approved_by, created_at, published_at
                ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                """,
                a,
            )

        # 5. Citizen Reports
        raw_reports = [
            (
                "REP-301", "Suresh Naidu", "Citizen", "+91-98481-22001", "Kaveripuram",
                "Coastal Delta Zone", 16.5112, 81.5218,
                "Severe cyclone wind gusts uprooted a palm tree near Kaveripuram Canal Bank, tin roof sheets flying and power line down.",
                "Cyclone", "Pending", _iso(now - timedelta(minutes=42))
            ),
            (
                "REP-302", "Arun Kumar", "Volunteer", "+91-99120-30001", "Kaveripuram",
                "Coastal Delta Zone", 16.5120, 81.5212,
                "Coastal storm surge and heavy cyclone gale hitting Canal Bank Road in Kaveripuram; elderly residents living alone need urgent check.",
                "Cyclone", "Verified", _iso(now - timedelta(minutes=28))
            ),
            (
                "REP-303", "Rama Devi", "Citizen", "+91-98481-22003", "Kaveripuram",
                "Coastal Delta Zone", 16.5130, 81.5225,
                "Strong cyclonic storm winds shaking rooftops along eastern Kaveripuram coast, urgent shelter readiness needed.",
                "", "Pending", _iso(now - timedelta(minutes=16))
            ),
            (
                "REP-304", "Mahesh K.", "Citizen", "+91-98481-22004", "Amalapuram",
                "Godavari Basin", 16.5805, 82.0102,
                "Knee-deep flood rainwater overflowing from Old Canal drain into residential street.",
                "Flood", "Verified", _iso(now - timedelta(hours=2, minutes=10))
            ),
            (
                "REP-305", "Latha Rani", "Citizen", "+91-98481-22005", "Amalapuram",
                "Godavari Basin", 16.5810, 82.0110,
                "Street submerged under flood water near Old Canal Street, water rising fast toward ground floor.",
                "Flood", "Pending", _iso(now - timedelta(hours=1, minutes=40))
            ),
            (
                "REP-306", "Kiran G.", "Citizen", "+91-98481-22006", "Narsapur",
                "Coastal Delta Zone", 16.4402, 81.6950,
                "Main approach road blocked by fallen tree debris, ambulance stuck near Ferry Ghat.",
                "Road blockage", "Pending", _iso(now - timedelta(minutes=55))
            ),
            (
                "REP-307", "Unknown Caller", "Citizen", "", "Rajahmundry",
                "Inland Plains", 17.0005, 81.7830,
                "Help needed soon",
                "", "Pending", _iso(now - timedelta(minutes=30))
            ),
        ]

        for r in raw_reports:
            ai = classify_report_text(r[8], r[4], r[5])
            conn.execute(
                """
                INSERT INTO citizen_reports (
                    report_code, reporter_name, reporter_role, phone, village, area,
                    lat, lng, description, reported_category, ai_suggested_category,
                    ai_severity, ai_explanation, ai_confidence, is_flagged_incomplete,
                    flag_reason, verification_status, created_at
                ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                """,
                (
                    r[0], r[1], r[2], r[3], r[4], r[5], r[6], r[7], r[8], r[9],
                    ai["ai_suggested_category"], ai["ai_severity"], ai["ai_explanation"],
                    ai["ai_confidence"], ai["is_flagged_incomplete"], ai["flag_reason"],
                    r[10], r[11]
                ),
            )
        recompute_duplicate_groups(conn)

        # 6. Household Responses History
        responses_seed = [
            (1, None, "Confirmed Safe", "Citizen Website", "Family safe indoors.", "Venkata Rao", _iso(now - timedelta(minutes=45))),
            (2, None, "Confirmed Safe", "SMS", "SAFE", "Padmavathi S.", _iso(now - timedelta(minutes=38))),
            (3, None, "Assistance Required", "Offline Mesh Relay", "Relayed by Volunteer Arun: Need backup battery for oxygen concentrator.", "Subbaiah G.", _iso(now - timedelta(minutes=25))),
            (6, None, "Confirmed Safe", "Citizen Website", "Relocated safely with infant.", "Anitha Kumari", _iso(now - timedelta(minutes=20))),
            (8, None, "Assistance Required", "Voice IVR (1077)", "Pressed 2 for evacuation transport.", "Meerabai P.", _iso(now - timedelta(minutes=50))),
            (9, 1, "Confirmed Safe", "Citizen Website", "Ground floor safe.", "Prakash Reddy", _iso(now - timedelta(hours=1))),
            (10, 1, "No Response", "System", "No acknowledgment within response window.", "SURAKSHA Monitor", _iso(now - timedelta(hours=2))),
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

        # 7. Volunteer Tasks
        tasks_seed = [
            (
                "TSK-401", 8, None, None,
                "Wheelchair Evacuation Transport — Meerabai P.",
                "7 Ferry Ghat Road, Narsapur", "Coastal Delta Zone",
                "Assist 70-year-old visually impaired resident to Narsapur Community Resilience Hall.",
                "High", 3, "In Progress",
                "Volunteer Ravi Teja en route with accessible van.",
                _iso(now - timedelta(minutes=40)), _iso(now - timedelta(minutes=15))
            ),
            (
                "TSK-402", 10, None, 1,
                "Door-to-Door Welfare Check — Savitriamma M.",
                "11 Old Canal Street, Amalapuram", "Godavari Basin",
                "Resident (66, lives alone) did not respond to Godavari flood watch. Verify safety and inspect water level.",
                "High", None, "Pending", "",
                _iso(now - timedelta(minutes=30)), _iso(now - timedelta(minutes=30))
            ),
            (
                "TSK-403", None, 4, 1,
                "Old Canal Drainage Clearance Check",
                "Old Canal Ward 3, Amalapuram", "Godavari Basin",
                "Coordinate municipal pump placement and clear blocked culvert.",
                "Medium", 4, "Completed",
                "Culvert cleared and portable pump active; water receding.",
                _iso(now - timedelta(hours=2)), _iso(now - timedelta(minutes=35))
            ),
            (
                "TSK-404", None, None, 2,
                "Heatwave Hydration & ORS Booth Setup",
                "Gandhi Nagar Bus Stand, Rajahmundry", "Inland Plains",
                "Set up shaded drinking water and ORS packets for outdoor commuters.",
                "Low", 5, "Completed",
                "Hydration kiosk operational with 300 ORS sachets.",
                _iso(now - timedelta(hours=4)), _iso(now - timedelta(hours=2, minutes=10))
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

        # 8. Shelters & Incidents
        locations_seed = [
            (
                "Kaveripuram Govt High School Cyclone Shelter", "Shelter", "Cyclone", "Low",
                16.5162, 81.5252, "Coastal Delta Zone", "Kaveripuram", 250, 64, "Open",
                "Elevated RCC shelter with backup generator, drinking water, and medical kit."
            ),
            (
                "Kaveripuram Primary Health & Aid Desk", "Assistance Point", "", "Low",
                16.5105, 81.5182, "Coastal Delta Zone", "Kaveripuram", 80, 18, "Open",
                "First-aid post, oxygen support, and emergency dry ration distribution."
            ),
            (
                "Narsapur Community Resilience Hall", "Shelter", "Cyclone", "Low",
                16.4408, 81.6962, "Coastal Delta Zone", "Narsapur", 180, 42, "Open",
                "Wheelchair-accessible cyclone shelter with ambulance staging."
            ),
            (
                "Amalapuram Relief Camp & Medical Post", "Shelter", "Flood", "Low",
                16.5782, 82.0062, "Godavari Basin", "Amalapuram", 300, 95, "Open",
                "Flood relief camp with hot meals and pediatric care."
            ),
            (
                "Rajahmundry Cooling & Hydration Pavilion", "Assistance Point", "Heatwave", "Low",
                17.0015, 81.7818, "Inland Plains", "Rajahmundry", 150, 35, "Open",
                "Shaded cooling center with ORS, cold drinking water, and mist fans."
            ),
            (
                "Kaveripuram Eastern Canal Surge Zone", "Incident", "Cyclone", "High",
                16.5110, 81.5215, "Coastal Delta Zone", "Kaveripuram", 0, 0, "Active Monitoring",
                "Rising tidal surge and 70+ km/h gusts reported near Canal Bank Road."
            ),
            (
                "Amalapuram Old Canal Overflow Point", "Incident", "Flood", "Medium",
                16.5808, 82.0108, "Godavari Basin", "Amalapuram", 0, 0, "Active",
                "Localized waterlogging along Old Canal residential lane."
            ),
        ]
        for loc in locations_seed:
            conn.execute(
                """
                INSERT INTO incident_locations (
                    name, kind, disaster_type, severity, lat, lng, area, village,
                    capacity, occupied, status, description
                ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                """,
                loc,
            )

        # 9. Notification Logs
        logs_seed = [
            (
                1, "SMS", "2 registered households in Amalapuram", "Godavari Basin",
                "Simulated Sent",
                "[SURAKSHA ALERT] Godavari Basin Flood Watch: Move to elevated shelter if water rises. Reply SAFE or HELP.",
                _iso(now - timedelta(hours=3, minutes=28))
            ),
            (
                1, "Voice", "1 senior/vulnerable household in Amalapuram (IVR)", "Godavari Basin",
                "Simulated Delivered",
                "Automated Telugu/Hindi voice advisory delivered for Godavari Basin Flood Watch.",
                _iso(now - timedelta(hours=3, minutes=25))
            ),
            (
                2, "Push", "2 registered households in Rajahmundry", "Inland Plains",
                "Simulated Sent",
                "[SURAKSHA] Heatwave Advisory: Stay hydrated, avoid sun 11 AM - 4 PM.",
                _iso(now - timedelta(hours=4, minutes=55))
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

        # 10. Seed sample Offline Relay SOS & Village Helpline Call
        conn.execute(
            """
            INSERT INTO offline_packets (
                packet_id, sender_name, household_code, phone, village, area, lat, lng,
                signal_status, need_tag, message, channel, hop_path, relayed_by,
                checksum, origin_created_at, synced_at, status
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            """,
            (
                "SRK-DEMO-01",
                "Subbaiah G.",
                "HH-103",
                "+91-98480-10103",
                "Kaveripuram",
                "Coastal Delta Zone",
                16.5095,
                81.5270,
                "Assistance Required",
                "Medical",
                "Power cut in Fisherman Colony; need backup battery for oxygen concentrator.",
                "Offline Mesh Relay",
                "Subbaiah (QR) -> Arun Kumar (Volunteer) -> Control Room",
                "Arun Kumar (VOL-01)",
                "A71C",
                _iso(now - timedelta(minutes=34)),
                _iso(now - timedelta(minutes=25)),
                "Acknowledged",
            ),
        )

        conn.execute(
            """
            INSERT INTO helpline_calls (
                call_code, caller_phone, caller_name, household_code, village, area,
                helpline_number, language, keypress_choice, intent, notes, status, created_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            """,
            (
                "CALL-501",
                "+91-98480-10108",
                "Meerabai P.",
                "HH-108",
                "Narsapur",
                "Coastal Delta Zone",
                "1077",
                "Telugu",
                "2",
                "Needs Help (Evacuation / Rescue)",
                "Pressed 2 on keypad phone — requested wheelchair evacuation transport.",
                "Dispatched",
                _iso(now - timedelta(minutes=52)),
            ),
        )

    ensure_official_accounts()
