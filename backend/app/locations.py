"""
Authoritative Indian administrative location hierarchy (State -> District -> Mandal -> Village)
backed by official Local Government Directory (LGD), Government of India exports.
"""

import json
from pathlib import Path
from typing import Any, Dict, List, Optional

from app.database import db_session

DATA_DIR = Path(__file__).resolve().parent / "data"
ADMIN_JSON = DATA_DIR / "india_lgd_admin.json"
TG_VILLAGES_JSON = DATA_DIR / "telangana_lgd_villages.json"
META_JSON = DATA_DIR / "lgd_meta.json"

# Approximate district centroid coordinates for all 33 Telangana districts
# (used ONLY for broad district map placement, NEVER presented as an exact house address).
TELANGANA_DISTRICT_COORDS: Dict[str, Dict[str, float]] = {
    "Adilabad": {"lat": 19.6641, "lng": 78.5320},
    "Bhadradri Kothagudem": {"lat": 17.5513, "lng": 80.6197},
    "Hanumakonda": {"lat": 18.0001, "lng": 79.5582},
    "Hyderabad": {"lat": 17.3850, "lng": 78.4867},
    "Jagtial": {"lat": 18.7895, "lng": 78.9120},
    "Jangaon": {"lat": 17.7219, "lng": 79.1605},
    "Jayashankar Bhupalapally": {"lat": 18.4316, "lng": 79.8606},
    "Jogulamba Gadwal": {"lat": 16.2359, "lng": 77.8070},
    "Kamareddy": {"lat": 18.3219, "lng": 78.3422},
    "Karimnagar": {"lat": 18.4386, "lng": 79.1288},
    "Khammam": {"lat": 17.2473, "lng": 80.1514},
    "Kumuram Bheem Asifabad": {"lat": 19.3596, "lng": 79.2869},
    "Mahabubabad": {"lat": 17.5975, "lng": 80.0020},
    "Mahabubnagar": {"lat": 16.7488, "lng": 78.0035},
    "Mancherial": {"lat": 18.8714, "lng": 79.4443},
    "Medak": {"lat": 18.0466, "lng": 78.2608},
    "Medchal Malkajgiri": {"lat": 17.5169, "lng": 78.5262},
    "Mulugu": {"lat": 18.1924, "lng": 79.9408},
    "Nagarkurnool": {"lat": 16.4820, "lng": 78.3262},
    "Nalgonda": {"lat": 17.0575, "lng": 79.2684},
    "Narayanpet": {"lat": 16.7433, "lng": 77.4969},
    "Nirmal": {"lat": 19.0964, "lng": 78.3429},
    "Nizamabad": {"lat": 18.6725, "lng": 78.0941},
    "Peddapalli": {"lat": 18.6167, "lng": 79.3833},
    "Rajanna Sircilla": {"lat": 18.3894, "lng": 78.8091},
    "Rangareddy": {"lat": 17.2403, "lng": 78.4294},
    "Sangareddy": {"lat": 17.6140, "lng": 78.0816},
    "Siddipet": {"lat": 18.1018, "lng": 78.8520},
    "Suryapet": {"lat": 17.1415, "lng": 79.6236},
    "Vikarabad": {"lat": 17.3364, "lng": 77.9048},
    "Wanaparthy": {"lat": 16.3610, "lng": 78.0620},
    "Warangal": {"lat": 17.9689, "lng": 79.5941},
    "Yadadri Bhuvanagiri": {"lat": 17.5111, "lng": 78.8889},
}


def get_district_approx_coords(district_name: str) -> Dict[str, float]:
    key = (district_name or "").strip()
    if key in TELANGANA_DISTRICT_COORDS:
        return TELANGANA_DISTRICT_COORDS[key]
    for k, coords in TELANGANA_DISTRICT_COORDS.items():
        if k.lower() == key.lower() or k.lower() in key.lower():
            return coords
    # Default to Telangana geographic center
    return {"lat": 17.8000, "lng": 79.0000}


def ensure_lgd_loaded() -> Dict[str, Any]:
    """Load official LGD JSON extracts into indexed SQLite tables if not yet present."""
    if not ADMIN_JSON.exists():
        return {"loaded": False, "reason": "india_lgd_admin.json not found in backend/app/data"}

    with db_session() as conn:
        state_count = conn.execute("SELECT COUNT(*) FROM lgd_states").fetchone()[0]
        if state_count > 0:
            v_count = conn.execute("SELECT COUNT(*) FROM lgd_villages").fetchone()[0]
            return {"loaded": True, "states": state_count, "villages": v_count}

        admin = json.loads(ADMIN_JSON.read_text(encoding="utf-8"))
        conn.executemany(
            "INSERT OR IGNORE INTO lgd_states (state_code, state_name) VALUES (?, ?)",
            [(s["code"], s["name"]) for s in admin.get("states", [])],
        )
        conn.executemany(
            "INSERT OR IGNORE INTO lgd_districts (district_code, state_code, district_name) VALUES (?, ?, ?)",
            [(d["code"], d["state_code"], d["name"]) for d in admin.get("districts", [])],
        )
        conn.executemany(
            "INSERT OR IGNORE INTO lgd_subdistricts (subdistrict_code, district_code, state_code, subdistrict_name) VALUES (?, ?, ?, ?)",
            [
                (sd["code"], sd["district_code"], sd["state_code"], sd["name"])
                for sd in admin.get("subdistricts", [])
            ],
        )

        v_loaded = 0
        if TG_VILLAGES_JSON.exists():
            villages = json.loads(TG_VILLAGES_JSON.read_text(encoding="utf-8"))
            conn.executemany(
                """
                INSERT OR IGNORE INTO lgd_villages (
                    village_code, subdistrict_code, district_code, state_code,
                    village_name, local_name, category, status, census_2011_code
                ) VALUES (?, ?, ?, '36', ?, ?, ?, ?, ?)
                """,
                [
                    (
                        v["code"],
                        v["subdistrict_code"],
                        v["district_code"],
                        v["name"],
                        v.get("local_name", ""),
                        v.get("category", ""),
                        v.get("status", ""),
                        v.get("census_2011_code", ""),
                    )
                    for v in villages
                ],
            )
            v_loaded = len(villages)

        return {
            "loaded": True,
            "states": len(admin.get("states", [])),
            "districts": len(admin.get("districts", [])),
            "subdistricts": len(admin.get("subdistricts", [])),
            "villages": v_loaded,
        }


def get_locations_meta() -> Dict[str, Any]:
    if META_JSON.exists():
        meta = json.loads(META_JSON.read_text(encoding="utf-8"))
    else:
        meta = {
            "source_name": "Local Government Directory (LGD), Government of India",
            "source_url": "https://lgdirectory.gov.in/downloadDirectory.do",
            "source_export_date": "unknown",
            "counts": {},
        }
    with db_session() as conn:
        meta["loaded_in_db"] = {
            "states": conn.execute("SELECT COUNT(*) FROM lgd_states").fetchone()[0],
            "districts": conn.execute("SELECT COUNT(*) FROM lgd_districts").fetchone()[0],
            "mandals": conn.execute("SELECT COUNT(*) FROM lgd_subdistricts").fetchone()[0],
            "villages": conn.execute("SELECT COUNT(*) FROM lgd_villages").fetchone()[0],
        }
    return meta


def list_states(q: str = "") -> List[Dict[str, str]]:
    with db_session() as conn:
        if q.strip():
            rows = conn.execute(
                "SELECT state_code, state_name FROM lgd_states WHERE LOWER(state_name) LIKE ? ORDER BY state_name ASC",
                (f"%{q.strip().lower()}%",),
            ).fetchall()
        else:
            rows = conn.execute(
                "SELECT state_code, state_name FROM lgd_states ORDER BY CASE WHEN state_code = '36' THEN 0 ELSE 1 END, state_name ASC"
            ).fetchall()
        return [{"code": r["state_code"], "name": r["state_name"]} for r in rows]


def list_districts(state_code: str, q: str = "") -> List[Dict[str, str]]:
    with db_session() as conn:
        if q.strip():
            rows = conn.execute(
                """
                SELECT district_code, state_code, district_name
                FROM lgd_districts
                WHERE state_code = ? AND LOWER(district_name) LIKE ?
                ORDER BY district_name ASC
                """,
                (state_code, f"%{q.strip().lower()}%"),
            ).fetchall()
        else:
            rows = conn.execute(
                """
                SELECT district_code, state_code, district_name
                FROM lgd_districts
                WHERE state_code = ?
                ORDER BY district_name ASC
                """,
                (state_code,),
            ).fetchall()
        return [
            {"code": r["district_code"], "state_code": r["state_code"], "name": r["district_name"]}
            for r in rows
        ]


def list_mandals(district_code: str, q: str = "") -> List[Dict[str, str]]:
    with db_session() as conn:
        if q.strip():
            rows = conn.execute(
                """
                SELECT subdistrict_code, district_code, state_code, subdistrict_name
                FROM lgd_subdistricts
                WHERE district_code = ? AND LOWER(subdistrict_name) LIKE ?
                ORDER BY subdistrict_name ASC
                """,
                (district_code, f"%{q.strip().lower()}%"),
            ).fetchall()
        else:
            rows = conn.execute(
                """
                SELECT subdistrict_code, district_code, state_code, subdistrict_name
                FROM lgd_subdistricts
                WHERE district_code = ?
                ORDER BY subdistrict_name ASC
                """,
                (district_code,),
            ).fetchall()
        return [
            {
                "code": r["subdistrict_code"],
                "district_code": r["district_code"],
                "state_code": r["state_code"],
                "name": r["subdistrict_name"],
            }
            for r in rows
        ]


def list_villages(subdistrict_code: str, q: str = "") -> Dict[str, Any]:
    with db_session() as conn:
        total_for_sd = conn.execute(
            "SELECT COUNT(*) FROM lgd_villages WHERE subdistrict_code = ?",
            (subdistrict_code,),
        ).fetchone()[0]

        if total_for_sd == 0:
            sd = conn.execute(
                "SELECT state_code, subdistrict_name FROM lgd_subdistricts WHERE subdistrict_code = ?",
                (subdistrict_code,),
            ).fetchone()
            st_code = sd["state_code"] if sd else ""
            return {
                "villages": [],
                "data_available": False,
                "message": (
                    "Official village-level LGD data is currently bundled for Telangana (State Code 36). "
                    "For other states, import the official LGD village directory or enter the village in the House Address box."
                    if st_code != "36"
                    else "No villages found in the official LGD directory for this mandal."
                ),
            }

        if q.strip():
            like = f"%{q.strip().lower()}%"
            rows = conn.execute(
                """
                SELECT village_code, subdistrict_code, district_code, village_name, local_name, category, census_2011_code
                FROM lgd_villages
                WHERE subdistrict_code = ? AND (LOWER(village_name) LIKE ? OR LOWER(local_name) LIKE ?)
                ORDER BY village_name ASC
                """,
                (subdistrict_code, like, like),
            ).fetchall()
        else:
            rows = conn.execute(
                """
                SELECT village_code, subdistrict_code, district_code, village_name, local_name, category, census_2011_code
                FROM lgd_villages
                WHERE subdistrict_code = ?
                ORDER BY village_name ASC
                """,
                (subdistrict_code,),
            ).fetchall()

        return {
            "villages": [
                {
                    "code": r["village_code"],
                    "subdistrict_code": r["subdistrict_code"],
                    "district_code": r["district_code"],
                    "name": r["village_name"],
                    "local_name": r["local_name"],
                    "category": r["category"],
                    "census_2011_code": r["census_2011_code"],
                }
                for r in rows
            ],
            "data_available": True,
            "message": "",
        }


def resolve_hierarchy_by_codes(
    state_code: str = "",
    district_code: str = "",
    mandal_code: str = "",
    village_code: str = "",
) -> Dict[str, str]:
    """Validate and look up authoritative LGD display names for supplied codes."""
    result = {
        "state_code": state_code.strip(),
        "state_name": "",
        "district_code": district_code.strip(),
        "district_name": "",
        "mandal_code": mandal_code.strip(),
        "mandal_name": "",
        "village_code": village_code.strip(),
        "village_name": "",
    }
    with db_session() as conn:
        if result["village_code"]:
            r = conn.execute(
                """
                SELECT v.village_code, v.village_name, sd.subdistrict_code, sd.subdistrict_name,
                       d.district_code, d.district_name, s.state_code, s.state_name
                FROM lgd_villages v
                JOIN lgd_subdistricts sd ON sd.subdistrict_code = v.subdistrict_code
                JOIN lgd_districts d ON d.district_code = sd.district_code
                JOIN lgd_states s ON s.state_code = d.state_code
                WHERE v.village_code = ?
                """,
                (result["village_code"],),
            ).fetchone()
            if r:
                return {
                    "state_code": r["state_code"],
                    "state_name": r["state_name"],
                    "district_code": r["district_code"],
                    "district_name": r["district_name"],
                    "mandal_code": r["subdistrict_code"],
                    "mandal_name": r["subdistrict_name"],
                    "village_code": r["village_code"],
                    "village_name": r["village_name"],
                }

        if result["mandal_code"]:
            r = conn.execute(
                """
                SELECT sd.subdistrict_code, sd.subdistrict_name,
                       d.district_code, d.district_name, s.state_code, s.state_name
                FROM lgd_subdistricts sd
                JOIN lgd_districts d ON d.district_code = sd.district_code
                JOIN lgd_states s ON s.state_code = d.state_code
                WHERE sd.subdistrict_code = ?
                """,
                (result["mandal_code"],),
            ).fetchone()
            if r:
                result.update(
                    {
                        "state_code": r["state_code"],
                        "state_name": r["state_name"],
                        "district_code": r["district_code"],
                        "district_name": r["district_name"],
                        "mandal_code": r["subdistrict_code"],
                        "mandal_name": r["subdistrict_name"],
                    }
                )
                return result

        if result["district_code"]:
            r = conn.execute(
                """
                SELECT d.district_code, d.district_name, s.state_code, s.state_name
                FROM lgd_districts d
                JOIN lgd_states s ON s.state_code = d.state_code
                WHERE d.district_code = ?
                """,
                (result["district_code"],),
            ).fetchone()
            if r:
                result.update(
                    {
                        "state_code": r["state_code"],
                        "state_name": r["state_name"],
                        "district_code": r["district_code"],
                        "district_name": r["district_name"],
                    }
                )
                return result

        if result["state_code"]:
            r = conn.execute(
                "SELECT state_code, state_name FROM lgd_states WHERE state_code = ?",
                (result["state_code"],),
            ).fetchone()
            if r:
                result["state_name"] = r["state_name"]

    return result


def resolve_village_by_name(village_name: str) -> Dict[str, str]:
    """Best-effort lookup when a compact SRK1| offline SMS/QR carries only a village name."""
    name = (village_name or "").strip().lower()
    if len(name) < 3:
        return {}
    with db_session() as conn:
        rows = conn.execute(
            """
            SELECT v.village_code, v.village_name, sd.subdistrict_code, sd.subdistrict_name,
                   d.district_code, d.district_name, s.state_code, s.state_name
            FROM lgd_villages v
            JOIN lgd_subdistricts sd ON sd.subdistrict_code = v.subdistrict_code
            JOIN lgd_districts d ON d.district_code = sd.district_code
            JOIN lgd_states s ON s.state_code = d.state_code
            WHERE LOWER(v.village_name) = ?
            LIMIT 2
            """,
            (name,),
        ).fetchall()
        # Only auto-assign when uniquely matched to avoid wrong-district assignment
        if len(rows) == 1:
            r = rows[0]
            return {
                "state_code": r["state_code"],
                "state_name": r["state_name"],
                "district_code": r["district_code"],
                "district_name": r["district_name"],
                "mandal_code": r["subdistrict_code"],
                "mandal_name": r["subdistrict_name"],
                "village_code": r["village_code"],
                "village_name": r["village_name"],
            }
    return {}
