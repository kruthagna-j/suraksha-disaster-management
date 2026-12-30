import sqlite3
from pathlib import Path
from contextlib import contextmanager

DB_PATH = Path(__file__).resolve().parent.parent / "suraksha.db"


def get_connection() -> sqlite3.Connection:
    conn = sqlite3.connect(str(DB_PATH), check_same_thread=False)
    conn.row_factory = sqlite3.Row
    conn.execute("PRAGMA foreign_keys = ON;")
    return conn


@contextmanager
def db_session():
    conn = get_connection()
    try:
        yield conn
        conn.commit()
    except Exception:
        conn.rollback()
        raise
    finally:
        conn.close()


def init_db() -> None:
    with db_session() as conn:
        conn.executescript(
            """
            CREATE TABLE IF NOT EXISTS users (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                name TEXT NOT NULL,
                role TEXT NOT NULL CHECK(role IN ('Authority', 'Volunteer', 'Citizen')),
                title TEXT NOT NULL,
                area TEXT NOT NULL,
                phone TEXT NOT NULL,
                email TEXT NOT NULL,
                volunteer_id INTEGER,
                household_id INTEGER
            );

            CREATE TABLE IF NOT EXISTS official_accounts (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                email TEXT NOT NULL UNIQUE,
                password_hash TEXT NOT NULL,
                full_name TEXT NOT NULL,
                department TEXT NOT NULL CHECK(department IN ('District Authority', 'IMD / Weather', 'Rescue / NDRF-SDRF')),
                designation TEXT NOT NULL,
                operating_area TEXT NOT NULL DEFAULT 'All Areas',
                badge_id TEXT NOT NULL,
                phone TEXT NOT NULL DEFAULT '',
                is_active INTEGER NOT NULL DEFAULT 1,
                created_at TEXT NOT NULL
            );

            CREATE TABLE IF NOT EXISTS auth_sessions (
                token_hash TEXT PRIMARY KEY,
                official_id INTEGER NOT NULL,
                created_at TEXT NOT NULL,
                expires_at TEXT NOT NULL,
                FOREIGN KEY (official_id) REFERENCES official_accounts(id) ON DELETE CASCADE
            );

            CREATE TABLE IF NOT EXISTS households (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                household_code TEXT NOT NULL UNIQUE,
                head_name TEXT NOT NULL,
                age INTEGER NOT NULL DEFAULT 40,
                address TEXT NOT NULL,
                village TEXT NOT NULL,
                area TEXT NOT NULL,
                phone TEXT NOT NULL,
                members_count INTEGER NOT NULL DEFAULT 1,
                vulnerability_indicators TEXT NOT NULL DEFAULT '[]',
                location_risk TEXT NOT NULL DEFAULT 'Moderate',
                response_status TEXT NOT NULL DEFAULT 'Not Yet Contacted'
                    CHECK(response_status IN ('Confirmed Safe', 'Assistance Required', 'No Response', 'Not Yet Contacted')),
                assistance_need TEXT DEFAULT '',
                lat REAL NOT NULL,
                lng REAL NOT NULL,
                notes TEXT DEFAULT '',
                last_updated TEXT NOT NULL
            );

            CREATE TABLE IF NOT EXISTS disaster_alerts (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                alert_code TEXT NOT NULL UNIQUE,
                title TEXT NOT NULL,
                disaster_type TEXT NOT NULL CHECK(disaster_type IN ('Flood', 'Cyclone', 'Heatwave')),
                severity TEXT NOT NULL CHECK(severity IN ('Low', 'Medium', 'High')),
                area TEXT NOT NULL,
                village TEXT NOT NULL DEFAULT 'All Villages',
                description TEXT NOT NULL,
                emergency_instructions TEXT NOT NULL,
                validity_hours INTEGER NOT NULL DEFAULT 24,
                valid_until TEXT NOT NULL,
                status TEXT NOT NULL DEFAULT 'Draft'
                    CHECK(status IN ('Draft', 'Authority Review', 'Approved', 'Published')),
                created_by TEXT NOT NULL,
                reviewed_by TEXT DEFAULT '',
                approved_by TEXT DEFAULT '',
                created_at TEXT NOT NULL,
                published_at TEXT DEFAULT ''
            );

            CREATE TABLE IF NOT EXISTS citizen_reports (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                report_code TEXT NOT NULL UNIQUE,
                reporter_name TEXT NOT NULL,
                reporter_role TEXT NOT NULL DEFAULT 'Citizen',
                phone TEXT DEFAULT '',
                village TEXT NOT NULL,
                area TEXT NOT NULL,
                lat REAL NOT NULL,
                lng REAL NOT NULL,
                description TEXT NOT NULL,
                reported_category TEXT DEFAULT '',
                ai_suggested_category TEXT NOT NULL,
                ai_severity TEXT NOT NULL,
                ai_explanation TEXT NOT NULL,
                ai_confidence REAL NOT NULL,
                duplicate_group_id TEXT DEFAULT '',
                duplicate_count INTEGER NOT NULL DEFAULT 1,
                is_flagged_incomplete INTEGER NOT NULL DEFAULT 0,
                flag_reason TEXT DEFAULT '',
                verification_status TEXT NOT NULL DEFAULT 'Pending'
                    CHECK(verification_status IN ('Pending', 'Verified', 'Dismissed', 'Merged')),
                linked_alert_id INTEGER,
                created_at TEXT NOT NULL
            );

            CREATE TABLE IF NOT EXISTS household_responses (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                household_id INTEGER NOT NULL,
                alert_id INTEGER,
                status TEXT NOT NULL CHECK(status IN ('Confirmed Safe', 'Assistance Required', 'No Response', 'Not Yet Contacted')),
                response_channel TEXT NOT NULL,
                message TEXT DEFAULT '',
                updated_by TEXT NOT NULL,
                created_at TEXT NOT NULL,
                FOREIGN KEY (household_id) REFERENCES households(id) ON DELETE CASCADE
            );

            CREATE TABLE IF NOT EXISTS volunteers (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                volunteer_code TEXT NOT NULL UNIQUE,
                name TEXT NOT NULL,
                phone TEXT NOT NULL,
                assigned_area TEXT NOT NULL,
                village TEXT NOT NULL,
                availability TEXT NOT NULL DEFAULT 'Available'
                    CHECK(availability IN ('Available', 'On Task', 'Offline')),
                verification_status TEXT NOT NULL DEFAULT 'Verified'
                    CHECK(verification_status IN ('Verified', 'Pending')),
                skills TEXT NOT NULL DEFAULT 'First Aid, Evacuation',
                lat REAL NOT NULL,
                lng REAL NOT NULL
            );

            CREATE TABLE IF NOT EXISTS volunteer_tasks (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                task_code TEXT NOT NULL UNIQUE,
                household_id INTEGER,
                report_id INTEGER,
                alert_id INTEGER,
                title TEXT NOT NULL,
                location TEXT NOT NULL,
                area TEXT NOT NULL,
                assistance_description TEXT NOT NULL,
                priority TEXT NOT NULL DEFAULT 'High'
                    CHECK(priority IN ('Critical', 'High', 'Medium', 'Low')),
                assigned_volunteer_id INTEGER,
                status TEXT NOT NULL DEFAULT 'Pending'
                    CHECK(status IN ('Pending', 'Accepted', 'In Progress', 'Completed')),
                follow_up_notes TEXT DEFAULT '',
                created_at TEXT NOT NULL,
                updated_at TEXT NOT NULL,
                FOREIGN KEY (household_id) REFERENCES households(id) ON DELETE SET NULL,
                FOREIGN KEY (assigned_volunteer_id) REFERENCES volunteers(id) ON DELETE SET NULL
            );

            CREATE TABLE IF NOT EXISTS incident_locations (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                name TEXT NOT NULL,
                kind TEXT NOT NULL CHECK(kind IN ('Incident', 'Shelter', 'Assistance Point')),
                disaster_type TEXT DEFAULT '',
                severity TEXT DEFAULT 'Medium',
                lat REAL NOT NULL,
                lng REAL NOT NULL,
                area TEXT NOT NULL,
                village TEXT NOT NULL,
                capacity INTEGER DEFAULT 0,
                occupied INTEGER DEFAULT 0,
                status TEXT NOT NULL DEFAULT 'Active',
                description TEXT NOT NULL
            );

            CREATE TABLE IF NOT EXISTS notification_logs (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                alert_id INTEGER,
                channel TEXT NOT NULL,
                recipient_summary TEXT NOT NULL,
                area TEXT NOT NULL,
                status TEXT NOT NULL DEFAULT 'Simulated Sent',
                message TEXT NOT NULL,
                created_at TEXT NOT NULL
            );

            CREATE TABLE IF NOT EXISTS offline_packets (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                packet_id TEXT NOT NULL UNIQUE,
                sender_name TEXT NOT NULL,
                household_code TEXT DEFAULT '',
                phone TEXT DEFAULT '',
                village TEXT NOT NULL,
                area TEXT NOT NULL,
                lat REAL NOT NULL DEFAULT 16.512,
                lng REAL NOT NULL DEFAULT 81.524,
                signal_status TEXT NOT NULL CHECK(signal_status IN ('Confirmed Safe', 'Assistance Required', 'Hazard Report')),
                need_tag TEXT DEFAULT '',
                message TEXT DEFAULT '',
                channel TEXT NOT NULL DEFAULT 'Offline Queue',
                hop_path TEXT NOT NULL DEFAULT 'Device -> Server',
                relayed_by TEXT DEFAULT '',
                checksum TEXT DEFAULT '',
                origin_created_at TEXT NOT NULL,
                synced_at TEXT NOT NULL,
                status TEXT NOT NULL DEFAULT 'Received'
                    CHECK(status IN ('Received', 'Acknowledged', 'Dispatched'))
            );

            CREATE TABLE IF NOT EXISTS helpline_calls (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                call_code TEXT NOT NULL UNIQUE,
                caller_phone TEXT NOT NULL,
                caller_name TEXT DEFAULT 'Village Caller',
                household_code TEXT DEFAULT '',
                village TEXT NOT NULL,
                area TEXT NOT NULL,
                helpline_number TEXT NOT NULL DEFAULT '1077',
                language TEXT NOT NULL DEFAULT 'Telugu',
                keypress_choice TEXT NOT NULL CHECK(keypress_choice IN ('1', '2', '3', '0')),
                intent TEXT NOT NULL,
                notes TEXT DEFAULT '',
                status TEXT NOT NULL DEFAULT 'Logged'
                    CHECK(status IN ('Logged', 'Callback Completed', 'Dispatched')),
                created_at TEXT NOT NULL
            );
            """
        )
