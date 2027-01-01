import sqlite3
from pathlib import Path
from contextlib import contextmanager

DB_PATH = Path(__file__).resolve().parent.parent / "suraksha.db"


def get_connection() -> sqlite3.Connection:
    conn = sqlite3.connect(str(DB_PATH), check_same_thread=False)
    conn.row_factory = sqlite3.Row
    conn.execute("PRAGMA foreign_keys = ON;")
    conn.execute("PRAGMA journal_mode = WAL;")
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


def _ensure_columns(conn: sqlite3.Connection, table: str, cols: dict) -> None:
    existing = {r["name"] for r in conn.execute(f"PRAGMA table_info({table})").fetchall()}
    for col_name, col_def in cols.items():
        if col_name not in existing:
            conn.execute(f"ALTER TABLE {table} ADD COLUMN {col_name} {col_def};")


def _migrate_alerts_allow_cancelled(conn: sqlite3.Connection) -> None:
    """Allow 'Cancelled' status on disaster_alerts for existing SQLite databases."""
    row = conn.execute(
        "SELECT sql FROM sqlite_master WHERE type='table' AND name='disaster_alerts'"
    ).fetchone()
    if not row or not row["sql"]:
        return
    if "'Cancelled'" in row["sql"]:
        return
    conn.executescript(
        """
        PRAGMA foreign_keys = OFF;
        CREATE TABLE disaster_alerts_new (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            alert_code TEXT NOT NULL UNIQUE,
            title TEXT NOT NULL,
            disaster_type TEXT NOT NULL CHECK(disaster_type IN ('Flood', 'Cyclone', 'Heatwave')),
            severity TEXT NOT NULL CHECK(severity IN ('Low', 'Medium', 'High')),
            area TEXT NOT NULL,
            village TEXT NOT NULL DEFAULT 'All Villages',
            state_code TEXT NOT NULL DEFAULT '36',
            state_name TEXT NOT NULL DEFAULT 'Telangana',
            district_code TEXT NOT NULL DEFAULT '',
            district_name TEXT NOT NULL DEFAULT '',
            mandal_code TEXT NOT NULL DEFAULT '',
            mandal_name TEXT NOT NULL DEFAULT '',
            village_code TEXT NOT NULL DEFAULT '',
            village_name TEXT NOT NULL DEFAULT '',
            description TEXT NOT NULL,
            emergency_instructions TEXT NOT NULL,
            validity_hours INTEGER NOT NULL DEFAULT 24,
            valid_until TEXT NOT NULL,
            status TEXT NOT NULL DEFAULT 'Draft'
                CHECK(status IN ('Draft', 'Authority Review', 'Approved', 'Published', 'Cancelled')),
            created_by TEXT NOT NULL,
            reviewed_by TEXT DEFAULT '',
            approved_by TEXT DEFAULT '',
            created_at TEXT NOT NULL,
            published_at TEXT DEFAULT '',
            cancelled_at TEXT DEFAULT '',
            cancel_reason TEXT DEFAULT ''
        );
        INSERT INTO disaster_alerts_new (
            id, alert_code, title, disaster_type, severity, area, village,
            state_code, state_name, district_code, district_name,
            mandal_code, mandal_name, village_code, village_name,
            description, emergency_instructions, validity_hours, valid_until,
            status, created_by, reviewed_by, approved_by, created_at, published_at
        )
        SELECT
            id, alert_code, title, disaster_type, severity, area, village,
            state_code, state_name, district_code, district_name,
            mandal_code, mandal_name, village_code, village_name,
            description, emergency_instructions, validity_hours, valid_until,
            status, created_by, reviewed_by, approved_by, created_at, published_at
        FROM disaster_alerts;
        DROP TABLE disaster_alerts;
        ALTER TABLE disaster_alerts_new RENAME TO disaster_alerts;
        PRAGMA foreign_keys = ON;
        """
    )


def _migrate_volunteer_tasks_lifecycle(conn: sqlite3.Connection) -> None:
    """Extend volunteer_tasks status CHECK to include 'On the Way', 'Reached', 'Escalated' and tracking columns."""
    row = conn.execute(
        "SELECT sql FROM sqlite_master WHERE type='table' AND name='volunteer_tasks'"
    ).fetchone()
    if not row or not row["sql"]:
        return
    if "'On the Way'" in row["sql"] and "'Reached'" in row["sql"] and "'Escalated'" in row["sql"]:
        return
    conn.executescript(
        """
        PRAGMA foreign_keys = OFF;
        CREATE TABLE volunteer_tasks_new (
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
                CHECK(status IN ('Pending', 'Accepted', 'On the Way', 'Reached', 'In Progress', 'Completed', 'Escalated')),
            follow_up_notes TEXT DEFAULT '',
            issue_outcome TEXT DEFAULT '',
            en_route_at TEXT DEFAULT '',
            reached_at TEXT DEFAULT '',
            completed_at TEXT DEFAULT '',
            timeline_json TEXT DEFAULT '[]',
            created_at TEXT NOT NULL,
            updated_at TEXT NOT NULL,
            FOREIGN KEY (household_id) REFERENCES households(id) ON DELETE SET NULL,
            FOREIGN KEY (assigned_volunteer_id) REFERENCES volunteers(id) ON DELETE SET NULL
        );
        INSERT INTO volunteer_tasks_new (
            id, task_code, household_id, report_id, alert_id, title, location, area,
            assistance_description, priority, assigned_volunteer_id, status,
            follow_up_notes, created_at, updated_at
        )
        SELECT
            id, task_code, household_id, report_id, alert_id, title, location, area,
            assistance_description, priority, assigned_volunteer_id, status,
            follow_up_notes, created_at, updated_at
        FROM volunteer_tasks;
        DROP TABLE volunteer_tasks;
        ALTER TABLE volunteer_tasks_new RENAME TO volunteer_tasks;
        PRAGMA foreign_keys = ON;
        """
    )


def init_db() -> None:
    with db_session() as conn:
        conn.executescript(
            """
            CREATE TABLE IF NOT EXISTS lgd_states (
                state_code TEXT PRIMARY KEY,
                state_name TEXT NOT NULL
            );

            CREATE TABLE IF NOT EXISTS lgd_districts (
                district_code TEXT PRIMARY KEY,
                state_code TEXT NOT NULL,
                district_name TEXT NOT NULL
            );
            CREATE INDEX IF NOT EXISTS idx_lgd_districts_state ON lgd_districts(state_code);

            CREATE TABLE IF NOT EXISTS lgd_subdistricts (
                subdistrict_code TEXT PRIMARY KEY,
                district_code TEXT NOT NULL,
                state_code TEXT NOT NULL,
                subdistrict_name TEXT NOT NULL
            );
            CREATE INDEX IF NOT EXISTS idx_lgd_subdistricts_district ON lgd_subdistricts(district_code);

            CREATE TABLE IF NOT EXISTS lgd_villages (
                village_code TEXT PRIMARY KEY,
                subdistrict_code TEXT NOT NULL,
                district_code TEXT NOT NULL,
                state_code TEXT NOT NULL,
                village_name TEXT NOT NULL,
                local_name TEXT DEFAULT '',
                category TEXT DEFAULT '',
                status TEXT DEFAULT '',
                census_2011_code TEXT DEFAULT ''
            );
            CREATE INDEX IF NOT EXISTS idx_lgd_villages_subdistrict ON lgd_villages(subdistrict_code);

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

            CREATE TABLE IF NOT EXISTS volunteer_sessions (
                token_hash TEXT PRIMARY KEY,
                volunteer_id INTEGER NOT NULL,
                created_at TEXT NOT NULL,
                expires_at TEXT NOT NULL,
                FOREIGN KEY (volunteer_id) REFERENCES volunteers(id) ON DELETE CASCADE
            );

            CREATE TABLE IF NOT EXISTS audit_logs (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                actor_name TEXT NOT NULL,
                actor_email TEXT NOT NULL,
                department TEXT NOT NULL,
                badge_id TEXT DEFAULT '',
                action TEXT NOT NULL,
                entity_type TEXT NOT NULL,
                entity_id TEXT DEFAULT '',
                summary TEXT NOT NULL,
                client_ip TEXT DEFAULT '',
                created_at TEXT NOT NULL
            );
            CREATE INDEX IF NOT EXISTS idx_audit_created ON audit_logs(created_at);

            CREATE TABLE IF NOT EXISTS rate_limits (
                bucket_key TEXT PRIMARY KEY,
                count INTEGER NOT NULL DEFAULT 0,
                window_start INTEGER NOT NULL
            );

            CREATE TABLE IF NOT EXISTS households (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                household_code TEXT NOT NULL UNIQUE,
                head_name TEXT NOT NULL,
                age INTEGER NOT NULL DEFAULT 40,
                address TEXT NOT NULL,
                village TEXT NOT NULL,
                area TEXT NOT NULL,
                state_code TEXT NOT NULL DEFAULT '36',
                state_name TEXT NOT NULL DEFAULT 'Telangana',
                district_code TEXT NOT NULL DEFAULT '',
                district_name TEXT NOT NULL DEFAULT '',
                mandal_code TEXT NOT NULL DEFAULT '',
                mandal_name TEXT NOT NULL DEFAULT '',
                village_code TEXT NOT NULL DEFAULT '',
                village_name TEXT NOT NULL DEFAULT '',
                house_address TEXT NOT NULL DEFAULT '',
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
                state_code TEXT NOT NULL DEFAULT '36',
                state_name TEXT NOT NULL DEFAULT 'Telangana',
                district_code TEXT NOT NULL DEFAULT '',
                district_name TEXT NOT NULL DEFAULT '',
                mandal_code TEXT NOT NULL DEFAULT '',
                mandal_name TEXT NOT NULL DEFAULT '',
                village_code TEXT NOT NULL DEFAULT '',
                village_name TEXT NOT NULL DEFAULT '',
                description TEXT NOT NULL,
                emergency_instructions TEXT NOT NULL,
                validity_hours INTEGER NOT NULL DEFAULT 24,
                valid_until TEXT NOT NULL,
                status TEXT NOT NULL DEFAULT 'Draft'
                    CHECK(status IN ('Draft', 'Authority Review', 'Approved', 'Published', 'Cancelled')),
                created_by TEXT NOT NULL,
                reviewed_by TEXT DEFAULT '',
                approved_by TEXT DEFAULT '',
                created_at TEXT NOT NULL,
                published_at TEXT DEFAULT '',
                cancelled_at TEXT DEFAULT '',
                cancel_reason TEXT DEFAULT ''
            );

            CREATE TABLE IF NOT EXISTS citizen_reports (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                report_code TEXT NOT NULL UNIQUE,
                reporter_name TEXT NOT NULL,
                reporter_role TEXT NOT NULL DEFAULT 'Citizen',
                phone TEXT DEFAULT '',
                village TEXT NOT NULL,
                area TEXT NOT NULL,
                state_code TEXT NOT NULL DEFAULT '36',
                state_name TEXT NOT NULL DEFAULT 'Telangana',
                district_code TEXT NOT NULL DEFAULT '',
                district_name TEXT NOT NULL DEFAULT '',
                mandal_code TEXT NOT NULL DEFAULT '',
                mandal_name TEXT NOT NULL DEFAULT '',
                village_code TEXT NOT NULL DEFAULT '',
                village_name TEXT NOT NULL DEFAULT '',
                house_address TEXT NOT NULL DEFAULT '',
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
                state_code TEXT NOT NULL DEFAULT '36',
                state_name TEXT NOT NULL DEFAULT 'Telangana',
                district_code TEXT NOT NULL DEFAULT '',
                district_name TEXT NOT NULL DEFAULT '',
                mandal_code TEXT NOT NULL DEFAULT '',
                mandal_name TEXT NOT NULL DEFAULT '',
                availability TEXT NOT NULL DEFAULT 'Available'
                    CHECK(availability IN ('Available', 'On Task', 'Offline')),
                verification_status TEXT NOT NULL DEFAULT 'Verified'
                    CHECK(verification_status IN ('Verified', 'Pending')),
                skills TEXT NOT NULL DEFAULT 'First Aid, Evacuation',
                lat REAL NOT NULL,
                lng REAL NOT NULL,
                pin_hash TEXT NOT NULL DEFAULT '',
                is_active INTEGER NOT NULL DEFAULT 1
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
                    CHECK(status IN ('Pending', 'Accepted', 'On the Way', 'Reached', 'In Progress', 'Completed', 'Escalated')),
                follow_up_notes TEXT DEFAULT '',
                issue_outcome TEXT DEFAULT '',
                en_route_at TEXT DEFAULT '',
                reached_at TEXT DEFAULT '',
                completed_at TEXT DEFAULT '',
                timeline_json TEXT DEFAULT '[]',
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
                state_code TEXT NOT NULL DEFAULT '36',
                state_name TEXT NOT NULL DEFAULT 'Telangana',
                district_code TEXT NOT NULL DEFAULT '',
                district_name TEXT NOT NULL DEFAULT '',
                mandal_code TEXT NOT NULL DEFAULT '',
                mandal_name TEXT NOT NULL DEFAULT '',
                village_code TEXT NOT NULL DEFAULT '',
                village_name TEXT NOT NULL DEFAULT '',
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
                state_code TEXT NOT NULL DEFAULT '36',
                state_name TEXT NOT NULL DEFAULT 'Telangana',
                district_code TEXT NOT NULL DEFAULT '',
                district_name TEXT NOT NULL DEFAULT '',
                mandal_code TEXT NOT NULL DEFAULT '',
                mandal_name TEXT NOT NULL DEFAULT '',
                village_code TEXT NOT NULL DEFAULT '',
                village_name TEXT NOT NULL DEFAULT '',
                house_address TEXT NOT NULL DEFAULT '',
                lat REAL NOT NULL DEFAULT 17.3850,
                lng REAL NOT NULL DEFAULT 78.4867,
                signal_status TEXT NOT NULL CHECK(signal_status IN ('Confirmed Safe', 'Assistance Required', 'Hazard Report')),
                need_tag TEXT DEFAULT '',
                message TEXT DEFAULT '',
                channel TEXT NOT NULL DEFAULT 'Offline Queue',
                hop_path TEXT NOT NULL DEFAULT 'Phone -> Authority Server',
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
                state_code TEXT NOT NULL DEFAULT '36',
                state_name TEXT NOT NULL DEFAULT 'Telangana',
                district_code TEXT NOT NULL DEFAULT '',
                district_name TEXT NOT NULL DEFAULT '',
                mandal_code TEXT NOT NULL DEFAULT '',
                mandal_name TEXT NOT NULL DEFAULT '',
                village_code TEXT NOT NULL DEFAULT '',
                village_name TEXT NOT NULL DEFAULT '',
                house_address TEXT NOT NULL DEFAULT '',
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

        # Safe incremental migrations for existing SQLite files
        addr_cols = {
            "state_code": "TEXT NOT NULL DEFAULT '36'",
            "state_name": "TEXT NOT NULL DEFAULT 'Telangana'",
            "district_code": "TEXT NOT NULL DEFAULT ''",
            "district_name": "TEXT NOT NULL DEFAULT ''",
            "mandal_code": "TEXT NOT NULL DEFAULT ''",
            "mandal_name": "TEXT NOT NULL DEFAULT ''",
            "village_code": "TEXT NOT NULL DEFAULT ''",
            "village_name": "TEXT NOT NULL DEFAULT ''",
        }
        addr_with_house = {**addr_cols, "house_address": "TEXT NOT NULL DEFAULT ''"}

        _ensure_columns(conn, "households", addr_with_house)
        _ensure_columns(conn, "citizen_reports", addr_with_house)
        _ensure_columns(conn, "offline_packets", addr_with_house)
        _ensure_columns(conn, "helpline_calls", addr_with_house)
        _ensure_columns(conn, "disaster_alerts", addr_cols)
        _ensure_columns(conn, "incident_locations", addr_cols)
        _ensure_columns(
            conn,
            "disaster_alerts",
            {"cancelled_at": "TEXT DEFAULT ''", "cancel_reason": "TEXT DEFAULT ''"},
        )
        _ensure_columns(
            conn,
            "volunteers",
            {
                "state_code": "TEXT NOT NULL DEFAULT '36'",
                "state_name": "TEXT NOT NULL DEFAULT 'Telangana'",
                "district_code": "TEXT NOT NULL DEFAULT ''",
                "district_name": "TEXT NOT NULL DEFAULT ''",
                "mandal_code": "TEXT NOT NULL DEFAULT ''",
                "mandal_name": "TEXT NOT NULL DEFAULT ''",
                "pin_hash": "TEXT NOT NULL DEFAULT ''",
                "is_active": "INTEGER NOT NULL DEFAULT 1",
            },
        )
        _ensure_columns(
            conn,
            "citizen_reports",
            {
                "volunteer_id": "INTEGER",
                "officer_analysis_note": "TEXT DEFAULT ''",
                "assigned_volunteer_id": "INTEGER",
            },
        )
        _ensure_columns(
            conn,
            "volunteer_tasks",
            {
                "issue_outcome": "TEXT DEFAULT ''",
                "en_route_at": "TEXT DEFAULT ''",
                "reached_at": "TEXT DEFAULT ''",
                "completed_at": "TEXT DEFAULT ''",
                "timeline_json": "TEXT DEFAULT '[]'",
            },
        )
        _migrate_alerts_allow_cancelled(conn)
        _migrate_volunteer_tasks_lifecycle(conn)
