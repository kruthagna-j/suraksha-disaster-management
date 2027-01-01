import hashlib
import hmac
import secrets
import time
from datetime import datetime, timedelta
from typing import Dict, Any, Optional, Tuple
from fastapi import Depends, Header, HTTPException

from app.database import db_session

SESSION_TTL_HOURS = 12


def hash_password(password: str, salt: Optional[str] = None) -> str:
    if salt is None:
        salt = secrets.token_hex(16)
    dk = hashlib.scrypt(password.encode("utf-8"), salt=salt.encode("utf-8"), n=2**14, r=8, p=1)
    return f"scrypt${salt}${dk.hex()}"


def verify_password(password: str, stored_hash: str) -> bool:
    try:
        algo, salt, expected_hex = stored_hash.split("$", 2)
        if algo != "scrypt":
            return False
        candidate = hash_password(password, salt)
        return hmac.compare_digest(candidate, stored_hash)
    except Exception:
        return False


def _hash_token(token: str) -> str:
    return hashlib.sha256(token.encode("utf-8")).hexdigest()


def create_session(official_id: int) -> Dict[str, str]:
    token = secrets.token_urlsafe(32)
    now = datetime.now()
    expires = now + timedelta(hours=SESSION_TTL_HOURS)
    with db_session() as conn:
        conn.execute("DELETE FROM auth_sessions WHERE expires_at < ?", (now.strftime("%Y-%m-%d %H:%M:%S"),))
        conn.execute(
            "INSERT INTO auth_sessions (token_hash, official_id, created_at, expires_at) VALUES (?, ?, ?, ?)",
            (
                _hash_token(token),
                official_id,
                now.strftime("%Y-%m-%d %H:%M:%S"),
                expires.strftime("%Y-%m-%d %H:%M:%S"),
            ),
        )
    return {"token": token, "expires_at": expires.strftime("%Y-%m-%d %H:%M:%S")}


def delete_session(token: str) -> None:
    if not token:
        return
    with db_session() as conn:
        conn.execute("DELETE FROM auth_sessions WHERE token_hash = ?", (_hash_token(token),))


def delete_sessions_for_official(official_id: int, except_token: Optional[str] = None) -> None:
    with db_session() as conn:
        if except_token:
            conn.execute(
                "DELETE FROM auth_sessions WHERE official_id = ? AND token_hash != ?",
                (official_id, _hash_token(except_token)),
            )
        else:
            conn.execute("DELETE FROM auth_sessions WHERE official_id = ?", (official_id,))


def _sanitize_official(row: Any) -> Dict[str, Any]:
    return {
        "id": row["id"],
        "email": row["email"],
        "full_name": row["full_name"],
        "department": row["department"],
        "designation": row["designation"],
        "operating_area": row["operating_area"],
        "badge_id": row["badge_id"],
        "phone": row["phone"],
        "is_active": bool(row["is_active"]),
    }


def _extract_bearer(authorization: Optional[str]) -> Optional[str]:
    if not authorization:
        return None
    parts = authorization.strip().split(" ", 1)
    if len(parts) == 2 and parts[0].lower() == "bearer":
        return parts[1].strip()
    return None


def get_current_official_optional(authorization: Optional[str] = Header(default=None)) -> Optional[Dict[str, Any]]:
    token = _extract_bearer(authorization)
    if not token:
        return None
    token_hash = _hash_token(token)
    now_str = datetime.now().strftime("%Y-%m-%d %H:%M:%S")
    with db_session() as conn:
        row = conn.execute(
            """
            SELECT o.*, s.expires_at
            FROM auth_sessions s
            JOIN official_accounts o ON o.id = s.official_id
            WHERE s.token_hash = ? AND o.is_active = 1
            """,
            (token_hash,),
        ).fetchone()
        if not row or row["expires_at"] < now_str:
            if row:
                conn.execute("DELETE FROM auth_sessions WHERE token_hash = ?", (token_hash,))
            return None
        return _sanitize_official(row)


def require_official(official: Optional[Dict[str, Any]] = Depends(get_current_official_optional)) -> Dict[str, Any]:
    if not official:
        raise HTTPException(
            status_code=401,
            detail="Please sign in with your government officer account to open this page.",
        )
    return official


def require_departments(*allowed: str):
    """Strict department-level RBAC dependency."""
    def _checker(official: Dict[str, Any] = Depends(require_official)) -> Dict[str, Any]:
        if official["department"] not in allowed:
            needed = " or ".join(allowed)
            raise HTTPException(
                status_code=403,
                detail=f"Your department ({official['department']}) cannot perform this action. Only {needed} officers are allowed.",
            )
        return official
    return _checker


def check_rate_limit(bucket_key: str, max_requests: int, window_seconds: int) -> None:
    """SQLite-backed sliding window rate limiter to prevent brute-force login & spam."""
    now_ts = int(time.time())
    with db_session() as conn:
        # Opportunistically clean very old buckets
        conn.execute("DELETE FROM rate_limits WHERE window_start < ?", (now_ts - 3600,))
        row = conn.execute("SELECT count, window_start FROM rate_limits WHERE bucket_key = ?", (bucket_key,)).fetchone()
        if not row or (now_ts - row["window_start"]) >= window_seconds:
            conn.execute(
                "INSERT OR REPLACE INTO rate_limits (bucket_key, count, window_start) VALUES (?, 1, ?)",
                (bucket_key, now_ts),
            )
            return
        if row["count"] >= max_requests:
            retry_after = max(1, window_seconds - (now_ts - row["window_start"]))
            raise HTTPException(
                status_code=429,
                detail=f"Too many attempts. Please wait {retry_after} seconds and try again.",
            )
        conn.execute(
            "UPDATE rate_limits SET count = count + 1 WHERE bucket_key = ?",
            (bucket_key,),
        )


def log_audit(
    official: Dict[str, Any],
    action: str,
    entity_type: str,
    summary: str,
    entity_id: str = "",
    client_ip: str = "",
) -> None:
    """Writes an append-only officer activity record to audit_logs."""
    now_str = datetime.now().strftime("%Y-%m-%d %H:%M:%S")
    with db_session() as conn:
        conn.execute(
            """
            INSERT INTO audit_logs (
                actor_name, actor_email, department, badge_id,
                action, entity_type, entity_id, summary, client_ip, created_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            """,
            (
                official.get("full_name", "Unknown"),
                official.get("email", "unknown"),
                official.get("department", "Unknown"),
                official.get("badge_id", ""),
                action,
                entity_type,
                str(entity_id or ""),
                summary,
                client_ip,
                now_str,
            ),
        )


def get_permissions_for_department(department: str) -> Dict[str, bool]:
    """Explicit UI & documentation permission map matching backend RBAC checks."""
    return {
        "can_draft_warnings": department in ("IMD / Weather", "District Authority"),
        "can_review_approve_publish": department == "District Authority",
        "can_cancel_warnings": department == "District Authority",
        "can_check_unconfirmed": department == "District Authority",
        "can_manage_families": department in ("District Authority", "Rescue / NDRF-SDRF"),
        "can_delete_families": department == "District Authority",
        "can_verify_reports": department in ("District Authority", "IMD / Weather", "Rescue / NDRF-SDRF"),
        "can_manage_rescue_visits": department in ("District Authority", "Rescue / NDRF-SDRF"),
        "can_manage_workers": department in ("District Authority", "Rescue / NDRF-SDRF"),
        "can_verify_workers": department == "District Authority",
        "can_manage_shelters": department in ("District Authority", "Rescue / NDRF-SDRF"),
        "can_manage_officers": department == "District Authority",
        "can_view_audit_log": department == "District Authority",
        "can_export_reports": department in ("District Authority", "IMD / Weather", "Rescue / NDRF-SDRF"),
        "can_clear_or_reset_cases": department == "District Authority",
        "can_remove_volunteers": department in ("District Authority", "Rescue / NDRF-SDRF"),
    }


# ---------------- SEPARATE VOLUNTEER SESSION AUTH ----------------

def _sanitize_volunteer(row: Any) -> Dict[str, Any]:
    return {
        "id": row["id"],
        "volunteer_code": row["volunteer_code"],
        "name": row["name"],
        "phone": row["phone"],
        "assigned_area": row["assigned_area"],
        "village": row["village"],
        "state_code": row["state_code"],
        "state_name": row["state_name"],
        "district_code": row["district_code"],
        "district_name": row["district_name"],
        "mandal_code": row["mandal_code"],
        "mandal_name": row["mandal_name"],
        "availability": row["availability"],
        "verification_status": row["verification_status"],
        "skills": row["skills"],
        "is_active": bool(row["is_active"]) if "is_active" in row.keys() else True,
    }


def create_volunteer_session(volunteer_id: int) -> Dict[str, str]:
    token = "vol_" + secrets.token_urlsafe(32)
    now = datetime.now()
    expires = now + timedelta(hours=24)
    with db_session() as conn:
        conn.execute("DELETE FROM volunteer_sessions WHERE expires_at < ?", (now.strftime("%Y-%m-%d %H:%M:%S"),))
        conn.execute(
            "INSERT INTO volunteer_sessions (token_hash, volunteer_id, created_at, expires_at) VALUES (?, ?, ?, ?)",
            (
                _hash_token(token),
                volunteer_id,
                now.strftime("%Y-%m-%d %H:%M:%S"),
                expires.strftime("%Y-%m-%d %H:%M:%S"),
            ),
        )
    return {"token": token, "expires_at": expires.strftime("%Y-%m-%d %H:%M:%S")}


def delete_volunteer_session(token: str) -> None:
    if not token:
        return
    with db_session() as conn:
        conn.execute("DELETE FROM volunteer_sessions WHERE token_hash = ?", (_hash_token(token),))


def delete_sessions_for_volunteer(volunteer_id: int) -> None:
    with db_session() as conn:
        conn.execute("DELETE FROM volunteer_sessions WHERE volunteer_id = ?", (volunteer_id,))


def require_volunteer(authorization: Optional[str] = Header(default=None)) -> Dict[str, Any]:
    token = _extract_bearer(authorization)
    if not token:
        raise HTTPException(
            status_code=401,
            detail="Please sign in with your Volunteer ID (or phone number) and PIN.",
        )
    token_hash = _hash_token(token)
    now_str = datetime.now().strftime("%Y-%m-%d %H:%M:%S")
    with db_session() as conn:
        row = conn.execute(
            """
            SELECT v.*, s.expires_at
            FROM volunteer_sessions s
            JOIN volunteers v ON v.id = s.volunteer_id
            WHERE s.token_hash = ? AND v.is_active = 1
            """,
            (token_hash,),
        ).fetchone()
        if not row or row["expires_at"] < now_str:
            if row:
                conn.execute("DELETE FROM volunteer_sessions WHERE token_hash = ?", (token_hash,))
            raise HTTPException(
                status_code=401,
                detail="Your volunteer session expired. Please sign in again.",
            )
        return _sanitize_volunteer(row)
