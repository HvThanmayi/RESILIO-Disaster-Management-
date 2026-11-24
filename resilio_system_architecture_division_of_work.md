# 🧠 RESILIO — Master System Architecture & Division of Work

> **AI ASSISTANT CONTEXT FILE:**  
> Use this specification as the single source of truth when generating code for any module of RESILIO. Always obey `RULEBOOK.md` alongside this plan.

---

## 1. System Architecture Overview

```text
[Citizen PWA (React + IndexedDB)] <---WebSockets / REST---> [FastAPI Backend] <---> [PostgreSQL + PostGIS]
[Admin & Rescue UI (React + Leaflet)] <------------------> [Weather Worker]  <---> [OpenWeatherMap API]
```

### Core Design Decisions
1. **Light, Spacious Emergency UI:** Off-white background (`#F8FAFC`), deep slate typography (`#0F172A`), soft blue primary actions (`#2563EB`), and muted status badges (`#EF4444` Critical/Evacuate, `#F97316` Warning, `#F59E0B` Watch, `#10B981` Safe/Resolved).
2. **Landing Page UX:** Full-bleed interactive Leaflet.js map showing active flood polygons and shelters, with a centered frosted-glass card containing a top sliding pill toggle (`Citizen Access` | `Officials Login`).
3. **Role Hierarchy (No Dispatcher Role):**
   - `ADMIN` (`ADM-*`): Full map & SOS queue, media verification inspector, Rescue Lead assignment, weather zone overrides, RBAC user revocation, and read-only Audit Log.
   - `RESCUE_LEAD` (`RES-*`): Assigned missions list, navigation coordinates, mission status updates (`EN_ROUTE` -> `ON_SCENE` -> `RESCUED`), and live revocation listener.
   - `CITIZEN`: Mobile/Email OTP login (access to `My SOS History`, local weather, shelters, live SOS) OR `Guest SOS` (ephemeral token, single active SOS, shelters, weather—no history).

---

## 2. Locked Data & API Contracts (Zero-Error Integration)

### A. Database Tables (PostgreSQL + PostGIS)
- `users`: `id (UUID)`, `role (ENUM: ADMIN, RESCUE_LEAD, CITIZEN)`, `official_id (VARCHAR, nullable, unique)`, `contact (VARCHAR, unique)`, `password_hash (TEXT, nullable)`, `status (ENUM: ACTIVE, REVOKED)`, `created_at`
- `flood_zones`: `id (UUID)`, `name`, `threat_level (ENUM: SAFE, WATCH, WARNING, EVACUATE)`, `rainfall_mmh (FLOAT)`, `geom (GEOMETRY(Polygon, 4326))`, `updated_at`
- `shelters`: `id (UUID)`, `name`, `capacity_total (INT)`, `capacity_used (INT)`, `status (ENUM: OPEN, FULL)`, `location (GEOMETRY(Point, 4326))`
- `sos_tickets`: `id (UUID)`, `citizen_id (UUID, nullable)`, `session_token (VARCHAR, unique while active)`, `location (GEOMETRY(Point, 4326))`, `gps_source (ENUM: LIVE_GPS, CACHED_GPS)`, `media_url (TEXT)`, `note (TEXT)`, `status (ENUM: ACTIVE, DISPATCHED, EN_ROUTE, ON_SCENE, RESOLVED)`, `assigned_rescue_id (UUID, nullable)`, `created_at`, `updated_at`
- `audit_logs`: `id (UUID)`, `actor_id (UUID)`, `actor_role`, `action (VARCHAR)`, `target_id (VARCHAR)`, `timestamp`

### B. REST Endpoints (`/api/v1`)
- `POST /auth/citizen/send-otp` & `POST /auth/citizen/verify-otp` $\rightarrow$ Returns `{ access_token, user }`
- `POST /auth/official/login` $\rightarrow$ Validates `official_id`, `password`, `mfa_code`; returns `{ access_token, role, user }`
- `POST /sos` $\rightarrow$ Creates or updates single active ticket for `session_token` / `citizen_id`
- `PATCH /sos/{id}/safe` $\rightarrow$ Citizen marks ticket `RESOLVED` ("I AM SAFE")
- `PATCH /sos/{id}/assign` $\rightarrow$ `ADMIN` assigns `rescue_lead_id`; updates status to `DISPATCHED`
- `PATCH /sos/{id}/status` $\rightarrow$ `RESCUE_LEAD` updates (`EN_ROUTE`, `ON_SCENE`, `RESCUED`)
- `GET /sos/history` $\rightarrow$ Returns past tickets for authenticated `CITIZEN`
- `GET /map/state` $\rightarrow$ Returns active `flood_zones`, `shelters`, and active `sos_tickets`
- `PATCH /admin/users/{id}/revoke` $\rightarrow$ `ADMIN` sets user `status = REVOKED`, writes `audit_logs`, and broadcasts WebSocket kill-switch

### C. WebSocket Events (`/ws/live`)
- `SOS_CREATED` / `SOS_UPDATED` / `SOS_RESOLVED` $\rightarrow$ Syncs map pins and queues across Admin, Rescue Lead, and Citizen views.
- `WEATHER_ALERT_UPDATED` $\rightarrow$ Updates flood zone polygons and top alert banners.
- `ACCESS_REVOKED` `{ target_user_id }` $\rightarrow$ Forces immediate UI lock and alert banner on the revoked Rescue Lead's screen.

---

## 3. Error-Minimized 4-Member Execution Plan

To avoid dependency blocks and merge conflicts, build in **3 synchronized phases**:

### Phase 1: Foundation & Contracts (Days 1–2 — Parallel Start)
- **Member 1 (DB):** Set up PostgreSQL + PostGIS, run schema migrations, create GIST spatial indexes, and seed initial flood polygons and shelters.
- **Member 2 (Backend):** Scaffold FastAPI, configure SQLAlchemy/GeoAlchemy2 models, implement JWT + RBAC middleware, and stub all REST endpoints using the locked contracts above.
- **Member 3 (Citizen UI):** Set up React + Vite + Tailwind skeleton, build `AuthContext` (persistent `localStorage` session), and build the **Unified Sliding Login Card** (`Citizen Access` tab + `Guest SOS`).
- **Member 4 (Officials UI):** Build the `Officials Login` tab on the sliding card (`ADM-*` vs. `RES-*` routing), base `LeafletMap` component with custom SVG pins, and light-theme layout shell.

### Phase 2: Core Workflows & Offline/Real-Time Engines (Days 3–5)
- **Member 1 (DB):** Write spatial helper queries (`ST_Contains` for zone detection, `ST_Distance` for nearest shelters) and configure `audit_logs` triggers.
- **Member 2 (Backend):** Implement WebSocket connection manager, media upload handler, OpenWeatherMap background polling worker, and RBAC revocation kill-switch.
- **Member 3 (Citizen UI):** Build the **Live-Only Camera Modal** (Canvas compression + 3s GPS timeout fallback), **IndexedDB Offline Outbox** auto-sync, `"I AM SAFE"` button, and `My SOS History` tab.
- **Member 4 (Officials UI):** Build the **Admin Command Center** (bi-directional map/queue sync, media inspector modal, Rescue Lead assignment, `Users & RBAC` revocation panel) and **Field Rescue Lead Console** (mission status controls + instant revocation listener).

### Phase 3: Integration, Testing & Polish (Days 6–7)
1. Merge Member 1 (`db`) and Member 2 (`backend`) into `main` via Owner-reviewed PRs.
2. Connect Member 3 (`citizen`) and Member 4 (`officials`) frontends to the live FastAPI REST + WebSocket server.
3. Run end-to-end tests:
   - Offline SOS capture $\rightarrow$ reconnect sync $\rightarrow$ Admin map pin drop.
   - Admin assigns Rescue Lead $\rightarrow$ Citizen sees `Crew Assigned` $\rightarrow$ Citizen taps `I AM SAFE` $\rightarrow$ Pin clears everywhere.
   - Admin revokes Rescue Lead $\rightarrow$ Rescue Lead screen locks immediately with revocation alert.
4. Submit final PRs to Repository Owner for review and merge to `main`.