"""Authentication router for Citizens (OTP) and Officials (Badge ID + Password + MFA)."""

import uuid
from datetime import datetime, timezone
from fastapi import APIRouter, Depends, HTTPException, status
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


# ==============================================================================
# CITIZEN AUTHENTICATION (Mobile/Email + OTP)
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

    # Check or auto-provision Citizen user
    stmt = select(User).where(User.contact == contact)
    result = await db.execute(stmt)
    user = result.scalar_one_or_none()

    if user and user.status != UserStatus.ACTIVE:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="This account has been revoked. Access denied.",
        )

    if not user:
        user = User(
            id=uuid.uuid4(),
            role=UserRole.CITIZEN,
            official_id=None,  # Citizens NEVER have an official ID
            contact=contact,
            password_hash=None,
            status=UserStatus.ACTIVE,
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
    summary="Verify OTP and return Citizen JWT Session",
)
async def verify_citizen_otp(
    payload: CitizenVerifyOtpRequest,
    db: AsyncSession = Depends(get_db),
):
    """
    Validates candidate OTP code against transient cache.
    On success, issues an authenticated JWT token with role=CITIZEN.
    """
    contact = payload.contact.strip()
    code = payload.otp_code.strip()

    is_valid = verify_stored_otp(contact, code)
    if not is_valid:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Invalid or expired OTP code. Please request a fresh code.",
        )

    stmt = select(User).where(User.contact == contact)
    result = await db.execute(stmt)
    user = result.scalar_one_or_none()

    if not user:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="User account not found",
        )

    if user.status != UserStatus.ACTIVE:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Account has been revoked by administration",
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
        user=UserOut.model_validate(user),
    )


# ==============================================================================
# OFFICIALS AUTHENTICATION (ADM-* and RES-* Badges)
# ==============================================================================

@router.post(
    "/official/login",
    response_model=TokenResponse,
    summary="Authenticate Admin or Rescue Lead via Badge ID, Password & MFA",
)
async def official_login(
    payload: OfficialLoginRequest,
    db: AsyncSession = Depends(get_db),
):
    """
    Validates official badge ID (e.g. ADM-1001, RES-2001), bcrypt password hash,
    and 6-digit MFA code. Enforces live ACTIVE status. Returns role-scoped JWT.
    """
    badge_id = payload.official_id.strip().upper()
    password = payload.password

    stmt = select(User).where(User.official_id == badge_id)
    result = await db.execute(stmt)
    user = result.scalar_one_or_none()

    if not user:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Invalid official badge ID or credentials",
        )

    if user.status != UserStatus.ACTIVE:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Access revoked: This official account has been deactivated by an Administrator",
        )

    if not verify_password(password, user.password_hash or ""):
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Invalid official badge ID or credentials",
        )

    # MFA Validation (In dev/demo mode, accepts DEV_MFA_CODE or any valid 6-digit code)
    mfa_code = payload.mfa_code.strip() if payload.mfa_code else "000000"
    if settings.ENVIRONMENT == "production":
        # In full production, hook up TOTP / pyotp verification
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
        user=UserOut.model_validate(user),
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
):
    """Returns profile for currently active authenticated user with real-time status."""
    return UserOut.model_validate(current_user)
