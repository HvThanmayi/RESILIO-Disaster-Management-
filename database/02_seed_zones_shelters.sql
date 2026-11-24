-- ============================================================================
-- RESILIO FLASH FLOOD RESILIENCE & EMERGENCY RESPONSE PLATFORM
-- MODULE 1: SEED DATA GENERATION SPECIFICATION
-- File: database/02_seed_zones_shelters.sql
-- ============================================================================
-- Description:
--   Seeds realistic development and testing records for:
--     1. System users (2 ADMIN, 3 RESCUE_LEAD, 2 CITIZEN) with cryptographically
--        valid bcrypt hashes and strict official_id schema conformance.
--     2. 5 realistic flood hazard polygons across low-lying river basins
--        and urban depressions covering all threat levels (SAFE, WATCH, WARNING, EVACUATE).
--     3. 6 strategically distributed emergency shelters with capacities and statuses.
--
-- Note on Security & Credentials:
--   - No Aadhaar, PAN, or government national identity numbers are included.
--   - Default test password for seeded officials: "ResilioPass@2026"
--   - Citizens authenticate via mobile/email OTP (password_hash is optional/null).
-- ============================================================================

BEGIN;

-- ----------------------------------------------------------------------------
-- 1. SEED USERS (RBAC Accounts)
-- ----------------------------------------------------------------------------
-- Bcrypt Hash for "ResilioPass@2026" (Cost 12):
-- $2a$12$LQv3c1yqBWVHxkd0LHAkCOYz6TtxMQJqhN8/LewY5GyY0mup2qV7u
--
-- We use pgcrypto's crypt() if available, with a static fallback bcrypt hash.

DO $$
DECLARE
    v_admin_pwd_hash TEXT;
    v_rescue_pwd_hash TEXT;
    v_citizen_pwd_hash TEXT;
BEGIN
    -- Generate standard Blowfish bcrypt hash (12 rounds) or fallback to verified constant
    BEGIN
        v_admin_pwd_hash := crypt('ResilioPass@2026', gen_salt('bf', 12));
        v_rescue_pwd_hash := crypt('ResilioPass@2026', gen_salt('bf', 12));
        v_citizen_pwd_hash := crypt('CitizenPass@2026', gen_salt('bf', 12));
    EXCEPTION WHEN OTHERS THEN
        v_admin_pwd_hash := '$2a$12$LQv3c1yqBWVHxkd0LHAkCOYz6TtxMQJqhN8/LewY5GyY0mup2qV7u';
        v_rescue_pwd_hash := '$2a$12$LQv3c1yqBWVHxkd0LHAkCOYz6TtxMQJqhN8/LewY5GyY0mup2qV7u';
        v_citizen_pwd_hash := '$2a$12$LQv3c1yqBWVHxkd0LHAkCOYz6TtxMQJqhN8/LewY5GyY0mup2qV7u';
    END;

    -- A. Seed 2 ADMIN Accounts
    INSERT INTO users (id, role, official_id, contact, password_hash, status)
    VALUES
        ('11111111-1111-4111-8111-111111111001', 'ADMIN', 'ADM-1001', '+919800001001', v_admin_pwd_hash, 'ACTIVE'),
        ('11111111-1111-4111-8111-111111111002', 'ADMIN', 'ADM-1002', '+919800001002', v_admin_pwd_hash, 'ACTIVE')
    ON CONFLICT (contact) DO UPDATE
    SET role = EXCLUDED.role,
        official_id = EXCLUDED.official_id,
        password_hash = EXCLUDED.password_hash,
        status = EXCLUDED.status;

    -- B. Seed 3 RESCUE_LEAD Accounts
    INSERT INTO users (id, role, official_id, contact, password_hash, status)
    VALUES
        ('22222222-2222-4222-8222-222222222001', 'RESCUE_LEAD', 'RES-2001', '+919800002001', v_rescue_pwd_hash, 'ACTIVE'),
        ('22222222-2222-4222-8222-222222222002', 'RESCUE_LEAD', 'RES-2002', '+919800002002', v_rescue_pwd_hash, 'ACTIVE'),
        ('22222222-2222-4222-8222-222222222003', 'RESCUE_LEAD', 'RES-2003', '+919800002003', v_rescue_pwd_hash, 'ACTIVE')
    ON CONFLICT (contact) DO UPDATE
    SET role = EXCLUDED.role,
        official_id = EXCLUDED.official_id,
        password_hash = EXCLUDED.password_hash,
        status = EXCLUDED.status;

    -- C. Seed 2 Sample CITIZEN Accounts (Null official_id as per zero-trust Citizen schema)
    INSERT INTO users (id, role, official_id, contact, password_hash, status)
    VALUES
        ('33333333-3333-4333-8333-333333333001', 'CITIZEN', NULL, '+919876543210', v_citizen_pwd_hash, 'ACTIVE'),
        ('33333333-3333-4333-8333-333333333002', 'CITIZEN', NULL, 'citizen.deepa@example.com', NULL, 'ACTIVE')
    ON CONFLICT (contact) DO UPDATE
    SET role = EXCLUDED.role,
        official_id = EXCLUDED.official_id,
        password_hash = EXCLUDED.password_hash,
        status = EXCLUDED.status;
END $$;

-- ----------------------------------------------------------------------------
-- 2. SEED FLOOD HAZARD ZONES (Polygons in SRID 4326)
-- ----------------------------------------------------------------------------
-- Geospatial Reference: Urban flash-flood basins across Chennai/Cooum/Adyar estuary
-- Coordinates format: POLYGON((lon lat, lon lat, lon lat, ...))
-- All polygons are validated closed linear rings (first coord == last coord).

INSERT INTO flood_zones (id, name, threat_level, rainfall_mmh, geom)
VALUES
    -- Zone 1: Critical river overflow corridor (EVACUATE)
    (
        '44444444-4444-4444-8444-444444444001',
        'Adyar River Lower Basin (Saidapet - Kotturpuram)',
        'EVACUATE',
        132.5,
        ST_GeomFromText(
            'POLYGON((80.2100 13.0080, 80.2450 13.0120, 80.2520 13.0280, 80.2230 13.0310, 80.2020 13.0190, 80.2100 13.0080))',
            4326
        )
    ),
    -- Zone 2: Severe urban depression bowl subject to lake breach (WARNING)
    (
        '44444444-4444-4444-8444-444444444002',
        'Velachery Lowland Depression Zone',
        'WARNING',
        88.0,
        ST_GeomFromText(
            'POLYGON((80.2050 12.9650, 80.2320 12.9680, 80.2380 12.9920, 80.2120 12.9960, 80.1980 12.9780, 80.2050 12.9650))',
            4326
        )
    ),
    -- Zone 3: Wetland catchment receiving heavy storm runoff (WARNING)
    (
        '44444444-4444-4444-8444-444444444003',
        'Pallikaranai Marsh Catchment Basin',
        'WARNING',
        79.4,
        ST_GeomFromText(
            'POLYGON((80.1950 12.9150, 80.2300 12.9180, 80.2350 12.9550, 80.2010 12.9520, 80.1900 12.9320, 80.1950 12.9150))',
            4326
        )
    ),
    -- Zone 4: Central water corridor under high monitoring (WATCH)
    (
        '44444444-4444-4444-8444-444444444004',
        'Cooum Urban Channel Corridor (Chetpet - Chintadripet)',
        'WATCH',
        46.0,
        ST_GeomFromText(
            'POLYGON((80.2300 13.0650, 80.2780 13.0710, 80.2820 13.0880, 80.2410 13.0840, 80.2220 13.0720, 80.2300 13.0650))',
            4326
        )
    ),
    -- Zone 5: Elevated ridge with functioning stormwater drainage (SAFE)
    (
        '44444444-4444-4444-8444-444444444005',
        'Guindy - Alandur Elevated Ridge Catchment',
        'SAFE',
        11.2,
        ST_GeomFromText(
            'POLYGON((80.1750 12.9950, 80.2080 12.9980, 80.2100 13.0180, 80.1820 13.0150, 80.1690 13.0040, 80.1750 12.9950))',
            4326
        )
    )
ON CONFLICT (id) DO UPDATE
SET name = EXCLUDED.name,
    threat_level = EXCLUDED.threat_level,
    rainfall_mmh = EXCLUDED.rainfall_mmh,
    geom = EXCLUDED.geom,
    updated_at = NOW();

-- ----------------------------------------------------------------------------
-- 3. SEED EMERGENCY SHELTERS (Points in SRID 4326)
-- ----------------------------------------------------------------------------
-- Points format: POINT(lon lat)
-- Mix of OPEN shelters with available capacity and FULL shelters.

INSERT INTO shelters (id, name, capacity_total, capacity_used, status, location)
VALUES
    -- Shelter 1: Near Adyar / Saidapet basin (OPEN)
    (
        '55555555-5555-4555-8555-555555555001',
        'Saidapet Government Model Higher Secondary School Shelter',
        450,
        275,
        'OPEN',
        ST_GeomFromText('POINT(80.2215 13.0185)', 4326)
    ),
    -- Shelter 2: Large regional sports facility (OPEN)
    (
        '55555555-5555-4555-8555-555555555002',
        'Guindy Indoor Stadium Regional Evacuation Hub',
        1200,
        410,
        'OPEN',
        ST_GeomFromText('POINT(80.2110 13.0075)', 4326)
    ),
    -- Shelter 3: University campus auditorium (OPEN)
    (
        '55555555-5555-4555-8555-555555555003',
        'Anna University Disaster Transit Relief Camp',
        850,
        340,
        'OPEN',
        ST_GeomFromText('POINT(80.2355 13.0110)', 4326)
    ),
    -- Shelter 4: Velachery local center at maximum capacity (FULL)
    (
        '55555555-5555-4555-8555-555555555004',
        'Velachery Community Disaster Relief Hall',
        600,
        600,
        'FULL',
        ST_GeomFromText('POINT(80.2180 12.9790)', 4326)
    ),
    -- Shelter 5: Cyclone shelter near Kotturpuram at capacity (FULL)
    (
        '55555555-5555-4555-8555-555555555005',
        'Kotturpuram Multi-Purpose Cyclone Shelter',
        500,
        500,
        'FULL',
        ST_GeomFromText('POINT(80.2440 13.0210)', 4326)
    ),
    -- Shelter 6: Coastal / Mylapore high-capacity relief center (OPEN)
    (
        '55555555-5555-4555-8555-555555555006',
        'Mylapore Santhome Community Emergency Refuge',
        750,
        160,
        'OPEN',
        ST_GeomFromText('POINT(80.2610 13.0360)', 4326)
    )
ON CONFLICT (id) DO UPDATE
SET name = EXCLUDED.name,
    capacity_total = EXCLUDED.capacity_total,
    capacity_used = EXCLUDED.capacity_used,
    status = EXCLUDED.status,
    location = EXCLUDED.location;

-- ----------------------------------------------------------------------------
-- 4. SEED SAMPLE SOS TICKETS & AUDIT LOGS (Verification Baseline)
-- ----------------------------------------------------------------------------
-- Seeds 1 active ticket, 1 dispatched ticket, and initial audit log entries.

INSERT INTO sos_tickets (
    id,
    citizen_id,
    session_token,
    location,
    gps_source,
    media_url,
    note,
    status,
    assigned_rescue_id
)
VALUES
    (
        '66666666-6666-4666-8666-666666666001',
        '33333333-3333-4333-8333-333333333001',
        'sess_citizen_demo_token_001',
        ST_GeomFromText('POINT(80.2245 13.0152)', 4326),
        'LIVE_GPS',
        'https://storage.resilio.emergency/media/sos_6666001_live.jpg',
        'Ground floor inundated with 1.2m water. Elderly patient needs evacuation.',
        'DISPATCHED',
        '22222222-2222-4222-8222-222222222001'
    ),
    (
        '66666666-6666-4666-8666-666666666002',
        NULL, -- Ephemeral guest SOS
        'sess_guest_ephemeral_token_002',
        ST_GeomFromText('POINT(80.2190 12.9810)', 4326),
        'CACHED_GPS',
        NULL,
        'Water level rising near Velachery junction. 3 people on rooftop.',
        'ACTIVE',
        NULL
    )
ON CONFLICT (id) DO NOTHING;

-- Initial audit trail entries
INSERT INTO audit_logs (id, actor_id, actor_role, action, target_id)
VALUES
    (
        '77777777-7777-4777-8777-777777777001',
        '11111111-1111-4111-8111-111111111001',
        'ADMIN',
        'SYSTEM_INITIALIZED',
        'MODULE_1_POSTGIS'
    ),
    (
        '77777777-7777-4777-8777-777777777002',
        '11111111-1111-4111-8111-111111111001',
        'ADMIN',
        'MISSION_DISPATCHED',
        '66666666-6666-4666-8666-666666666001'
    )
ON CONFLICT (id) DO NOTHING;

COMMIT;
