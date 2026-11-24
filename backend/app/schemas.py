"""Pydantic schemas for request/response serialization and validation."""

import uuid
from datetime import datetime
from typing import Any, Dict, List, Optional
from pydantic import BaseModel, ConfigDict, EmailStr, Field

from app.models import (
    GpsSourceType,
    ShelterStatus,
    SosStatus,
    ThreatLevel,
    UserRole,
    UserStatus,
)


# ==============================================================================
# USER & AUTH SCHEMAS
# ==============================================================================

class UserOut(BaseModel):
    id: uuid.UUID
    role: UserRole
    official_id: Optional[str] = None
    contact: str
    status: UserStatus
    created_at: datetime

    model_config = ConfigDict(from_attributes=True)


class CitizenSendOtpRequest(BaseModel):
    contact: str = Field(..., description="Mobile number in E.164 format or Email address")


class CitizenSendOtpResponse(BaseModel):
    message: str
    contact: str
    dev_otp: Optional[str] = None  # Populated only in dev mode when keys are unset


class CitizenVerifyOtpRequest(BaseModel):
    contact: str
    otp_code: str = Field(..., min_length=4, max_length=8)


class OfficialLoginRequest(BaseModel):
    official_id: str = Field(..., description="Official badge ID, e.g. ADM-1001 or RES-2001")
    password: str = Field(..., min_length=6)
    mfa_code: Optional[str] = Field(default="000000", description="6-digit MFA verification code")


class TokenResponse(BaseModel):
    access_token: str
    token_type: str = "bearer"
    role: str
    user: UserOut


class UserRevokeResponse(BaseModel):
    message: str
    target_user_id: uuid.UUID
    status: UserStatus


# ==============================================================================
# SOS SCHEMAS
# ==============================================================================

class SosCreateJSONRequest(BaseModel):
    lat: float = Field(..., ge=-90.0, le=90.0)
    lng: float = Field(..., ge=-180.0, le=180.0)
    gps_source: GpsSourceType = GpsSourceType.LIVE_GPS
    session_token: str = Field(..., min_length=6, description="Browser session or guest token")
    note: Optional[str] = None
    media_url: Optional[str] = None


class SosTicketOut(BaseModel):
    id: uuid.UUID
    citizen_id: Optional[uuid.UUID] = None
    session_token: str
    lat: float
    lng: float
    gps_source: GpsSourceType
    media_url: Optional[str] = None
    note: Optional[str] = None
    status: SosStatus
    assigned_rescue_id: Optional[uuid.UUID] = None
    created_at: datetime
    updated_at: datetime

    model_config = ConfigDict(from_attributes=True)


class SosAssignRequest(BaseModel):
    rescue_lead_id: uuid.UUID = Field(..., description="UUID of the assigned Rescue Lead")


class SosStatusUpdateRequest(BaseModel):
    status: str = Field(..., description="New mission status: EN_ROUTE, ON_SCENE, RESCUED, or RESOLVED")
    note: Optional[str] = Field(None, description="Optional field progress notes")


class SosSafeResponse(BaseModel):
    message: str
    ticket_id: uuid.UUID
    status: SosStatus


# ==============================================================================
# MAP & WEATHER SCHEMAS
# ==============================================================================

class ZoneOverrideRequest(BaseModel):
    threat_level: ThreatLevel
    rainfall_mmh: Optional[float] = None


class FloodZoneOut(BaseModel):
    id: uuid.UUID
    name: str
    threat_level: ThreatLevel
    rainfall_mmh: float
    updated_at: datetime
    geojson: Dict[str, Any]

    model_config = ConfigDict(from_attributes=True)


class ShelterOut(BaseModel):
    id: uuid.UUID
    name: str
    capacity_total: int
    capacity_used: int
    capacity_available: int
    status: ShelterStatus
    lat: float
    lng: float
    distance_meters: Optional[float] = None

    model_config = ConfigDict(from_attributes=True)


class MapStateResponse(BaseModel):
    flood_zones: List[FloodZoneOut]
    shelters: List[ShelterOut]
    active_sos: List[SosTicketOut]


# ==============================================================================
# AUDIT LOG SCHEMAS
# ==============================================================================

class AuditLogOut(BaseModel):
    id: uuid.UUID
    actor_id: Optional[uuid.UUID] = None
    actor_role: UserRole
    action: str
    target_id: str
    timestamp: datetime

    model_config = ConfigDict(from_attributes=True)
