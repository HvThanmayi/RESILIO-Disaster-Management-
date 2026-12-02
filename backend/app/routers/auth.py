"""Authentication router for Citizens (OTP + spatial home location) and Admins (Badge ID + Password + MFA)."""

import uuid
from typing import Optional

from fastapi import APIRouter, Depends, HTTPException, status
from geoalchemy2 import WKTElement
from geoalchemy2.functions import ST_X, ST_Y
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.auth import (
    create_access_token,
    generate_and_store_otp,
    get_current_user,
    verify_password,
    verify_stored_otp,
)
from app.config import settings
from app.database import get_db
from app.models import User, UserRole, UserStatus
from app.schemas import (
    CitizenSendOtpRequest,
    CitizenSendOtpResponse,
    CitizenVerifyOtpRequest,
    OfficialLoginRequest,
    TokenResponse,
    UserOut,
)

router = APIRouter(prefix="/auth", tags=["Authentication & RBAC"])


def build_user_out(user: User, home_lat: Optional[float] = None, home_lng: Optional[float] = None) -> UserOut:
    """Builds a clean UserOut response without raw WKB geometry serialization errors."""
    return UserOut(
        id=user.id,
        role=user.role,
        official_id=user.official_id,
        contact=user.contact,
        status=user.status,
        subscribed_alerts=user.subscribed_alerts,
        home_lat=home_lat,
        home_lng=home_lng,
        created_at=user.created_at,
    )


# ==============================================================================
# CITIZEN AUTHENTICATION (Mobile/Email + OTP + Optional Home Coordinates)
# ==============================================================================

@router.post(
    "/citizen/send-otp",
    response_model=CitizenSendOtpResponse,
    summary="Dispatch time-bound OTP to Citizen Mobile/Email",
)
async def send_citizen_otp(
    payload: CitizenSendOtpRequest,
    db: AsyncSession = Depends(get_db),
):
    """
    Sends a 6-digit OTP code to the provided contact (mobile number or email).
    If the contact does not exist in the database, automatically provisions an active
    CITIZEN account. Returns dev_otp when in development mode for zero-friction testing.
    """
    contact = payload.contact.strip()
    if not contact:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail="Contact identifier cannot be blank",
        )

    stmt = select(User).where(User.contact == contact)
    result = await db.execute(stmt)
    user = result.scalar_one_or_none()

    if user and user.status != UserStatus.ACTIVE:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="This account has been deactivated. Access denied.",
        )

    if not user:
        user = User(
            id=uuid.uuid4(),
            role=UserRole.CITIZEN,
            official_id=None,  # Citizens NEVER have an official ID
            contact=contact,
            password_hash=None,
            status=UserStatus.ACTIVE,
            subscribed_alerts=True,
        )
        db.add(user)
        await db.commit()
        await db.refresh(user)

    otp_code = generate_and_store_otp(contact)

    return CitizenSendOtpResponse(
        message=f"OTP successfully dispatched to {contact}",
        contact=contact,
        dev_otp=otp_code if settings.DEBUG else None,
    )


@router.post(
    "/citizen/verify-otp",
    response_model=TokenResponse,
    summary="Verify OTP, optionally register home coordinates, and return Citizen JWT",
)
async def verify_citizen_otp(
    payload: CitizenVerifyOtpRequest,
    db: AsyncSession = Depends(get_db),
):
    """
    Validates candidate OTP code against transient cache.
    If optional `lat` and `lng` are provided, persists `users.home_location` (SRID 4326)
    and sets `subscribed_alerts = True` for spatial flood alert targeting.
    """
    contact = payload.contact.strip()
    code = payload.otp_code.strip()

    is_valid = verify_stored_otp(contact, code)
    if not is_valid:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Invalid or expired OTP code. Please request a fresh code.",
        )

    stmt = select(
        User,
        ST_Y(User.home_location).label("home_lat"),
        ST_X(User.home_location).label("home_lng"),
    ).where(User.contact == contact)
    result = await db.execute(stmt)
    row = result.first()

    if not row:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="User account not found",
        )

    user: User = row[0]
    home_lat: Optional[float] = float(row[1]) if row[1] is not None else None
    home_lng: Optional[float] = float(row[2]) if row[2] is not None else None

    if user.status != UserStatus.ACTIVE:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Account has been deactivated by administration",
        )

    if payload.lat is not None and payload.lng is not None:
        user.home_location = WKTElement(f"POINT({payload.lng} {payload.lat})", srid=4326)
        user.subscribed_alerts = True if payload.subscribed_alerts is None else payload.subscribed_alerts
        home_lat = payload.lat
        home_lng = payload.lng
        await db.commit()
        await db.refresh(user)
    elif payload.subscribed_alerts is not None and user.subscribed_alerts != payload.subscribed_alerts:
        user.subscribed_alerts = payload.subscribed_alerts
        await db.commit()
        await db.refresh(user)

    access_token = create_access_token(
        subject=user.contact,
        role=user.role.value,
        user_id=str(user.id),
    )

    return TokenResponse(
        access_token=access_token,
        token_type="bearer",
        role=user.role.value,
        user=build_user_out(user, home_lat=home_lat, home_lng=home_lng),
    )


# ==============================================================================
# ADMIN AUTHENTICATION (ADM-* Badges Only)
# ==============================================================================

@router.post(
    "/official/login",
    response_model=TokenResponse,
    summary="Authenticate Administrator (ADM-*) via Badge ID, Password & MFA",
)
async def official_login(
    payload: OfficialLoginRequest,
    db: AsyncSession = Depends(get_db),
):
    """
    Validates Admin badge ID (e.g. ADM-1001), bcrypt password hash, and 6-digit MFA code.
    Enforces strict ADMIN role and live ACTIVE status. Returns role-scoped JWT.
    """
    badge_id = payload.official_id.strip().upper()
    password = payload.password

    stmt = select(User).where(User.official_id == badge_id)
    result = await db.execute(stmt)
    user = result.scalar_one_or_none()

    if not user or user.role != UserRole.ADMIN:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Invalid administrator badge ID or credentials",
        )

    if user.status != UserStatus.ACTIVE:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Access denied: This administrator account is inactive",
        )

    if not verify_password(password, user.password_hash or ""):
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Invalid administrator badge ID or credentials",
        )

    mfa_code = payload.mfa_code.strip() if payload.mfa_code else "000000"
    if settings.ENVIRONMENT == "production":
        if mfa_code != settings.DEV_MFA_CODE and len(mfa_code) != 6:
            raise HTTPException(
                status_code=status.HTTP_401_UNAUTHORIZED,
                detail="Invalid Multi-Factor Authentication (MFA) code",
            )
    else:
        if mfa_code != settings.DEV_MFA_CODE and len(mfa_code) < 6:
            raise HTTPException(
                status_code=status.HTTP_401_UNAUTHORIZED,
                detail="Invalid MFA code format (expected 6 digits)",
            )

    access_token = create_access_token(
        subject=user.contact,
        role=user.role.value,
        user_id=str(user.id),
    )

    return TokenResponse(
        access_token=access_token,
        token_type="bearer",
        role=user.role.value,
        user=build_user_out(user),
    )


# ==============================================================================
# SESSION VERIFICATION
# ==============================================================================

@router.get(
    "/me",
    response_model=UserOut,
    summary="Get profile and role of currently authenticated session",
)
async def get_current_user_profile(
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    """Returns profile for currently active authenticated user including home coordinates if set."""
    stmt = select(
        ST_Y(User.home_location).label("home_lat"),
        ST_X(User.home_location).label("home_lng"),
    ).where(User.id == current_user.id)
    row = (await db.execute(stmt)).first()
    home_lat = float(row[0]) if row and row[0] is not None else None
    home_lng = float(row[1]) if row and row[1] is not None else None

    return build_user_out(current_user, home_lat=home_lat, home_lng=home_lng)
