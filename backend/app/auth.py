"""Authentication, JWT token lifecycle, password hashing, and RBAC dependency injectors."""

import logging
import uuid
from datetime import datetime, timedelta, timezone
from typing import Dict, Optional

import bcrypt
from fastapi import Depends, HTTPException, status
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer
from jose import JWTError, jwt
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.config import settings
from app.database import get_db
from app.models import User, UserRole, UserStatus

logger = logging.getLogger("resilio.auth")

# HTTP Bearer scheme
security = HTTPBearer(auto_error=False)

# In-memory transient OTP cache: { contact: {"code": "...", "expires_at": datetime} }
# In a distributed multi-node production deployment, replace with Redis
_OTP_CACHE: Dict[str, Dict[str, any]] = {}


# ==============================================================================
# PASSWORD & HASHING HELPERS (Direct bcrypt for Python 3.12 / bcrypt 5.x)
# ==============================================================================

def verify_password(plain_password: str, hashed_password: str) -> bool:
    """Verifies a plaintext password against a stored bcrypt hash safely."""
    if not plain_password or not hashed_password:
        return False
    try:
        return bcrypt.checkpw(
            plain_password.encode("utf-8"),
            hashed_password.encode("utf-8"),
        )
    except Exception as exc:
        logger.warning("Password verification failed safely: %s", exc)
        return False


def get_password_hash(password: str) -> str:
    """Generates a bcrypt hash (12 rounds) for a plaintext password."""
    salt = bcrypt.gensalt(rounds=12)
    return bcrypt.hashpw(password.encode("utf-8"), salt).decode("utf-8")


# ==============================================================================
# JWT TOKEN LIFECYCLE
# ==============================================================================

def create_access_token(
    subject: str,
    role: str,
    user_id: Optional[str] = None,
    expires_delta: Optional[timedelta] = None,
) -> str:
    """Creates a signed JWT access token containing subject, role, and user_id."""
    if expires_delta:
        expire = datetime.now(timezone.utc) + expires_delta
    else:
        expire = datetime.now(timezone.utc) + timedelta(minutes=settings.ACCESS_TOKEN_EXPIRE_MINUTES)

    to_encode = {
        "sub": subject,
        "role": role,
        "user_id": user_id,
        "exp": expire,
        "iat": datetime.now(timezone.utc),
    }
    encoded_jwt = jwt.encode(to_encode, settings.JWT_SECRET, algorithm=settings.JWT_ALGORITHM)
    return encoded_jwt


def decode_access_token(token: str) -> dict:
    """Decodes and validates JWT signature and expiry."""
    try:
        payload = jwt.decode(
            token,
            settings.JWT_SECRET,
            algorithms=[settings.JWT_ALGORITHM],
        )
        return payload
    except JWTError:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Invalid, expired, or malformed authentication token",
            headers={"WWW-Authenticate": "Bearer"},
        )


# ==============================================================================
# OTP LIFECYCLE (Time-Bound with Dev Fallback)
# ==============================================================================

def generate_and_store_otp(contact: str) -> str:
    """Generates a time-bound 6-digit OTP code and caches it with TTL."""
    # If in development or demo mode, use configured dev code or random
    otp_code = settings.DEV_OTP_CODE if settings.ENVIRONMENT == "development" else str(uuid.uuid4().int)[:6]
    expires_at = datetime.now(timezone.utc) + timedelta(minutes=settings.OTP_EXPIRY_MINUTES)
    
    _OTP_CACHE[contact] = {
        "code": otp_code,
        "expires_at": expires_at,
    }
    return otp_code


def verify_stored_otp(contact: str, code: str) -> bool:
    """Verifies candidate OTP code against cache, checking expiry and dev fallback."""
    # Allow developer master code in development mode
    if settings.ENVIRONMENT == "development" and code == settings.DEV_OTP_CODE:
        return True

    entry = _OTP_CACHE.get(contact)
    if not entry:
        return False

    if datetime.now(timezone.utc) > entry["expires_at"]:
        _OTP_CACHE.pop(contact, None)
        return False

    if entry["code"] == code:
        _OTP_CACHE.pop(contact, None)  # One-time use
        return True

    return False


# ==============================================================================
# RBAC & USER DEPENDENCY INJECTORS
# ==============================================================================

async def get_current_user(
    credentials: Optional[HTTPAuthorizationCredentials] = Depends(security),
    db: AsyncSession = Depends(get_db),
) -> User:
    """
    Extracts JWT from Authorization Bearer header, validates claims,
    and performs a live database lookup to ensure the account is ACTIVE.
    Revoked accounts fail immediately with HTTP 403 Forbidden.
    """
    if not credentials:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Authentication credentials were not provided",
            headers={"WWW-Authenticate": "Bearer"},
        )

    payload = decode_access_token(credentials.credentials)
    user_id_str = payload.get("user_id")
    subject = payload.get("sub")

    if not user_id_str and not subject:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Token payload is missing user identifiers",
        )

    # Database query for live user record
    stmt = select(User)
    if user_id_str:
        try:
            user_uuid = uuid.UUID(user_id_str)
            stmt = stmt.where(User.id == user_uuid)
        except ValueError:
            stmt = stmt.where(User.contact == subject)
    else:
        stmt = stmt.where(User.contact == subject)

    result = await db.execute(stmt)
    user = result.scalar_one_or_none()

    if not user:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="User account no longer exists in system",
        )

    # Strict Live Revocation Check
    if user.status != UserStatus.ACTIVE:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Access denied: Your account has been REVOKED by an administrator",
        )

    return user


async def get_optional_current_user(
    credentials: Optional[HTTPAuthorizationCredentials] = Depends(security),
    db: AsyncSession = Depends(get_db),
) -> Optional[User]:
    """Optional user dependency for endpoints allowing both authenticated Citizens and Guest sessions."""
    if not credentials:
        return None
    try:
        return await get_current_user(credentials, db)
    except HTTPException:
        return None


def require_role(*allowed_roles: UserRole):
    """Factory creating an endpoint dependency that enforces specified UserRole(s)."""
    async def role_checker(current_user: User = Depends(get_current_user)) -> User:
        if current_user.role not in allowed_roles:
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail=f"Operation not permitted. Required role: {[r.value for r in allowed_roles]} (current: {current_user.role.value})",
            )
        return current_user
    return role_checker
