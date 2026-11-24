-- ============================================================================
-- RESILIO FLASH FLOOD RESILIENCE & EMERGENCY RESPONSE PLATFORM
-- MODULE 1: DATABASE ARCHITECTURE & POSTGIS CORE SPECIFICATION
-- File: database/01_init_postgis.sql
-- ============================================================================
-- Description:
--   Initializes PostGIS extensions, domain ENUM types, core relational &
--   geospatial tables (SRID 4326), spatial GIST indexes, partial anti-spam
--   indexes, timestamp triggers, and audit log immutability security rules.
--
-- Security & Governance Compliance:
--   1. Zero Government ID collection (Strictly Mobile/Email OTP or Ephemeral Tokens).
--   2. Strict RBAC: ADMIN, RESCUE_LEAD, CITIZEN (No intermediate roles).
--   3. All spatial geometries use WGS 84 (EPSG:4326).
--   4. Single-active-ticket anti-spam enforced at database index level.
--   5. Append-only tamper-evident audit logging.
-- ============================================================================

BEGIN;

-- ----------------------------------------------------------------------------
-- 1. EXTENSIONS
-- ----------------------------------------------------------------------------
CREATE EXTENSION IF NOT EXISTS "uuid-ossp";
CREATE EXTENSION IF NOT EXISTS "postgis";
CREATE EXTENSION IF NOT EXISTS "pgcrypto";

-- ----------------------------------------------------------------------------
-- 2. ENUM TYPES
-- ----------------------------------------------------------------------------
DO $$
BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'user_role') THEN
        CREATE TYPE user_role AS ENUM ('ADMIN', 'RESCUE_LEAD', 'CITIZEN');
    END IF;

    IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'user_status') THEN
        CREATE TYPE user_status AS ENUM ('ACTIVE', 'REVOKED');
    END IF;

    IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'threat_level') THEN
        CREATE TYPE threat_level AS ENUM ('SAFE', 'WATCH', 'WARNING', 'EVACUATE');
    END IF;

    IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'shelter_status') THEN
        CREATE TYPE shelter_status AS ENUM ('OPEN', 'FULL');
    END IF;

    IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'gps_source_type') THEN
        CREATE TYPE gps_source_type AS ENUM ('LIVE_GPS', 'CACHED_GPS');
    END IF;

    IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'sos_status') THEN
        CREATE TYPE sos_status AS ENUM ('ACTIVE', 'DISPATCHED', 'EN_ROUTE', 'ON_SCENE', 'RESOLVED');
    END IF;
END $$;

-- ----------------------------------------------------------------------------
-- 3. CORE SCHEMAS & TABLES
-- ----------------------------------------------------------------------------

-- A. USERS TABLE
-- Stores credentials and roles for Officials (ADM-*, RES-*) and Citizens.
-- Strictly prohibits government identifiers (Aadhaar, PAN).
CREATE TABLE IF NOT EXISTS users (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    role user_role NOT NULL,
    official_id VARCHAR(64) UNIQUE, -- e.g. ADM-1001, RES-2001 (NULL for citizens)
    contact VARCHAR(128) UNIQUE NOT NULL, -- Mobile phone (+E.164) or Email
    password_hash TEXT, -- Bcrypt hash for officials; nullable for OTP citizens
    status user_status NOT NULL DEFAULT 'ACTIVE',
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT chk_official_id_role CHECK (
        (role IN ('ADMIN', 'RESCUE_LEAD') AND official_id IS NOT NULL) OR
        (role = 'CITIZEN' AND official_id IS NULL)
    )
);

-- B. FLOOD ZONES TABLE
-- Geofenced flood basins and catchment polygons with dynamic threat levels and telemetry.
CREATE TABLE IF NOT EXISTS flood_zones (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    name VARCHAR(255) NOT NULL,
    threat_level threat_level NOT NULL DEFAULT 'SAFE',
    rainfall_mmh FLOAT NOT NULL DEFAULT 0.0 CHECK (rainfall_mmh >= 0.0),
    geom GEOMETRY(Polygon, 4326) NOT NULL,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- C. SHELTERS TABLE
-- Pre-designated flood evacuation centers and capacity telemetry.
CREATE TABLE IF NOT EXISTS shelters (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    name VARCHAR(255) NOT NULL,
    capacity_total INT NOT NULL CHECK (capacity_total > 0),
    capacity_used INT NOT NULL DEFAULT 0 CHECK (capacity_used >= 0 AND capacity_used <= capacity_total),
    status shelter_status NOT NULL DEFAULT 'OPEN',
    location GEOMETRY(Point, 4326) NOT NULL
);

-- D. SOS TICKETS TABLE
-- Citizen and Guest emergency distress requests with strict single-active-ticket enforcement.
CREATE TABLE IF NOT EXISTS sos_tickets (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    citizen_id UUID REFERENCES users(id) ON DELETE SET NULL,
    session_token VARCHAR(255) NOT NULL, -- Ephemeral guest token or citizen browser session
    location GEOMETRY(Point, 4326) NOT NULL,
    gps_source gps_source_type NOT NULL,
    media_url TEXT, -- Live camera snapshot S3/CDN storage URL
    note TEXT, -- Emergency description (trapped depth, medical condition, elderly/infants)
    status sos_status NOT NULL DEFAULT 'ACTIVE',
    assigned_rescue_id UUID REFERENCES users(id) ON DELETE SET NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- E. AUDIT LOGS TABLE
-- Append-only tamper-evident compliance audit trail for high-privilege actions.
CREATE TABLE IF NOT EXISTS audit_logs (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    actor_id UUID REFERENCES users(id) ON DELETE RESTRICT,
    actor_role user_role NOT NULL,
    action VARCHAR(100) NOT NULL, -- e.g. 'USER_REVOKED', 'MISSION_ASSIGNED', 'WEATHER_OVERRIDE'
    target_id VARCHAR(255) NOT NULL, -- Referenced entity ID or identifier
    timestamp TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- ----------------------------------------------------------------------------
-- 4. INDEXES & CONSTRAINTS
-- ----------------------------------------------------------------------------

-- Single-Active-Ticket Anti-Spam Partial Unique Index:
-- Enforces at the database engine level that no citizen/guest session can have
-- more than one active/pending SOS ticket at any given time.
CREATE UNIQUE INDEX IF NOT EXISTS idx_sos_tickets_active_session_unique
    ON sos_tickets(session_token)
    WHERE status != 'RESOLVED';

-- Spatial Indexes (GIST on SRID 4326):
-- Accelerates bounding box intersections, ST_Contains, and KNN (<->) distance queries.
CREATE INDEX IF NOT EXISTS idx_flood_zones_geom_gist
    ON flood_zones USING GIST (geom);

CREATE INDEX IF NOT EXISTS idx_shelters_location_gist
    ON shelters USING GIST (location);

CREATE INDEX IF NOT EXISTS idx_sos_tickets_location_gist
    ON sos_tickets USING GIST (location);

-- B-Tree Indexes for Operational Lookups:
CREATE INDEX IF NOT EXISTS idx_users_role_status
    ON users(role, status);

CREATE INDEX IF NOT EXISTS idx_sos_tickets_status_created
    ON sos_tickets(status, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_sos_tickets_assigned_rescue
    ON sos_tickets(assigned_rescue_id)
    WHERE assigned_rescue_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_audit_logs_actor_timestamp
    ON audit_logs(actor_id, timestamp DESC);

-- ----------------------------------------------------------------------------
-- 5. TRIGGERS & PROCEDURES
-- ----------------------------------------------------------------------------

-- A. Automatic updated_at timestamp maintenance procedure
CREATE OR REPLACE FUNCTION trg_fn_update_timestamp()
RETURNS TRIGGER AS $$
BEGIN
    NEW.updated_at = NOW();
    RETURN NEW;
END;
$$ LANGUAGE plpgsql;

-- Trigger: flood_zones auto-update timestamp
DROP TRIGGER IF EXISTS trg_flood_zones_timestamp_update ON flood_zones;
CREATE TRIGGER trg_flood_zones_timestamp_update
    BEFORE UPDATE ON flood_zones
    FOR EACH ROW
    EXECUTE FUNCTION trg_fn_update_timestamp();

-- Trigger: sos_tickets auto-update timestamp
DROP TRIGGER IF EXISTS trg_sos_tickets_timestamp_update ON sos_tickets;
CREATE TRIGGER trg_sos_tickets_timestamp_update
    BEFORE UPDATE ON sos_tickets
    FOR EACH ROW
    EXECUTE FUNCTION trg_fn_update_timestamp();

-- B. Audit Logs Immutability Trigger
-- Strict tamper-proof enforcement: Prevents any UPDATE or DELETE operations on audit_logs
CREATE OR REPLACE FUNCTION trg_fn_prevent_audit_log_mutation()
RETURNS TRIGGER AS $$
BEGIN
    RAISE EXCEPTION 'SECURITY VIOLATION: audit_logs entries are strictly immutable and cannot be updated or deleted. Action attempted: % on ID %', TG_OP, OLD.id
        USING ERRCODE = 'integrity_constraint_violation';
    RETURN NULL;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trg_audit_logs_enforce_immutable ON audit_logs;
CREATE TRIGGER trg_audit_logs_enforce_immutable
    BEFORE UPDATE OR DELETE ON audit_logs
    FOR EACH ROW
    EXECUTE FUNCTION trg_fn_prevent_audit_log_mutation();

COMMIT;
