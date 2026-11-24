# 📡 RESILIO — Locked API & WebSocket Contracts

Specification for `/api/v1` REST endpoints and `/ws/live` real-time WebSocket events.

---

## 1. REST Endpoints (`/api/v1`)

### Authentication & RBAC
- `POST /auth/citizen/send-otp`
  - Body: `{ "contact": "+919876543210" }`
  - Returns: `{ "message": "...", "contact": "...", "dev_otp": "123456" }`
- `POST /auth/citizen/verify-otp`
  - Body: `{ "contact": "+919876543210", "otp_code": "123456" }`
  - Returns: `{ "access_token": "...", "token_type": "bearer", "role": "CITIZEN", "user": { ... } }`
- `POST /auth/official/login`
  - Body: `{ "official_id": "ADM-1001", "password": "...", "mfa_code": "000000" }`
  - Returns: `{ "access_token": "...", "token_type": "bearer", "role": "ADMIN", "user": { ... } }`
- `GET /auth/me`
  - Header: `Authorization: Bearer <token>`
  - Returns authenticated user profile.

### SOS Lifecycle
- `POST /sos` (Accepts JSON or multipart/form-data)
  - Fields: `lat`, `lng`, `gps_source` (`LIVE_GPS` / `CACHED_GPS`), `session_token`, optional `note`, optional `media_file`.
  - Behavior: Single-active-ticket enforcement. If an active ticket exists for `citizen_id` or `session_token`, updates it in-place; otherwise creates a new ticket.
- `PATCH /sos/{id}/safe`
  - Citizen marks emergency resolved ("I AM SAFE"). Sets `status = 'RESOLVED'`.
- `PATCH /sos/{id}/assign` (`ADMIN` only)
  - Body: `{ "rescue_lead_id": "<uuid>" }`
  - Assigns Rescue Lead, sets `status = 'DISPATCHED'`, logs audit trail, and broadcasts `SOS_UPDATED`.
- `PATCH /sos/{id}/status` (`RESCUE_LEAD` only)
  - Body: `{ "status": "EN_ROUTE" | "ON_SCENE" | "RESCUED", "note": "..." }`
  - Updates mission execution status and broadcasts event.
- `GET /sos/history` (`CITIZEN` only)
  - Returns list of past and active distress signals created by this citizen.

### Map Telemetry & Administration
- `GET /map/state`
  - Returns `{ "flood_zones": [...], "shelters": [...], "active_sos": [...] }`
- `GET /shelters/nearest?lat=...&lng=...&limit=3`
  - Computes top N nearest `OPEN` shelters with available capacity ordered by geodesic distance in meters (`<->` KNN).
- `PATCH /admin/users/{id}/revoke` (`ADMIN` only)
  - Sets user `status = 'REVOKED'`, writes immutable audit log, and emits live `ACCESS_REVOKED` kill-switch.
- `PATCH /admin/zones/{id}/override` (`ADMIN` only)
  - Manually updates hazard zone threat level (`SAFE`, `WATCH`, `WARNING`, `EVACUATE`) and broadcasts alert.
- `GET /admin/users` (`ADMIN` only)
  - Lists officials and users filtered by role or status.
- `GET /admin/audit-logs` (`ADMIN` only)
  - Retrieves append-only compliance audit trail.

---

## 2. WebSocket Stream (`/ws/live`)

Connection endpoint: `ws://localhost:8000/ws/live?token=<jwt>`

### Event Schemas:
1. `SOS_CREATED`:
   ```json
   { "event": "SOS_CREATED", "data": { "id": "...", "lat": 13.015, "lng": 80.22, "status": "ACTIVE", ... } }
   ```
2. `SOS_UPDATED`:
   ```json
   { "event": "SOS_UPDATED", "data": { "id": "...", "status": "DISPATCHED", "assigned_rescue_id": "...", ... } }
   ```
3. `SOS_RESOLVED`:
   ```json
   { "event": "SOS_RESOLVED", "data": { "ticket_id": "...", "citizen_id": "...", "status": "RESOLVED" } }
   ```
4. `WEATHER_ALERT_UPDATED`:
   ```json
   { "event": "WEATHER_ALERT_UPDATED", "data": { "zone_id": "...", "zone_name": "...", "threat_level": "WARNING", "rainfall_mmh": 88.0 } }
   ```
5. `ACCESS_REVOKED`:
   ```json
   { "event": "ACCESS_REVOKED", "target_user_id": "<uuid>", "data": { "target_user_id": "<uuid>" } }
   ```
