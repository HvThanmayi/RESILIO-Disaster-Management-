"""FastAPI application entrypoint, WebSocket live stream endpoint, and background worker lifecycle."""

import asyncio
import json
import logging
import os
from contextlib import asynccontextmanager
from typing import Optional

from fastapi import Depends, FastAPI, Query, WebSocket, WebSocketDisconnect, status
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse
from fastapi.staticfiles import StaticFiles
from jose import JWTError, jwt

from app import __version__
from app.config import settings
from app.routers import auth, map_admin, sos
from app.weather_worker import run_weather_polling_worker
from app.ws_manager import ws_manager

logging.basicConfig(
    level=logging.INFO if not settings.DEBUG else logging.DEBUG,
    format="%(asctime)s [%(levelname)s] %(name)s: %(message)s",
)
logger = logging.getLogger("resilio.main")


@asynccontextmanager
async def lifespan(app: FastAPI):
    """Manages application lifecycle: directory provisioning and weather worker background task."""
    logger.info("Initializing RESILIO backend services...")
    os.makedirs(settings.MEDIA_UPLOAD_DIR, exist_ok=True)

    # Launch background meteorological polling worker
    weather_task = asyncio.create_task(run_weather_polling_worker())

    yield

    logger.info("Shutting down RESILIO backend services...")
    weather_task.cancel()
    try:
        await weather_task
    except asyncio.CancelledError:
        pass


app = FastAPI(
    title=settings.PROJECT_NAME,
    version=__version__,
    description=(
        "RESILIO: Integrated Flash Flood Resilience & Emergency Response Platform API. "
        "Real-time PostGIS geofencing, single-active SOS lifecycle, and WebSocket command-and-control."
    ),
    lifespan=lifespan,
    docs_url="/docs",
    redoc_url="/redoc",
)

# ==============================================================================
# CORS MIDDLEWARE
# ==============================================================================
app.add_middleware(
    CORSMiddleware,
    allow_origins=settings.ALLOWED_ORIGINS,
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

# ==============================================================================
# STATIC MEDIA UPLOAD MOUNT
# ==============================================================================
if not os.path.exists("uploads"):
    os.makedirs("uploads", exist_ok=True)
app.mount("/uploads", StaticFiles(directory="uploads"), name="uploads")


# ==============================================================================
# ROUTER INCLUSIONS (/api/v1)
# ==============================================================================
app.include_router(auth.router, prefix=settings.API_V1_PREFIX)
app.include_router(sos.router, prefix=settings.API_V1_PREFIX)
app.include_router(map_admin.router, prefix=settings.API_V1_PREFIX)


# ==============================================================================
# LIVE WEBSOCKET COMMAND & CONTROL HUB (/ws/live)
# ==============================================================================
@app.websocket("/ws/live")
async def websocket_live_endpoint(
    websocket: WebSocket,
    token: Optional[str] = Query(None),
):
    """
    Bi-directional real-time WebSocket connection endpoint.
    Broadcasts:
      - SOS_CREATED: New geolocated citizen emergency pin dropped.
      - SOS_UPDATED: Rescue team assigned or status progressed.
      - SOS_RESOLVED: Citizen marked safe or rescue completed.
      - WEATHER_ALERT_UPDATED: Flood zone threat level escalated/de-escalated.
      - ACCESS_REVOKED: Admin kill-switch triggered on an official account.
    Supports ping/pong heartbeats.
    """
    user_id: Optional[str] = None

    # Authenticate token if supplied in query parameters
    if token:
        try:
            payload = jwt.decode(
                token,
                settings.JWT_SECRET,
                algorithms=[settings.JWT_ALGORITHM],
            )
            user_id = payload.get("user_id")
        except JWTError:
            logger.warning("WebSocket attempted connection with invalid or expired JWT token")

    await ws_manager.connect(websocket, user_id=user_id)

    # Initial Welcome & Sync Packet
    await ws_manager.send_json(websocket, {
        "event": "CONNECTED",
        "message": "Connected to RESILIO live emergency operations stream",
        "user_id": user_id,
    })

    try:
        while True:
            raw_text = await websocket.receive_text()
            # Handle client ping heartbeat
            if raw_text == "ping":
                await websocket.send_text("pong")
                continue

            try:
                data = json.loads(raw_text)
                if data.get("type") == "ping":
                    await ws_manager.send_json(websocket, {"type": "pong"})
            except json.JSONDecodeError:
                pass

    except WebSocketDisconnect:
        ws_manager.disconnect(websocket, user_id=user_id)
    except Exception as exc:
        logger.warning(f"Unexpected WebSocket error: {exc}")
        ws_manager.disconnect(websocket, user_id=user_id)


# ==============================================================================
# HEALTH & METRICS ENDPOINTS
# ==============================================================================
@app.get("/health", tags=["System Health"])
async def health_check():
    """Service health and telemetry check."""
    return {
        "status": "healthy",
        "service": "resilio-backend",
        "version": __version__,
        "environment": settings.ENVIRONMENT,
        "active_websockets": len(ws_manager.active_connections),
    }


@app.get("/", tags=["Root"])
async def root():
    """Root redirect and API metadata."""
    return {
        "name": settings.PROJECT_NAME,
        "version": __version__,
        "documentation": "/docs",
        "live_websocket": "/ws/live",
    }
