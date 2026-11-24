"""SOS Emergency Reporting, single-active-ticket lifecycle, and rescue dispatch router."""

import os
import uuid
from datetime import datetime, timezone
from typing import List, Optional

import aiofiles
from fastapi import (
    APIRouter,
    Depends,
    File,
    Form,
    HTTPException,
    Request,
    UploadFile,
    status,
)
from geoalchemy2.functions import ST_GeomFromText, ST_SetSRID, ST_MakePoint, ST_X, ST_Y
from sqlalchemy import or_, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.auth import get_current_user, get_optional_current_user, require_role
from app.config import settings
from app.database import get_db
from app.models import (
    AuditLog,
    GpsSourceType,
    SosStatus,
    SosTicket,
    User,
    UserRole,
    UserStatus,
)
from app.schemas import (
    SosAssignRequest,
    SosCreateJSONRequest,
    SosSafeResponse,
    SosStatusUpdateRequest,
    SosTicketOut,
)
from app.ws_manager import ws_manager

router = APIRouter(prefix="/sos", tags=["SOS Emergency Dispatch"])


def serialize_ticket_dict(ticket: SosTicket, lng: float, lat: float) -> dict:
    """Helper to convert ticket model + coords into a serializable dictionary."""
    return {
        "id": str(ticket.id),
        "citizen_id": str(ticket.citizen_id) if ticket.citizen_id else None,
        "session_token": ticket.session_token,
        "lng": lng,
        "lat": lat,
        "gps_source": ticket.gps_source.value,
        "media_url": ticket.media_url,
        "note": ticket.note,
        "status": ticket.status.value,
        "assigned_rescue_id": str(ticket.assigned_rescue_id) if ticket.assigned_rescue_id else None,
        "created_at": ticket.created_at.isoformat() if ticket.created_at else None,
        "updated_at": ticket.updated_at.isoformat() if ticket.updated_at else None,
    }


# ==============================================================================
# 1. POST /sos (Upsert Single Active Ticket: JSON or Multipart Form with Media)
# ==============================================================================

@router.post(
    "",
    response_model=SosTicketOut,
    summary="Create or update single active SOS ticket (Anti-spam geolocated report)",
)
async def submit_or_update_sos(
    request: Request,
    lat: Optional[float] = Form(None),
    lng: Optional[float] = Form(None),
    gps_source: Optional[GpsSourceType] = Form(None),
    session_token: Optional[str] = Form(None),
    note: Optional[str] = Form(None),
    media_file: Optional[UploadFile] = File(None),
    current_user: Optional[User] = Depends(get_optional_current_user),
    db: AsyncSession = Depends(get_db),
):
    """
    Submits emergency distress coordinates and situation notes.
    Accepts both multipart/form-data (with live camera snapshot) and application/json.
    Enforces SINGLE ACTIVE TICKET policy:
      - If an unresolved ticket exists for this citizen/session_token, it updates coordinates,
        media, and note in place instead of creating a duplicate ticket.
    Broadcasts real-time SOS_CREATED or SOS_UPDATED event via WebSockets.
    """
    # Handle JSON payload if multipart fields are empty
    content_type = request.headers.get("content-type", "")
    media_url = None

    if "application/json" in content_type:
        try:
            body = await request.json()
            lat = float(body.get("lat"))
            lng = float(body.get("lng"))
            gps_source = GpsSourceType(body.get("gps_source", "LIVE_GPS"))
            session_token = str(body.get("session_token", "")).strip()
            note = body.get("note")
            media_url = body.get("media_url")
        except Exception as exc:
            raise HTTPException(
                status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
                detail=f"Invalid JSON payload: {exc}",
            )
    else:
        if lat is None or lng is None or not session_token:
            raise HTTPException(
                status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
                detail="Missing mandatory fields: lat, lng, and session_token are required.",
            )
        if gps_source is None:
            gps_source = GpsSourceType.LIVE_GPS

    # Save uploaded media file locally if present
    if media_file and media_file.filename:
        os.makedirs(settings.MEDIA_UPLOAD_DIR, exist_ok=True)
        file_ext = os.path.splitext(media_file.filename)[1] or ".jpg"
        unique_filename = f"sos_{uuid.uuid4()}{file_ext}"
        destination_path = os.path.join(settings.MEDIA_UPLOAD_DIR, unique_filename)

        async with aiofiles.open(destination_path, "wb") as out_file:
            content = await media_file.read()
            if len(content) > settings.MAX_UPLOAD_SIZE_BYTES:
                raise HTTPException(
                    status_code=status.HTTP_413_REQUEST_ENTITY_TOO_LARGE,
                    detail=f"File exceeds maximum allowed size ({settings.MAX_UPLOAD_SIZE_BYTES} bytes)",
                )
            await out_file.write(content)

        media_url = f"/uploads/media/{unique_filename}"

    citizen_id = current_user.id if current_user else None

    # Anti-Spam Check: Search for existing unresolved ticket for citizen_id or session_token
    query_conditions = [
        SosTicket.status != SosStatus.RESOLVED,
        SosTicket.session_token == session_token,
    ]
    if citizen_id:
        query_conditions.append(SosTicket.citizen_id == citizen_id)

    stmt = select(SosTicket).where(
        SosTicket.status != SosStatus.RESOLVED,
        or_(
            SosTicket.session_token == session_token,
            SosTicket.citizen_id == citizen_id if citizen_id else False,
        ),
    )
    result = await db.execute(stmt)
    existing_ticket = result.scalar_one_or_none()

    new_point_geom = ST_SetSRID(ST_MakePoint(lng, lat), 4326)

    if existing_ticket:
        # UPDATE EXISTING ACTIVE TICKET
        existing_ticket.location = new_point_geom
        existing_ticket.gps_source = gps_source
        if note:
            existing_ticket.note = note
        if media_url:
            existing_ticket.media_url = media_url
        if citizen_id and not existing_ticket.citizen_id:
            existing_ticket.citizen_id = citizen_id
        existing_ticket.updated_at = datetime.now(timezone.utc)

        await db.commit()
        await db.refresh(existing_ticket)

        ticket_dict = serialize_ticket_dict(existing_ticket, lng, lat)
        await ws_manager.broadcast_sos_updated(ticket_dict)

        return SosTicketOut(
            id=existing_ticket.id,
            citizen_id=existing_ticket.citizen_id,
            session_token=existing_ticket.session_token,
            lat=lat,
            lng=lng,
            gps_source=existing_ticket.gps_source,
            media_url=existing_ticket.media_url,
            note=existing_ticket.note,
            status=existing_ticket.status,
            assigned_rescue_id=existing_ticket.assigned_rescue_id,
            created_at=existing_ticket.created_at,
            updated_at=existing_ticket.updated_at,
        )
    else:
        # CREATE NEW TICKET
        new_ticket = SosTicket(
            id=uuid.uuid4(),
            citizen_id=citizen_id,
            session_token=session_token,
            location=new_point_geom,
            gps_source=gps_source,
            media_url=media_url,
            note=note,
            status=SosStatus.ACTIVE,
            assigned_rescue_id=None,
        )
        db.add(new_ticket)
        await db.commit()
        await db.refresh(new_ticket)

        ticket_dict = serialize_ticket_dict(new_ticket, lng, lat)
        await ws_manager.broadcast_sos_created(ticket_dict)

        return SosTicketOut(
            id=new_ticket.id,
            citizen_id=new_ticket.citizen_id,
            session_token=new_ticket.session_token,
            lat=lat,
            lng=lng,
            gps_source=new_ticket.gps_source,
            media_url=new_ticket.media_url,
            note=new_ticket.note,
            status=new_ticket.status,
            assigned_rescue_id=new_ticket.assigned_rescue_id,
            created_at=new_ticket.created_at,
            updated_at=new_ticket.updated_at,
        )


# ==============================================================================
# 2. PATCH /sos/{id}/safe ("I AM SAFE" One-Tap Resolution)
# ==============================================================================

@router.patch(
    "/{ticket_id}/safe",
    response_model=SosSafeResponse,
    summary="Citizen marks emergency resolved ('I AM SAFE')",
)
async def mark_citizen_safe(
    ticket_id: uuid.UUID,
    db: AsyncSession = Depends(get_db),
):
    """
    Marks an active SOS ticket as RESOLVED.
    Broadcasts SOS_RESOLVED to all rescue screens and immediately clears map pins.
    """
    stmt = select(SosTicket).where(SosTicket.id == ticket_id)
    result = await db.execute(stmt)
    ticket = result.scalar_one_or_none()

    if not ticket:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="SOS ticket not found",
        )

    ticket.status = SosStatus.RESOLVED
    ticket.updated_at = datetime.now(timezone.utc)
    await db.commit()

    await ws_manager.broadcast_sos_resolved(
        str(ticket.id),
        str(ticket.citizen_id) if ticket.citizen_id else None,
    )

    return SosSafeResponse(
        message="Emergency status successfully marked as RESOLVED. Glad you are safe!",
        ticket_id=ticket.id,
        status=ticket.status,
    )


# ==============================================================================
# 3. PATCH /sos/{id}/assign (ADMIN Only: Dispatch Rescue Lead)
# ==============================================================================

@router.patch(
    "/{ticket_id}/assign",
    response_model=SosTicketOut,
    summary="Admin assigns Rescue Lead to an active emergency ticket",
)
async def assign_rescue_lead(
    ticket_id: uuid.UUID,
    payload: SosAssignRequest,
    current_admin: User = Depends(require_role(UserRole.ADMIN)),
    db: AsyncSession = Depends(get_db),
):
    """
    ADMIN only: Assigns designated Rescue Lead, updates status to DISPATCHED,
    records immutable audit log, and broadcasts SOS_UPDATED.
    """
    # Verify target rescue lead exists, has RESCUE_LEAD role, and is ACTIVE
    lead_stmt = select(User).where(User.id == payload.rescue_lead_id)
    lead_res = await db.execute(lead_stmt)
    rescue_lead = lead_res.scalar_one_or_none()

    if not rescue_lead or rescue_lead.role != UserRole.RESCUE_LEAD:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Target assignee must be a valid RESCUE_LEAD account",
        )

    if rescue_lead.status != UserStatus.ACTIVE:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Cannot assign mission: Target Rescue Lead account is REVOKED",
        )

    # Fetch SOS Ticket
    ticket_stmt = select(
        SosTicket,
        ST_X(SosTicket.location).label("lng"),
        ST_Y(SosTicket.location).label("lat"),
    ).where(SosTicket.id == ticket_id)
    ticket_res = await db.execute(ticket_stmt)
    row = ticket_res.first()

    if not row:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="SOS ticket not found",
        )

    ticket: SosTicket = row[0]
    lng: float = float(row[1])
    lat: float = float(row[2])

    ticket.assigned_rescue_id = payload.rescue_lead_id
    ticket.status = SosStatus.DISPATCHED
    ticket.updated_at = datetime.now(timezone.utc)

    # Append to Audit Log
    audit_entry = AuditLog(
        id=uuid.uuid4(),
        actor_id=current_admin.id,
        actor_role=current_admin.role,
        action="MISSION_ASSIGNED",
        target_id=f"TICKET:{ticket.id} -> RESCUE_LEAD:{rescue_lead.official_id}",
    )
    db.add(audit_entry)

    await db.commit()
    await db.refresh(ticket)

    ticket_dict = serialize_ticket_dict(ticket, lng, lat)
    await ws_manager.broadcast_sos_updated(ticket_dict)

    return SosTicketOut(
        id=ticket.id,
        citizen_id=ticket.citizen_id,
        session_token=ticket.session_token,
        lat=lat,
        lng=lng,
        gps_source=ticket.gps_source,
        media_url=ticket.media_url,
        note=ticket.note,
        status=ticket.status,
        assigned_rescue_id=ticket.assigned_rescue_id,
        created_at=ticket.created_at,
        updated_at=ticket.updated_at,
    )


# ==============================================================================
# 4. PATCH /sos/{id}/status (RESCUE_LEAD: Field Mission Status Transition)
# ==============================================================================

@router.patch(
    "/{ticket_id}/status",
    response_model=SosTicketOut,
    summary="Rescue Lead updates field mission status (EN_ROUTE, ON_SCENE, RESCUED)",
)
async def update_mission_status(
    ticket_id: uuid.UUID,
    payload: SosStatusUpdateRequest,
    current_lead: User = Depends(require_role(UserRole.RESCUE_LEAD, UserRole.ADMIN)),
    db: AsyncSession = Depends(get_db),
):
    """
    Updates mission execution state:
      - 'EN_ROUTE': Rescue unit moving towards coordinates
      - 'ON_SCENE': Rescue team reached location and commenced extraction
      - 'RESCUED' / 'RESOLVED': Citizen safely rescued and ticket closed
    Records immutable audit log and broadcasts live WebSocket event.
    """
    status_str = payload.status.strip().upper()

    # Map RESCUED to RESOLVED for enum compliance
    if status_str == "RESCUED":
        target_status = SosStatus.RESOLVED
    else:
        try:
            target_status = SosStatus(status_str)
        except ValueError:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail=f"Invalid mission status. Permitted: {[s.value for s in SosStatus]} or 'RESCUED'",
            )

    ticket_stmt = select(
        SosTicket,
        ST_X(SosTicket.location).label("lng"),
        ST_Y(SosTicket.location).label("lat"),
    ).where(SosTicket.id == ticket_id)
    ticket_res = await db.execute(ticket_stmt)
    row = ticket_res.first()

    if not row:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="SOS ticket not found",
        )

    ticket: SosTicket = row[0]
    lng: float = float(row[1])
    lat: float = float(row[2])

    # If user is Rescue Lead, ensure they are assigned to this ticket
    if current_lead.role == UserRole.RESCUE_LEAD and ticket.assigned_rescue_id != current_lead.id:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="You are not the designated Rescue Lead assigned to this mission",
        )

    ticket.status = target_status
    if payload.note:
        ticket.note = f"{ticket.note or ''}\n[Status Update: {status_str}] {payload.note}".strip()
    ticket.updated_at = datetime.now(timezone.utc)

    # Append to Audit Log
    audit_entry = AuditLog(
        id=uuid.uuid4(),
        actor_id=current_lead.id,
        actor_role=current_lead.role,
        action=f"MISSION_STATUS_{status_str}",
        target_id=str(ticket.id),
    )
    db.add(audit_entry)

    await db.commit()
    await db.refresh(ticket)

    ticket_dict = serialize_ticket_dict(ticket, lng, lat)

    if target_status == SosStatus.RESOLVED:
        await ws_manager.broadcast_sos_resolved(
            str(ticket.id),
            str(ticket.citizen_id) if ticket.citizen_id else None,
        )
    else:
        await ws_manager.broadcast_sos_updated(ticket_dict)

    return SosTicketOut(
        id=ticket.id,
        citizen_id=ticket.citizen_id,
        session_token=ticket.session_token,
        lat=lat,
        lng=lng,
        gps_source=ticket.gps_source,
        media_url=ticket.media_url,
        note=ticket.note,
        status=ticket.status,
        assigned_rescue_id=ticket.assigned_rescue_id,
        created_at=ticket.created_at,
        updated_at=ticket.updated_at,
    )


# ==============================================================================
# 5. GET /sos/history (Authenticated Citizen Past Tickets)
# ==============================================================================

@router.get(
    "/history",
    response_model=List[SosTicketOut],
    summary="Retrieve distress history for authenticated Citizen",
)
async def get_citizen_sos_history(
    current_citizen: User = Depends(require_role(UserRole.CITIZEN)),
    db: AsyncSession = Depends(get_db),
):
    """Returns past and active SOS tickets created by the authenticated citizen account."""
    stmt = (
        select(
            SosTicket,
            ST_X(SosTicket.location).label("lng"),
            ST_Y(SosTicket.location).label("lat"),
        )
        .where(SosTicket.citizen_id == current_citizen.id)
        .order_by(SosTicket.created_at.desc())
    )
    result = await db.execute(stmt)
    rows = result.all()

    output: List[SosTicketOut] = []
    for row in rows:
        t: SosTicket = row[0]
        lng: float = float(row[1])
        lat: float = float(row[2])
        output.append(
            SosTicketOut(
                id=t.id,
                citizen_id=t.citizen_id,
                session_token=t.session_token,
                lat=lat,
                lng=lng,
                gps_source=t.gps_source,
                media_url=t.media_url,
                note=t.note,
                status=t.status,
                assigned_rescue_id=t.assigned_rescue_id,
                created_at=t.created_at,
                updated_at=t.updated_at,
            )
        )
    return output
