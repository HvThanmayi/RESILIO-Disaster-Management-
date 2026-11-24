"""Map state telemetry, nearest shelter lookup, and Admin RBAC user revocation router."""

import json
import uuid
from typing import List, Optional

from fastapi import APIRouter, Depends, HTTPException, Query, status
from geoalchemy2.functions import (
    ST_AsGeoJSON,
    ST_Distance,
    ST_MakePoint,
    ST_SetSRID,
    ST_X,
    ST_Y,
)
from sqlalchemy import cast, func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.auth import get_current_user, require_role
from app.database import get_db
from datetime import datetime, timezone
from app.models import (
    AuditLog,
    FloodZone,
    Shelter,
    ShelterStatus,
    SosStatus,
    SosTicket,
    ThreatLevel,
    User,
    UserRole,
    UserStatus,
)
from app.schemas import (
    AuditLogOut,
    FloodZoneOut,
    MapStateResponse,
    ShelterOut,
    SosTicketOut,
    UserOut,
    UserRevokeResponse,
    ZoneOverrideRequest,
)
from app.ws_manager import ws_manager

router = APIRouter(tags=["Map & Admin Operations"])


# ==============================================================================
# 1. GET /map/state (Combined Emergency Situation Telemetry)
# ==============================================================================

@router.get(
    "/map/state",
    response_model=MapStateResponse,
    summary="Get active flood zones, shelters, and live SOS pins for Leaflet map",
)
async def get_map_state(
    db: AsyncSession = Depends(get_db),
):
    """
    Returns full geospatial layer data for the full-bleed Leaflet interactive map:
      1. Flood hazard polygons with current rainfall telemetry and GeoJSON coordinates.
      2. Shelters with remaining capacity and status.
      3. Active distress pins (status != RESOLVED).
    """
    # 1. Flood Zones Query
    fz_stmt = select(
        FloodZone,
        ST_AsGeoJSON(FloodZone.geom).label("geojson_str"),
    )
    fz_res = await db.execute(fz_stmt)
    flood_zones_out: List[FloodZoneOut] = []
    for row in fz_res.all():
        zone: FloodZone = row[0]
        geojson_dict = json.loads(row[1]) if row[1] else {}
        flood_zones_out.append(
            FloodZoneOut(
                id=zone.id,
                name=zone.name,
                threat_level=zone.threat_level,
                rainfall_mmh=zone.rainfall_mmh,
                updated_at=zone.updated_at,
                geojson=geojson_dict,
            )
        )

    # 2. Shelters Query
    sh_stmt = select(
        Shelter,
        ST_X(Shelter.location).label("lng"),
        ST_Y(Shelter.location).label("lat"),
    )
    sh_res = await db.execute(sh_stmt)
    shelters_out: List[ShelterOut] = []
    for row in sh_res.all():
        sh: Shelter = row[0]
        shelters_out.append(
            ShelterOut(
                id=sh.id,
                name=sh.name,
                capacity_total=sh.capacity_total,
                capacity_used=sh.capacity_used,
                capacity_available=max(0, sh.capacity_total - sh.capacity_used),
                status=sh.status,
                lng=float(row[1]),
                lat=float(row[2]),
                distance_meters=None,
            )
        )

    # 3. Active SOS Tickets Query
    sos_stmt = select(
        SosTicket,
        ST_X(SosTicket.location).label("lng"),
        ST_Y(SosTicket.location).label("lat"),
    ).where(SosTicket.status != SosStatus.RESOLVED)
    sos_res = await db.execute(sos_stmt)
    active_sos_out: List[SosTicketOut] = []
    for row in sos_res.all():
        t: SosTicket = row[0]
        active_sos_out.append(
            SosTicketOut(
                id=t.id,
                citizen_id=t.citizen_id,
                session_token=t.session_token,
                lat=float(row[2]),
                lng=float(row[1]),
                gps_source=t.gps_source,
                media_url=t.media_url,
                note=t.note,
                status=t.status,
                assigned_rescue_id=t.assigned_rescue_id,
                created_at=t.created_at,
                updated_at=t.updated_at,
            )
        )

    return MapStateResponse(
        flood_zones=flood_zones_out,
        shelters=shelters_out,
        active_sos=active_sos_out,
    )


# ==============================================================================
# 2. GET /shelters/nearest (Spatial Proximity Nearest-3 Shelter Query)
# ==============================================================================

@router.get(
    "/shelters/nearest",
    response_model=List[ShelterOut],
    summary="Find nearest OPEN shelters with capacity using PostGIS KNN & Geodesic Distance",
)
async def get_nearest_shelters(
    lat: float = Query(..., ge=-90.0, le=90.0),
    lng: float = Query(..., ge=-180.0, le=180.0),
    limit: int = Query(3, ge=1, le=10),
    db: AsyncSession = Depends(get_db),
):
    """
    Computes top N nearest OPEN shelters with available capacity from citizen coordinates.
    Uses PostGIS geodesic distance calculations in meters on the WGS 84 ellipsoid.
    """
    user_point = ST_SetSRID(ST_MakePoint(lng, lat), 4326)

    # PostGIS distance calculation on casted geography for metric distance
    geog_distance = func.ST_Distance(
        cast(Shelter.location, func.geography),
        cast(user_point, func.geography),
    )

    stmt = (
        select(
            Shelter,
            ST_X(Shelter.location).label("lng"),
            ST_Y(Shelter.location).label("lat"),
            geog_distance.label("distance_meters"),
        )
        .where(
            Shelter.status == ShelterStatus.OPEN,
            (Shelter.capacity_total - Shelter.capacity_used) > 0,
        )
        .order_by(geog_distance.asc())
        .limit(limit)
    )

    result = await db.execute(stmt)
    rows = result.all()

    output: List[ShelterOut] = []
    for row in rows:
        sh: Shelter = row[0]
        output.append(
            ShelterOut(
                id=sh.id,
                name=sh.name,
                capacity_total=sh.capacity_total,
                capacity_used=sh.capacity_used,
                capacity_available=max(0, sh.capacity_total - sh.capacity_used),
                status=sh.status,
                lng=float(row[1]),
                lat=float(row[2]),
                distance_meters=round(float(row[3]), 1) if row[3] is not None else None,
            )
        )
    return output


# ==============================================================================
# 3. PATCH /admin/users/{id}/revoke (RBAC Revocation Kill-Switch)
# ==============================================================================

@router.patch(
    "/admin/users/{target_user_id}/revoke",
    response_model=UserRevokeResponse,
    summary="Admin revokes official/citizen access, emits kill-switch event, and logs audit",
)
async def revoke_user_access(
    target_user_id: uuid.UUID,
    current_admin: User = Depends(require_role(UserRole.ADMIN)),
    db: AsyncSession = Depends(get_db),
):
    """
    ADMIN only:
      1. Sets user status = 'REVOKED' in PostgreSQL.
      2. Appends immutable event to audit_logs.
      3. Dispatches live ACCESS_REVOKED WebSocket broadcast that triggers
         instant lock banner on the target official's screen and terminates their socket.
    """
    stmt = select(User).where(User.id == target_user_id)
    result = await db.execute(stmt)
    target_user = result.scalar_one_or_none()

    if not target_user:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Target user not found",
        )

    if target_user.id == current_admin.id:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Administrative safety violation: You cannot revoke your own account",
        )

    target_user.status = UserStatus.REVOKED

    # Write to immutable audit log
    audit_entry = AuditLog(
        id=uuid.uuid4(),
        actor_id=current_admin.id,
        actor_role=current_admin.role,
        action="USER_REVOKED",
        target_id=f"USER:{target_user.id}:{target_user.role.value}:{target_user.official_id or target_user.contact}",
    )
    db.add(audit_entry)

    await db.commit()

    # Trigger live WebSocket kill-switch event
    await ws_manager.broadcast_access_revoked(str(target_user.id))

    return UserRevokeResponse(
        message=f"Access for user {target_user.contact} ({target_user.official_id or 'CITIZEN'}) successfully REVOKED",
        target_user_id=target_user.id,
        status=target_user.status,
    )


# ==============================================================================
# 4. GET /admin/audit-logs (Immutable Compliance Log Retrieval)
# ==============================================================================

@router.get(
    "/admin/audit-logs",
    response_model=List[AuditLogOut],
    summary="Retrieve compliance audit logs (Admin only)",
)
async def get_audit_logs(
    limit: int = Query(50, ge=1, le=200),
    current_admin: User = Depends(require_role(UserRole.ADMIN)),
    db: AsyncSession = Depends(get_db),
):
    """ADMIN only: Retrieves immutable system audit logs ordered from newest to oldest."""
    stmt = select(AuditLog).order_by(AuditLog.timestamp.desc()).limit(limit)
    result = await db.execute(stmt)
    logs = result.scalars().all()
    return [AuditLogOut.model_validate(log) for log in logs]


# ==============================================================================
# 5. GET /admin/users (RBAC User & Official Directory)
# ==============================================================================

@router.get(
    "/admin/users",
    response_model=List[UserOut],
    summary="List all officials and users for RBAC management (Admin only)",
)
async def list_users(
    role: Optional[UserRole] = Query(None),
    status_filter: Optional[UserStatus] = Query(None, alias="status"),
    current_admin: User = Depends(require_role(UserRole.ADMIN)),
    db: AsyncSession = Depends(get_db),
):
    """ADMIN only: Lists officials and users filtered by role or status."""
    stmt = select(User).order_by(User.role.asc(), User.created_at.desc())
    if role:
        stmt = stmt.where(User.role == role)
    if status_filter:
        stmt = stmt.where(User.status == status_filter)

    result = await db.execute(stmt)
    users = result.scalars().all()
    return [UserOut.model_validate(u) for u in users]


# ==============================================================================
# 6. PATCH /admin/zones/{id}/override (Manual Weather Threat Override)
# ==============================================================================

@router.patch(
    "/admin/zones/{zone_id}/override",
    response_model=FloodZoneOut,
    summary="Admin manually overrides flood zone threat level & rainfall",
)
async def override_zone_threat(
    zone_id: uuid.UUID,
    payload: ZoneOverrideRequest,
    current_admin: User = Depends(require_role(UserRole.ADMIN)),
    db: AsyncSession = Depends(get_db),
):
    """ADMIN only: Manually escalates or de-escalates flood zone threat level and broadcasts event."""
    stmt = select(FloodZone, ST_AsGeoJSON(FloodZone.geom).label("geojson_str")).where(FloodZone.id == zone_id)
    result = await db.execute(stmt)
    row = result.first()

    if not row:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Flood zone not found",
        )

    zone: FloodZone = row[0]
    geojson_dict = json.loads(row[1]) if row[1] else {}

    old_threat = zone.threat_level
    zone.threat_level = payload.threat_level
    if payload.rainfall_mmh is not None:
        zone.rainfall_mmh = payload.rainfall_mmh
    zone.updated_at = datetime.now(timezone.utc)

    # Log to immutable audit log
    audit_entry = AuditLog(
        id=uuid.uuid4(),
        actor_id=current_admin.id,
        actor_role=current_admin.role,
        action="WEATHER_OVERRIDE",
        target_id=f"ZONE:{zone.id}:{zone.name}:{old_threat.value}->{zone.threat_level.value}",
    )
    db.add(audit_entry)

    await db.commit()
    await db.refresh(zone)

    # Broadcast live event
    await ws_manager.broadcast_weather_alert({
        "zone_id": str(zone.id),
        "zone_name": zone.name,
        "threat_level": zone.threat_level.value,
        "rainfall_mmh": zone.rainfall_mmh,
        "updated_at": zone.updated_at.isoformat(),
    })

    return FloodZoneOut(
        id=zone.id,
        name=zone.name,
        threat_level=zone.threat_level,
        rainfall_mmh=zone.rainfall_mmh,
        updated_at=zone.updated_at,
        geojson=geojson_dict,
    )
