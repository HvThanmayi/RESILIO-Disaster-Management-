"""Real-time WebSocket connection manager and event dispatcher for RESILIO command & control."""

import json
import logging
from typing import Any, Dict, List, Optional
from fastapi import WebSocket, WebSocketDisconnect

logger = logging.getLogger("resilio.ws_manager")


class ConnectionManager:
    """
    Maintains active WebSocket connections from Citizen PWAs, Admin Command Centers,
    and Field Rescue Lead consoles. Handles heartbeat pings and multi-cast broadcasts.
    """

    def __init__(self) -> None:
        self.active_connections: List[WebSocket] = []
        # Mapping: user_id -> List[WebSocket] for targeted alerts (e.g. ACCESS_REVOKED)
        self.user_connections: Dict[str, List[WebSocket]] = {}

    async def connect(self, websocket: WebSocket, user_id: Optional[str] = None) -> None:
        """Accepts and registers incoming WebSocket connection."""
        await websocket.accept()
        self.active_connections.append(websocket)

        if user_id:
            if user_id not in self.user_connections:
                self.user_connections[user_id] = []
            self.user_connections[user_id].append(websocket)

        logger.info(
            f"WebSocket connected: total_active={len(self.active_connections)}, user_id={user_id}"
        )

    def disconnect(self, websocket: WebSocket, user_id: Optional[str] = None) -> None:
        """Removes closed WebSocket from active pools."""
        if websocket in self.active_connections:
            self.active_connections.remove(websocket)

        if user_id and user_id in self.user_connections:
            if websocket in self.user_connections[user_id]:
                self.user_connections[user_id].remove(websocket)
            if not self.user_connections[user_id]:
                del self.user_connections[user_id]

        logger.info(f"WebSocket disconnected: total_active={len(self.active_connections)}")

    async def send_json(self, websocket: WebSocket, payload: Dict[str, Any]) -> None:
        """Sends JSON message to a single socket."""
        try:
            await websocket.send_text(json.dumps(payload, default=str))
        except Exception as exc:
            logger.warning(f"Error sending to WebSocket: {exc}")

    async def broadcast(self, payload: Dict[str, Any]) -> None:
        """Broadcasts payload to all currently connected clients across the platform."""
        if not self.active_connections:
            return

        message_str = json.dumps(payload, default=str)
        dead_connections: List[WebSocket] = []

        for connection in list(self.active_connections):
            try:
                await connection.send_text(message_str)
            except Exception as exc:
                logger.warning(f"Failed to deliver broadcast to socket, scheduling drop: {exc}")
                dead_connections.append(connection)

        for dead in dead_connections:
            self.disconnect(dead)

    # --------------------------------------------------------------------------
    # SPECIALIZED RESILIO BROADCAST HELPERS
    # --------------------------------------------------------------------------

    async def broadcast_sos_created(self, ticket: Dict[str, Any]) -> None:
        """Emitted when a new emergency ticket is created."""
        await self.broadcast({
            "event": "SOS_CREATED",
            "data": ticket,
        })

    async def broadcast_sos_updated(self, ticket: Dict[str, Any]) -> None:
        """Emitted when a ticket's status, assignment, or location is updated."""
        await self.broadcast({
            "event": "SOS_UPDATED",
            "data": ticket,
        })

    async def broadcast_sos_resolved(self, ticket_id: str, citizen_id: Optional[str] = None) -> None:
        """Emitted when a citizen or rescue team marks an emergency resolved."""
        await self.broadcast({
            "event": "SOS_RESOLVED",
            "data": {
                "ticket_id": ticket_id,
                "citizen_id": citizen_id,
                "status": "RESOLVED",
            },
        })

    async def broadcast_weather_alert(self, zone_data: Dict[str, Any]) -> None:
        """Emitted when background worker escalates or de-escalates zone threat."""
        await self.broadcast({
            "event": "WEATHER_ALERT_UPDATED",
            "data": zone_data,
        })

    async def broadcast_access_revoked(self, target_user_id: str) -> None:
        """
        Emitted when an Admin revokes an official's account. Broadcasts to all
        screens so UI locks immediately and sends a force-close signal to the target.
        """
        payload = {
            "event": "ACCESS_REVOKED",
            "target_user_id": target_user_id,
            "data": {"target_user_id": target_user_id},
        }
        await self.broadcast(payload)

        # Force close connections belonging to the revoked user
        target_sockets = self.user_connections.get(target_user_id, [])
        for ws in list(target_sockets):
            try:
                await ws.send_text(json.dumps(payload))
                await ws.close(code=4003, reason="Account access revoked")
            except Exception:
                pass


# Global singleton manager instance
ws_manager = ConnectionManager()
