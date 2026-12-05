from datetime import datetime, timedelta, timezone
import hashlib
import hmac
import os
import secrets

from fastapi import Depends, HTTPException
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer
from sqlalchemy import delete, select
from sqlalchemy.orm import Session

from .database import get_db
from .engine import new_id
from .models import User, UserSession

PBKDF2_ITERATIONS = 120_000
bearer_scheme = HTTPBearer(auto_error=False)


def _utc_now() -> datetime:
    return datetime.now(timezone.utc)


def _as_utc(dt: datetime) -> datetime:
    return dt if dt.tzinfo is not None else dt.replace(tzinfo=timezone.utc)


def is_production() -> bool:
    return os.getenv("TRUSTCHAIN_ENV", "development").strip().lower() == "production"


def get_demo_credentials() -> tuple[str, str] | None:
    """Return configured demo credentials only when demo auth is explicitly active.

    In production (TRUSTCHAIN_ENV=production), no default password is ever used;
    both TRUSTCHAIN_DEMO_EMAIL and TRUSTCHAIN_DEMO_PASSWORD must be explicitly provided.
    """
    enabled_flag = os.getenv("TRUSTCHAIN_DEMO_ENABLED", "").strip().lower()
    if enabled_flag == "false":
        return None

    env_email = os.getenv("TRUSTCHAIN_DEMO_EMAIL", "").strip().lower()
    env_password = os.getenv("TRUSTCHAIN_DEMO_PASSWORD", "")

    if is_production():
        if env_email and env_password:
            return env_email, env_password
        return None

    return (
        env_email or "analyst@trustchain.ai",
        env_password or "TrustChain123!",
    )


def auth_public_config() -> dict:
    creds = get_demo_credentials()
    return {
        "demo_enabled": creds is not None,
        "demo_email": creds[0] if creds is not None else None,
        "environment": "production" if is_production() else "development",
    }


def hash_password(password: str) -> str:
    salt = secrets.token_bytes(16)
    derived = hashlib.pbkdf2_hmac("sha256", password.encode("utf-8"), salt, PBKDF2_ITERATIONS)
    return f"pbkdf2_sha256${PBKDF2_ITERATIONS}${salt.hex()}${derived.hex()}"


def verify_password(password: str, stored_hash: str) -> bool:
    try:
        scheme, iterations_raw, salt_hex, hash_hex = stored_hash.split("$", 3)
        if scheme != "pbkdf2_sha256":
            return False
        iterations = int(iterations_raw)
        salt = bytes.fromhex(salt_hex)
        expected = bytes.fromhex(hash_hex)
    except (ValueError, TypeError):
        return False
    candidate = hashlib.pbkdf2_hmac("sha256", password.encode("utf-8"), salt, iterations)
    return hmac.compare_digest(candidate, expected)


def hash_token(token: str) -> str:
    return hashlib.sha256(token.encode("utf-8")).hexdigest()


def user_initials(name: str) -> str:
    parts = [part for part in name.strip().split() if part]
    if not parts:
        return "U"
    if len(parts) == 1:
        return parts[0][:2].upper()
    return f"{parts[0][0]}{parts[-1][0]}".upper()


def user_dict(user: User) -> dict:
    return {
        "id": user.id,
        "name": user.name,
        "email": user.email,
        "initials": user_initials(user.name),
        "role": user.role,
        "created_at": _as_utc(user.created_at).isoformat() if user.created_at else None,
    }


def ensure_demo_user(db: Session) -> User | None:
    creds = get_demo_credentials()
    if creds is None:
        return None
    demo_email, demo_password = creds
    user = db.scalar(select(User).where(User.email == demo_email))
    if user is None:
        user = User(
            id=new_id(),
            name="Demo Analyst",
            email=demo_email,
            role="Decision auditor",
            password_hash=hash_password(demo_password),
        )
        db.add(user)
        db.commit()
        db.refresh(user)
    elif not verify_password(demo_password, user.password_hash):
        user.password_hash = hash_password(demo_password)
        db.commit()
    return user


def create_session(db: Session, user: User, remember: bool = True) -> str:
    now = _utc_now()
    db.execute(delete(UserSession).where(UserSession.user_id == user.id, UserSession.expires_at <= now))
    raw_token = secrets.token_urlsafe(32)
    ttl = timedelta(days=7) if remember else timedelta(hours=12)
    session = UserSession(
        id=new_id(),
        user_id=user.id,
        token_hash=hash_token(raw_token),
        expires_at=now + ttl,
    )
    db.add(session)
    db.commit()
    return raw_token


def resolve_session(
    credentials: HTTPAuthorizationCredentials | None = Depends(bearer_scheme),
    db: Session = Depends(get_db),
) -> UserSession:
    if credentials is None or credentials.scheme.lower() != "bearer" or not credentials.credentials:
        raise HTTPException(401, "Authentication required. Please sign in.")
    token_digest = hash_token(credentials.credentials)
    session = db.scalar(select(UserSession).where(UserSession.token_hash == token_digest))
    if session is None:
        raise HTTPException(401, "Your session is invalid or has expired. Please sign in again.")
    if _as_utc(session.expires_at) <= _utc_now():
        db.delete(session)
        db.commit()
        raise HTTPException(401, "Your session has expired. Please sign in again.")
    return session


def get_current_user(session: UserSession = Depends(resolve_session)) -> User:
    return session.user
