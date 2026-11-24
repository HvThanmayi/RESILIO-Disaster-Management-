-- ============================================================================
-- RESILIO FLASH FLOOD RESILIENCE & EMERGENCY RESPONSE PLATFORM
-- MODULE 1: SPATIAL QUERY PROCEDURES & KNN OPTIMIZATIONS
-- File: database/03_spatial_queries.sql
-- ============================================================================
-- Description:
--   Reusable PostGIS spatial functions, indexed KNN operators, and optimized
--   query patterns designed for the FastAPI backend (/api/v1) and Leaflet map engine.
--
-- Features:
--   1. ST_Contains geofence evaluation for real-time flood zone threat assessment.
--   2. Index-accelerated KNN (<->) nearest OPEN shelter retrieval in meters.
--   3. Active SOS cluster geofencing inside critical hazard polygons.
--   4. Bounding box viewport query for the Leaflet Command Center.
-- ============================================================================

BEGIN;

-- ----------------------------------------------------------------------------
-- 1. FUNCTION: fn_detect_flood_zone(p_lon, p_lat)
-- ----------------------------------------------------------------------------
-- Evaluates whether a given WGS 84 coordinate (lon, lat) falls within one or more
-- flood hazard polygons using PostGIS ST_Contains.
-- Returns table of intersecting flood zones ordered by highest threat level severity.

CREATE OR REPLACE FUNCTION fn_detect_flood_zone(
    p_lon DOUBLE PRECISION,
    p_lat DOUBLE PRECISION
)
RETURNS TABLE (
    zone_id UUID,
    zone_name VARCHAR,
    threat_level threat_level,
    rainfall_mmh FLOAT,
    updated_at TIMESTAMPTZ
)
LANGUAGE sql
STABLE
PARALLEL SAFE
AS $$
    SELECT
        fz.id AS zone_id,
        fz.name AS zone_name,
        fz.threat_level,
        fz.rainfall_mmh,
        fz.updated_at
    FROM flood_zones fz
    WHERE ST_Contains(
        fz.geom,
        ST_SetSRID(ST_MakePoint(p_lon, p_lat), 4326)
    )
    ORDER BY
        CASE fz.threat_level
            WHEN 'EVACUATE' THEN 1
            WHEN 'WARNING'  THEN 2
            WHEN 'WATCH'    THEN 3
            WHEN 'SAFE'     THEN 4
            ELSE 5
        END ASC;
$$;

COMMENT ON FUNCTION fn_detect_flood_zone IS 
'Detects all flood hazard zones containing the given lon/lat coordinates via ST_Contains.';


-- ----------------------------------------------------------------------------
-- 2. FUNCTION: fn_find_nearest_open_shelters(p_lon, p_lat, p_limit)
-- ----------------------------------------------------------------------------
-- Computes the top N nearest OPEN shelters with remaining capacity.
-- Combines PostGIS `<->` index operator for candidate pruning and geodesic
-- `ST_Distance(::geography)` for exact metric distance on the WGS 84 spheroid.

CREATE OR REPLACE FUNCTION fn_find_nearest_open_shelters(
    p_lon DOUBLE PRECISION,
    p_lat DOUBLE PRECISION,
    p_limit INT DEFAULT 3
)
RETURNS TABLE (
    shelter_id UUID,
    shelter_name VARCHAR,
    capacity_total INT,
    capacity_used INT,
    capacity_available INT,
    status shelter_status,
    distance_meters DOUBLE PRECISION,
    location_wkt TEXT
)
LANGUAGE sql
STABLE
PARALLEL SAFE
AS $$
    SELECT
        s.id AS shelter_id,
        s.name AS shelter_name,
        s.capacity_total,
        s.capacity_used,
        (s.capacity_total - s.capacity_used) AS capacity_available,
        s.status,
        ROUND(
            ST_Distance(
                s.location::geography,
                ST_SetSRID(ST_MakePoint(p_lon, p_lat), 4326)::geography
            )::numeric,
            1
        )::DOUBLE PRECISION AS distance_meters,
        ST_AsText(s.location) AS location_wkt
    FROM shelters s
    WHERE s.status = 'OPEN'
      AND (s.capacity_total - s.capacity_used) > 0
    ORDER BY
        -- Index-accelerated planar KNN operator for ultra-fast candidate sorting
        s.location <-> ST_SetSRID(ST_MakePoint(p_lon, p_lat), 4326)
    LIMIT p_limit;
$$;

COMMENT ON FUNCTION fn_find_nearest_open_shelters IS 
'Finds the top N nearest OPEN shelters with positive capacity ordered by KNN index and geodesic meters.';


-- ----------------------------------------------------------------------------
-- 3. FUNCTION: fn_get_active_sos_in_flood_zone(p_zone_id)
-- ----------------------------------------------------------------------------
-- Returns all active or dispatched SOS emergency tickets currently located inside
-- a designated flood zone polygon.

CREATE OR REPLACE FUNCTION fn_get_active_sos_in_flood_zone(
    p_zone_id UUID
)
RETURNS TABLE (
    ticket_id UUID,
    session_token VARCHAR,
    sos_status sos_status,
    gps_source gps_source_type,
    note TEXT,
    created_at TIMESTAMPTZ,
    distance_to_boundary_m DOUBLE PRECISION
)
LANGUAGE sql
STABLE
PARALLEL SAFE
AS $$
    SELECT
        sos.id AS ticket_id,
        sos.session_token,
        sos.status AS sos_status,
        sos.gps_source,
        sos.note,
        sos.created_at,
        ROUND(
            ST_Distance(
                ST_Boundary(fz.geom)::geography,
                sos.location::geography
            )::numeric,
            1
        )::DOUBLE PRECISION AS distance_to_boundary_m
    FROM sos_tickets sos
    JOIN flood_zones fz ON fz.id = p_zone_id
    WHERE sos.status != 'RESOLVED'
      AND ST_Contains(fz.geom, sos.location)
    ORDER BY sos.created_at DESC;
$$;

COMMENT ON FUNCTION fn_get_active_sos_in_flood_zone IS 
'Finds unresolved SOS tickets inside a specific flood zone along with metric distance to safety boundary.';


-- ----------------------------------------------------------------------------
-- 4. RAW PARAMETERIZED SQL PATTERNS (FOR FASTAPI ASYNCPG / SQLALCHEMY)
-- ----------------------------------------------------------------------------

-- A. Detect Zone from Citizen Pin (FastAPI POST /sos & GET /map/threat-check)
-- Parameters: :lon (float), :lat (float)
/*
SELECT
    fz.id,
    fz.name,
    fz.threat_level,
    fz.rainfall_mmh
FROM flood_zones fz
WHERE ST_Contains(
    fz.geom,
    ST_SetSRID(ST_MakePoint(:lon, :lat), 4326)
)
LIMIT 1;
*/

-- B. Top 3 Nearest Open Shelters Query (FastAPI GET /shelters/nearest)
-- Parameters: :lon (float), :lat (float), :limit (int)
/*
SELECT
    s.id,
    s.name,
    s.capacity_total,
    s.capacity_used,
    s.status,
    ST_X(s.location) AS lon,
    ST_Y(s.location) AS lat,
    ROUND(
        ST_Distance(
            s.location::geography,
            ST_SetSRID(ST_MakePoint(:lon, :lat), 4326)::geography
        )::numeric, 1
    ) AS distance_meters
FROM shelters s
WHERE s.status = 'OPEN'
  AND (s.capacity_total - s.capacity_used) > 0
ORDER BY s.location <-> ST_SetSRID(ST_MakePoint(:lon, :lat), 4326)
LIMIT :limit;
*/

-- C. Map Viewport Bounding Box Filter (FastAPI GET /map/state?bbox=minLon,minLat,maxLon,maxLat)
-- Parameters: :min_lon, :min_lat, :max_lon, :max_lat
/*
SELECT
    json_build_object(
        'flood_zones', (
            SELECT coalesce(json_agg(json_build_object(
                'id', fz.id,
                'name', fz.name,
                'threat_level', fz.threat_level,
                'rainfall_mmh', fz.rainfall_mmh,
                'geojson', ST_AsGeoJSON(fz.geom)::json
            )), '[]'::json)
            FROM flood_zones fz
            WHERE ST_Intersects(fz.geom, ST_MakeEnvelope(:min_lon, :min_lat, :max_lon, :max_lat, 4326))
        ),
        'shelters', (
            SELECT coalesce(json_agg(json_build_object(
                'id', sh.id,
                'name', sh.name,
                'capacity_total', sh.capacity_total,
                'capacity_used', sh.capacity_used,
                'status', sh.status,
                'geojson', ST_AsGeoJSON(sh.location)::json
            )), '[]'::json)
            FROM shelters sh
            WHERE ST_Intersects(sh.location, ST_MakeEnvelope(:min_lon, :min_lat, :max_lon, :max_lat, 4326))
        ),
        'active_sos', (
            SELECT coalesce(json_agg(json_build_object(
                'id', sos.id,
                'status', sos.status,
                'gps_source', sos.gps_source,
                'geojson', ST_AsGeoJSON(sos.location)::json
            )), '[]'::json)
            FROM sos_tickets sos
            WHERE sos.status != 'RESOLVED'
              AND ST_Intersects(sos.location, ST_MakeEnvelope(:min_lon, :min_lat, :max_lon, :max_lat, 4326))
        )
    ) AS map_state;
*/

-- ----------------------------------------------------------------------------
-- 5. VERIFICATION TESTS (SAMPLE INVOCATIONS)
-- ----------------------------------------------------------------------------
-- Test 1: Coordinate in Saidapet/Adyar River Corridor (80.2245, 13.0152)
-- Expected: Detects 'Adyar River Lower Basin (Saidapet - Kotturpuram)' with threat_level 'EVACUATE'
SELECT * FROM fn_detect_flood_zone(80.2245, 13.0152);

-- Test 2: Nearest Open Shelters from Saidapet Coordinate
-- Expected: Top 3 shelters ordered by distance in meters (excluding FULL shelters)
SELECT * FROM fn_find_nearest_open_shelters(80.2245, 13.0152, 3);

-- Test 3: Active SOS tickets within Adyar River Basin
SELECT * FROM fn_get_active_sos_in_flood_zone('44444444-4444-4444-8444-444444444001');

COMMIT;
