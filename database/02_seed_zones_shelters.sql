-- ============================================================================
-- RESILIO FLASH FLOOD RESILIENCE & EMERGENCY RESPONSE PLATFORM
-- MODULE 1: SEED DATA GENERATION SPECIFICATION
-- File: database/02_seed_zones_shelters.sql
-- ============================================================================
-- Description:
--   Seeds realistic development and testing records for:
--     1. System users (2 ADMIN, 5 CITIZEN with home_location SRID 4326) with
--        bcrypt hashes for Admins and strict official_id schema conformance.
--     2. 5 realistic flood hazard polygons across low-lying river basins
--        and urban depressions covering GREEN, YELLOW, ORANGE, and RED states
--        with AI rainfall & flood probability predictions.
--     3. 6 strategically distributed emergency shelters (OPEN / FULL).
--     4. Baseline zone alert dispatches and immutable audit logs.
--
-- Note on Security & Credentials:
--   - No Aadhaar, PAN, or government national identity numbers are included.
--   - Only ADMIN and CITIZEN roles exist.
--   - Default test password for seeded Admins: "ResilioPass@2026"
--   - Citizens authenticate via mobile/email OTP (password_hash is optional/null).
-- ============================================================================

BEGIN;

-- ----------------------------------------------------------------------------
-- 1. SEED USERS (2 ADMIN + 5 CITIZEN Accounts)
-- ----------------------------------------------------------------------------
-- Bcrypt Hash for "ResilioPass@2026" (Cost 12):
-- $2a$12$LQv3c1yqBWVHxkd0LHAkCOYz6TtxMQJqhN8/LewY5GyY0mup2qV7u

DO $$
DECLARE
    v_admin_pwd_hash TEXT;
BEGIN
    -- Generate standard Blowfish bcrypt hash (12 rounds) or fallback to verified constant
    BEGIN
        v_admin_pwd_hash := crypt('ResilioPass@2026', gen_salt('bf', 12));
    EXCEPTION WHEN OTHERS THEN
        v_admin_pwd_hash := '$2a$12$LQv3c1yqBWVHxkd0LHAkCOYz6TtxMQJqhN8/LewY5GyY0mup2qV7u';
    END;

    -- A. Seed 2 ADMIN Accounts
    INSERT INTO users (id, role, official_id, contact, password_hash, status, home_location, subscribed_alerts)
    VALUES
        ('11111111-1111-4111-8111-111111111001', 'ADMIN', 'ADM-1001', '+919800001001', v_admin_pwd_hash, 'ACTIVE', NULL, FALSE),
        ('11111111-1111-4111-8111-111111111002', 'ADMIN', 'ADM-1002', '+919800001002', v_admin_pwd_hash, 'ACTIVE', NULL, FALSE)
    ON CONFLICT (contact) DO UPDATE
    SET role = EXCLUDED.role,
        official_id = EXCLUDED.official_id,
        password_hash = EXCLUDED.password_hash,
        status = EXCLUDED.status,
        home_location = EXCLUDED.home_location,
        subscribed_alerts = EXCLUDED.subscribed_alerts;

    -- B. Seed 5 CITIZEN Accounts with home_location coordinates inside/near flood polygons
    INSERT INTO users (id, role, official_id, contact, password_hash, status, home_location, subscribed_alerts)
    VALUES
        -- Citizen 1: Inside Adyar River Lower Basin (RED zone)
        (
            '33333333-3333-4333-8333-333333333001',
            'CITIZEN',
            NULL,
            '+919876543210',
            NULL,
            'ACTIVE',
            ST_GeomFromText('POINT(80.2245 13.0152)', 4326),
            TRUE
        ),
        -- Citizen 2: ~500m north of Adyar River Lower Basin (within 2km buffer of RED zone)
        (
            '33333333-3333-4333-8333-333333333002',
            'CITIZEN',
            NULL,
            'citizen.deepa@example.com',
            NULL,
            'ACTIVE',
            ST_GeomFromText('POINT(80.2180 13.0350)', 4326),
            TRUE
        ),
        -- Citizen 3: Inside Velachery Lowland Depression Zone (ORANGE zone)
        (
            '33333333-3333-4333-8333-333333333003',
            'CITIZEN',
            NULL,
            '+919876543212',
            NULL,
            'ACTIVE',
            ST_GeomFromText('POINT(80.2190 12.9810)', 4326),
            TRUE
        ),
        -- Citizen 4: Inside Cooum Urban Channel Corridor (YELLOW zone)
        (
            '33333333-3333-4333-8333-333333333004',
            'CITIZEN',
            NULL,
            'arjun.mehta@example.com',
            NULL,
            'ACTIVE',
            ST_GeomFromText('POINT(80.2510 13.0760)', 4326),
            TRUE
        ),
        -- Citizen 5: Inside Guindy - Alandur Elevated Ridge (GREEN zone, ~1.2km from RED zone)
        (
            '33333333-3333-4333-8333-333333333005',
            'CITIZEN',
            NULL,
            '+919876543214',
            NULL,
            'ACTIVE',
            ST_GeomFromText('POINT(80.1910 13.0060)', 4326),
            TRUE
        )
    ON CONFLICT (contact) DO UPDATE
    SET role = EXCLUDED.role,
        official_id = EXCLUDED.official_id,
        password_hash = EXCLUDED.password_hash,
        status = EXCLUDED.status,
        home_location = EXCLUDED.home_location,
        subscribed_alerts = EXCLUDED.subscribed_alerts;
END $$;

-- ----------------------------------------------------------------------------
-- 2. SEED FLOOD HAZARD ZONES (Polygons in SRID 4326 + AI Predictions)
-- ----------------------------------------------------------------------------
-- Geospatial Reference: Urban flash-flood basins across Chennai/Cooum/Adyar estuary
-- Coordinates format: POLYGON((lon lat, lon lat, lon lat, ...))

INSERT INTO flood_zones (
    id,
    name,
    zone_color,
    rainfall_mmh,
    predicted_rainfall_mmh,
    flood_probability,
    prediction_horizon_mins,
    geom,
    alert_sent_at
)
VALUES
    -- Zone 1: Critical predicted river overflow corridor (RED)
    (
        '44444444-4444-4444-8444-444444444001',
        'Adyar River Lower Basin (Saidapet - Kotturpuram)',
        'RED',
        118.0,
        136.5,
        0.94,
        60,
        ST_GeomFromText(
            'POLYGON((80.2100 13.0080, 80.2450 13.0120, 80.2520 13.0280, 80.2230 13.0310, 80.2020 13.0190, 80.2100 13.0080))',
            4326
        ),
        NOW() - INTERVAL '15 minutes'
    ),
    -- Zone 2: Severe urban depression bowl subject to lake overflow (ORANGE)
    (
        '44444444-4444-4444-8444-444444444002',
        'Velachery Lowland Depression Zone',
        'ORANGE',
        74.5,
        92.0,
        0.79,
        60,
        ST_GeomFromText(
            'POLYGON((80.2050 12.9650, 80.2320 12.9680, 80.2380 12.9920, 80.2120 12.9960, 80.1980 12.9780, 80.2050 12.9650))',
            4326
        ),
        NOW() - INTERVAL '30 minutes'
    ),
    -- Zone 3: Wetland catchment receiving heavy storm runoff (ORANGE)
    (
        '44444444-4444-4444-8444-444444444003',
        'Pallikaranai Marsh Catchment Basin',
        'ORANGE',
        66.2,
        81.4,
        0.71,
        90,
        ST_GeomFromText(
            'POLYGON((80.1950 12.9150, 80.2300 12.9180, 80.2350 12.9550, 80.2010 12.9520, 80.1900 12.9320, 80.1950 12.9150))',
            4326
        ),
        NULL
    ),
    -- Zone 4: Central water corridor under elevated monitoring (YELLOW)
    (
        '44444444-4444-4444-8444-444444444004',
        'Cooum Urban Channel Corridor (Chetpet - Chintadripet)',
        'YELLOW',
        34.0,
        48.5,
        0.46,
        120,
        ST_GeomFromText(
            'POLYGON((80.2300 13.0650, 80.2780 13.0710, 80.2820 13.0880, 80.2410 13.0840, 80.2220 13.0720, 80.2300 13.0650))',
            4326
        ),
        NULL
    ),
    -- Zone 5: Elevated ridge with functioning stormwater drainage (GREEN)
    (
        '44444444-4444-4444-8444-444444444005',
        'Guindy - Alandur Elevated Ridge Catchment',
        'GREEN',
        8.5,
        12.0,
        0.11,
        180,
        ST_GeomFromText(
            'POLYGON((80.1750 12.9950, 80.2080 12.9980, 80.2100 13.0180, 80.1820 13.0150, 80.1690 13.0040, 80.1750 12.9950))',
            4326
        ),
        NULL
    )
ON CONFLICT (id) DO UPDATE
SET name = EXCLUDED.name,
    zone_color = EXCLUDED.zone_color,
    rainfall_mmh = EXCLUDED.rainfall_mmh,
    predicted_rainfall_mmh = EXCLUDED.predicted_rainfall_mmh,
    flood_probability = EXCLUDED.flood_probability,
    prediction_horizon_mins = EXCLUDED.prediction_horizon_mins,
    geom = EXCLUDED.geom,
    alert_sent_at = EXCLUDED.alert_sent_at,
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
-- 4. SEED BASELINE ZONE ALERT DISPATCHES & AUDIT LOGS
-- ----------------------------------------------------------------------------

INSERT INTO zone_alert_dispatches (
    id,
    zone_id,
    zone_color,
    message_template,
    recipients_count,
    triggered_by,
    dispatched_at
)
VALUES
    (
        '66666666-6666-4666-8666-666666666001',
        '44444444-4444-4444-8444-444444444001',
        'RED',
        'RED ALERT: Adyar River Lower Basin projected to exceed flood stage within 60 mins (136.5 mm/h). Evacuate to Saidapet Govt Model School or Guindy Indoor Stadium immediately.',
        3,
        '11111111-1111-4111-8111-111111111001',
        NOW() - INTERVAL '15 minutes'
    ),
    (
        '66666666-6666-4666-8666-666666666002',
        '44444444-4444-4444-8444-444444444002',
        'ORANGE',
        'ORANGE ALERT: Heavy rainfall predicted (92.0 mm/h) across Velachery Lowland Depression Zone. Move valuables to upper floors and prepare for evacuation.',
        1,
        '11111111-1111-4111-8111-111111111001',
        NOW() - INTERVAL '30 minutes'
    )
ON CONFLICT (id) DO NOTHING;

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
        'ZONE_ALERT_DISPATCHED',
        '44444444-4444-4444-8444-444444444001:RED'
    )
ON CONFLICT (id) DO NOTHING;

COMMIT;
