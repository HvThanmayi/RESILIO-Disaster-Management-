# 🧠 RESILIO — Master System Architecture & Blueprint

> **MASTER SYSTEM SPECIFICATION:**  
> Single source of truth for the RESILIO flash flood emergency platform.

---

## 1. System Architecture Overview

```text
[Citizen PWA (React + IndexedDB)] <---WebSockets / REST---> [FastAPI Backend] <---> [PostgreSQL 16 + PostGIS]
[Admin & Rescue UI (React + Leaflet)] <------------------> [Weather Worker]  <---> [OpenWeatherMap API]
```

### Core Design Decisions
1. **Light, Spacious Emergency UI:** Off-white background (`#F8FAFC`), deep slate typography (`#0F172A`), soft blue primary actions (`#2563EB`), and muted status badges (`#EF4444` Critical/Evacuate, `#F97316` Warning, `#F59E0B` Watch, `#10B981` Safe/Resolved).
2. **Landing Page UX:** Full-bleed interactive Leaflet.js map showing active flood polygons and shelters, overlaid with a centered frosted-glass card with a smooth sliding pill toggle (`Citizen Access` | `Officials Login`).
3. **Role Hierarchy (Zero Dispatcher Role):**
   - `ADMIN` (`ADM-*`): Full operational map & SOS queue, media verification inspector, Rescue Lead mission assignment, weather zone overrides, RBAC user revocation, and read-only immutable Audit Trail.
   - `RESCUE_LEAD` (`RES-*`): Mobile-first assigned extraction missions, victim coordinates, turn-by-turn navigation deep links, status transitions (`EN_ROUTE` $\rightarrow$ `ON_SCENE` $\rightarrow$ `RESCUED`), and live revocation listener.
   - `CITIZEN`: Mobile/Email OTP login (access to `My SOS History`, local weather, nearest shelters, live SOS) OR `Guest SOS` (ephemeral token, single active SOS, nearest shelters, weather—zero history).

---

## 2. Locked Data & Database Schemas

All geospatial geometries strictly use **SRID 4326 (`WGS 84`)**.

1. **`users`**:
   - `id (UUID PK)`, `role (ENUM: ADMIN, RESCUE_LEAD, CITIZEN)`, `official_id (VARCHAR, nullable, unique)`, `contact (VARCHAR, unique)`, `password_hash (TEXT, nullable)`, `status (ENUM: ACTIVE, REVOKED)`, `created_at (TIMESTAMPTZ)`
2. **`flood_zones`**:
   - `id (UUID PK)`, `name (VARCHAR)`, `threat_level (ENUM: SAFE, WATCH, WARNING, EVACUATE)`, `rainfall_mmh (FLOAT)`, `geom (GEOMETRY(Polygon, 4326))`, `updated_at (TIMESTAMPTZ)`
3. **`shelters`**:
   - `id (UUID PK)`, `name (VARCHAR)`, `capacity_total (INT)`, `capacity_used (INT)`, `status (ENUM: OPEN, FULL)`, `location (GEOMETRY(Point, 4326))`
4. **`sos_tickets`**:
   - `id (UUID PK)`, `citizen_id (UUID, nullable)`, `session_token (VARCHAR)`, `location (GEOMETRY(Point, 4326))`, `gps_source (ENUM: LIVE_GPS, CACHED_GPS)`, `media_url (TEXT)`, `note (TEXT)`, `status (ENUM: ACTIVE, DISPATCHED, EN_ROUTE, ON_SCENE, RESOLVED)`, `assigned_rescue_id (UUID, nullable)`, `created_at (TIMESTAMPTZ)`, `updated_at (TIMESTAMPTZ)`
   - Partial Unique Index: `idx_sos_tickets_active_session_unique` on `(session_token) WHERE status != 'RESOLVED'`.
5. **`audit_logs`**:
   - `id (UUID PK)`, `actor_id (UUID)`, `actor_role (ENUM)`, `action (VARCHAR)`, `target_id (VARCHAR)`, `timestamp (TIMESTAMPTZ)`
   - Immutability trigger: Rejects `UPDATE` and `DELETE` at database level.
