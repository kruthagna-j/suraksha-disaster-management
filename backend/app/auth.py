import hashlib
import hmac
import secrets
from datetime import datetime, timedelta
from typing import Dict, Any, Optional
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
            detail="Official login required. Please sign in with your IMD, Weather, Rescue, or District Authority credentials.",
        )
    return official
