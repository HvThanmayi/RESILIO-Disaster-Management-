"""SQLAlchemy models for RESILIO database schema matching 01_init_postgis.sql."""

import enum
import uuid
from datetime import datetime
from typing import Optional

from geoalchemy2 import Geometry
from sqlalchemy import (
    Column,
    DateTime,
    Float,
    ForeignKey,
    Integer,
    String,
    Text,
    Enum as SAEnum,
    func,
)
from sqlalchemy.dialects.postgresql import UUID
from sqlalchemy.orm import relationship

from app.database import Base


# ==============================================================================
# ENUM DEFINITIONS (Matching PostgreSQL Custom Types)
# ==============================================================================

class UserRole(str, enum.Enum):
    ADMIN = "ADMIN"
    RESCUE_LEAD = "RESCUE_LEAD"
    CITIZEN = "CITIZEN"


class UserStatus(str, enum.Enum):
    ACTIVE = "ACTIVE"
    REVOKED = "REVOKED"


class ThreatLevel(str, enum.Enum):
    SAFE = "SAFE"
    WATCH = "WATCH"
    WARNING = "WARNING"
    EVACUATE = "EVACUATE"


class ShelterStatus(str, enum.Enum):
    OPEN = "OPEN"
    FULL = "FULL"


class GpsSourceType(str, enum.Enum):
    LIVE_GPS = "LIVE_GPS"
    CACHED_GPS = "CACHED_GPS"


class SosStatus(str, enum.Enum):
    ACTIVE = "ACTIVE"
    DISPATCHED = "DISPATCHED"
    EN_ROUTE = "EN_ROUTE"
    ON_SCENE = "ON_SCENE"
    RESOLVED = "RESOLVED"


# ==============================================================================
# RELATIONAL & GEOSPATIAL MODELS
# ==============================================================================

class User(Base):
    __tablename__ = "users"

    id = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    role = Column(
        SAEnum(UserRole, name="user_role", create_type=False),
        nullable=False,
    )
    official_id = Column(String(64), unique=True, nullable=True)
    contact = Column(String(128), unique=True, nullable=False, index=True)
    password_hash = Column(Text, nullable=True)
    status = Column(
        SAEnum(UserStatus, name="user_status", create_type=False),
        nullable=False,
        default=UserStatus.ACTIVE,
    )
    created_at = Column(DateTime(timezone=True), nullable=False, server_default=func.now())

    # Relationships
    sos_tickets = relationship(
        "SosTicket",
        foreign_keys="SosTicket.citizen_id",
        back_populates="citizen",
        lazy="selectin",
    )
    assigned_missions = relationship(
        "SosTicket",
        foreign_keys="SosTicket.assigned_rescue_id",
        back_populates="assigned_rescue",
        lazy="selectin",
    )
    audit_actions = relationship(
        "AuditLog",
        back_populates="actor",
        lazy="selectin",
    )


class FloodZone(Base):
    __tablename__ = "flood_zones"

    id = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    name = Column(String(255), nullable=False)
    threat_level = Column(
        SAEnum(ThreatLevel, name="threat_level", create_type=False),
        nullable=False,
        default=ThreatLevel.SAFE,
    )
    rainfall_mmh = Column(Float, nullable=False, default=0.0)
    geom = Column(Geometry("POLYGON", srid=4326), nullable=False)
    updated_at = Column(
        DateTime(timezone=True),
        nullable=False,
        server_default=func.now(),
        onupdate=func.now(),
    )


class Shelter(Base):
    __tablename__ = "shelters"

    id = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    name = Column(String(255), nullable=False)
    capacity_total = Column(Integer, nullable=False)
    capacity_used = Column(Integer, nullable=False, default=0)
    status = Column(
        SAEnum(ShelterStatus, name="shelter_status", create_type=False),
        nullable=False,
        default=ShelterStatus.OPEN,
    )
    location = Column(Geometry("POINT", srid=4326), nullable=False)


class SosTicket(Base):
    __tablename__ = "sos_tickets"

    id = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    citizen_id = Column(
        UUID(as_uuid=True),
        ForeignKey("users.id", ondelete="SET NULL"),
        nullable=True,
    )
    session_token = Column(String(255), nullable=False, index=True)
    location = Column(Geometry("POINT", srid=4326), nullable=False)
    gps_source = Column(
        SAEnum(GpsSourceType, name="gps_source_type", create_type=False),
        nullable=False,
    )
    media_url = Column(Text, nullable=True)
    note = Column(Text, nullable=True)
    status = Column(
        SAEnum(SosStatus, name="sos_status", create_type=False),
        nullable=False,
        default=SosStatus.ACTIVE,
        index=True,
    )
    assigned_rescue_id = Column(
        UUID(as_uuid=True),
        ForeignKey("users.id", ondelete="SET NULL"),
        nullable=True,
        index=True,
    )
    created_at = Column(DateTime(timezone=True), nullable=False, server_default=func.now())
    updated_at = Column(
        DateTime(timezone=True),
        nullable=False,
        server_default=func.now(),
        onupdate=func.now(),
    )

    # Relationships
    citizen = relationship("User", foreign_keys=[citizen_id], back_populates="sos_tickets")
    assigned_rescue = relationship("User", foreign_keys=[assigned_rescue_id], back_populates="assigned_missions")


class AuditLog(Base):
    __tablename__ = "audit_logs"

    id = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    actor_id = Column(
        UUID(as_uuid=True),
        ForeignKey("users.id", ondelete="RESTRICT"),
        nullable=True,
    )
    actor_role = Column(
        SAEnum(UserRole, name="user_role", create_type=False),
        nullable=False,
    )
    action = Column(String(100), nullable=False)
    target_id = Column(String(255), nullable=False)
    timestamp = Column(DateTime(timezone=True), nullable=False, server_default=func.now())

    # Relationships
    actor = relationship("User", back_populates="audit_actions")
