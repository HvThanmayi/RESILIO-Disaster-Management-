import React, { useState, useEffect, useCallback, useMemo } from 'react';
import { useAuth } from '../shared/AuthContext';
import { useLiveSocket } from '../shared/useLiveSocket';
import FloodMap from '../shared/FloodMap';
import {
  AlertTriangle,
  ArrowLeft,
  BellRing,
  Building2,
  CheckCircle2,
  Cloud,
  CloudDrizzle,
  CloudLightning,
  CloudRain,
  CloudSun,
  Clock,
  Compass,
  Droplets,
  ExternalLink,
  Gauge,
  LocateFixed,
  LogIn,
  LogOut,
  MapPin,
  Moon,
  Navigation,
  PhoneCall,
  RefreshCw,
  ShieldCheck,
  Sun,
  Thermometer,
  Wifi,
  WifiOff,
  Wind,
  X,
} from 'lucide-react';

const ZONE_BANNER_STYLES = {
  RED: {
    bg: 'bg-red-600',
    text: 'text-white',
    badge: 'bg-red-950 text-red-100 border-red-800',
    card: 'bg-red-50 border-red-300 text-red-950',
    pill: 'bg-red-600 text-white border-red-700',
    pillIdle: 'bg-red-50 text-red-800 border-red-200 hover:bg-red-100',
    dot: 'bg-red-500',
    advisory: 'CRITICAL FLOOD ALERT: High flash-flood probability. Evacuate low-lying areas immediately.',
  },
  ORANGE: {
    bg: 'bg-orange-500',
    text: 'text-white',
    badge: 'bg-orange-950 text-orange-100 border-orange-800',
    card: 'bg-orange-50 border-orange-300 text-orange-950',
    pill: 'bg-orange-500 text-white border-orange-600',
    pillIdle: 'bg-orange-50 text-orange-800 border-orange-200 hover:bg-orange-100',
    dot: 'bg-orange-500',
    advisory: 'FLOOD WARNING: Heavy cloudburst predicted. Avoid flood-prone roads and prepare to move.',
  },
  YELLOW: {
    bg: 'bg-amber-500',
    text: 'text-slate-950',
    badge: 'bg-amber-950 text-amber-100 border-amber-800',
    card: 'bg-amber-50 border-amber-300 text-amber-950',
    pill: 'bg-amber-500 text-slate-950 border-amber-600',
    pillIdle: 'bg-amber-50 text-amber-900 border-amber-200 hover:bg-amber-100',
    dot: 'bg-amber-500',
    advisory: 'WEATHER WATCH: Moderate-to-heavy rainfall forecast. Monitor local water levels.',
  },
  GREEN: {
    bg: 'bg-emerald-600',
    text: 'text-white',
    badge: 'bg-emerald-950 text-emerald-100 border-emerald-800',
    card: 'bg-emerald-50 border-emerald-200 text-emerald-950',
    pill: 'bg-emerald-600 text-white border-emerald-700',
    pillIdle: 'bg-emerald-50 text-emerald-800 border-emerald-200 hover:bg-emerald-100',
    dot: 'bg-emerald-500',
    advisory: 'NORMAL CONDITIONS: Predicted rainfall within safe drainage capacity.',
  },
};

const COLOR_WEIGHT = { RED: 4, ORANGE: 3, YELLOW: 2, GREEN: 1 };
const ZONE_TIERS = ['RED', 'ORANGE', 'YELLOW', 'GREEN'];

const GEOLOCATION_OPTIONS = {
  enableHighAccuracy: true,
  timeout: 10000,
  maximumAge: 0,
};

function formatGeoError(err) {
  if (!err) return 'Unable to determine your live GPS location.';
  if (err.code === 1) {
    return 'Location permission denied. Allow browser location access and click "Locate Me" to center on your position.';
  }
  if (err.code === 2) {
    return 'GPS position unavailable right now. Click "Locate Me" to retry.';
  }
  if (err.code === 3) {
    return 'GPS lock timed out after 10s. Click "Locate Me" to retry.';
  }
  return err.message || 'Unable to determine live GPS coordinates.';
}

function describeWeatherCode(code) {
  if (code == null) return 'Live Weather Telemetry';
  if (code === 0) return 'Clear Sky';
  if (code === 1) return 'Mainly Clear';
  if (code <= 3) return 'Partly Cloudy';
  if (code <= 48) return 'Fog / Mist';
  if (code <= 57) return 'Light Drizzle';
  if (code <= 67) return 'Light to Moderate Rain';
  if (code <= 77) return 'Precipitation';
  if (code <= 82) return 'Rain Showers';
  if (code >= 95) return 'Thunderstorm';
  return 'Active Rainfall';
}

function pointInRing(lat, lng, ring) {
  if (!Array.isArray(ring) || ring.length < 3) return false;
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, yi] = ring[i]; // GeoJSON: [lng, lat]
    const [xj, yj] = ring[j];
    const intersect =
      yi > lat !== yj > lat &&
      lng < ((xj - xi) * (lat - yi)) / (yj - yi || 1e-12) + xi;
    if (intersect) inside = !inside;
  }
  return inside;
}

function findActiveDemoZone(lat, lng, floodZones = []) {
  if (lat == null || lng == null || !Array.isArray(floodZones)) return null;
  const matching = floodZones.filter((z) => {
    if (!['RED', 'ORANGE', 'YELLOW'].includes(z.zone_color)) return false;
    const geom = z.geojson;
    if (!geom) return false;
    if (geom.type === 'Polygon' && Array.isArray(geom.coordinates?.[0])) {
      return pointInRing(lat, lng, geom.coordinates[0]);
    }
    if (geom.type === 'MultiPolygon' && Array.isArray(geom.coordinates)) {
      return geom.coordinates.some((poly) => Array.isArray(poly?.[0]) && pointInRing(lat, lng, poly[0]));
    }
    return false;
  });
  if (!matching.length) return null;
  return [...matching].sort(
    (a, b) => (COLOR_WEIGHT[b.zone_color] || 0) - (COLOR_WEIGHT[a.zone_color] || 0)
  )[0];
}

function formatHourLabel(isoTime) {
  if (!isoTime) return '--';
  const parsed = new Date(isoTime);
  if (Number.isNaN(parsed.getTime())) return '--';
  return parsed.toLocaleTimeString([], { hour: 'numeric' });
}

function formatDayShort(isoDate) {
  if (!isoDate) return '--';
  const parsed = new Date(`${isoDate}T12:00:00`);
  if (Number.isNaN(parsed.getTime())) return '--';
  return parsed.toLocaleDateString('en-US', { weekday: 'short' });
}

function formatTimeShort(isoDateTime) {
  if (!isoDateTime) return '--';
  const parsed = new Date(isoDateTime);
  if (Number.isNaN(parsed.getTime())) return '--';
  return parsed.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
}

function formatHeroDate() {
  return new Date().toLocaleDateString('en-US', {
    weekday: 'long',
    month: 'long',
    day: 'numeric',
  });
}

function HourlyWeatherIcon({ code, className = 'w-4 h-4' }) {
  if (code == null || code <= 1) return <Sun className={`${className} text-amber-300`} />;
  if (code <= 3) return <CloudSun className={`${className} text-amber-200`} />;
  if (code <= 48) return <Cloud className={`${className} text-slate-200`} />;
  if (code <= 57) return <CloudDrizzle className={`${className} text-sky-200`} />;
  if (code >= 95) return <CloudLightning className={`${className} text-amber-300`} />;
  return <CloudRain className={`${className} text-sky-200`} />;
}

function WeatherIllustration({ code, isDay = 1 }) {
  const isNight = isDay === 0;
  const isClear = code == null || code <= 1;
  const isPartlyCloudy = code != null && code >= 2 && code <= 3;
  const isThunder = code != null && code >= 95;
  const isRain = code != null && code >= 51 && code < 95;

  if (isThunder) {
    return (
      <svg viewBox="0 0 96 96" className="w-20 h-20 drop-shadow-lg flex-shrink-0" aria-hidden="true">
        <path
          d="M28 58h42a13 13 0 0 0 2-25.8A18 18 0 0 0 37 28a14 14 0 0 0-9 30Z"
          fill="#E2E8F0"
          fillOpacity="0.95"
        />
        <path d="M49 56l-8 14h8l-4 14 14-18h-8l5-10Z" fill="#FACC15" />
      </svg>
    );
  }

  if (isRain) {
    return (
      <svg viewBox="0 0 96 96" className="w-20 h-20 drop-shadow-lg flex-shrink-0" aria-hidden="true">
        <path
          d="M27 56h43a13 13 0 0 0 2-25.8A18 18 0 0 0 36 26a14 14 0 0 0-9 30Z"
          fill="#F1F5F9"
          fillOpacity="0.95"
        />
        <line x1="34" y1="64" x2="30" y2="75" stroke="#7DD3FC" strokeWidth="3.5" strokeLinecap="round" />
        <line x1="48" y1="64" x2="44" y2="77" stroke="#7DD3FC" strokeWidth="3.5" strokeLinecap="round" />
        <line x1="62" y1="64" x2="58" y2="75" stroke="#7DD3FC" strokeWidth="3.5" strokeLinecap="round" />
      </svg>
    );
  }

  if (isClear && isNight) {
    return (
      <svg viewBox="0 0 96 96" className="w-20 h-20 drop-shadow-lg flex-shrink-0" aria-hidden="true">
        <path
          d="M56 20a24 24 0 1 0 22 33.5A20 20 0 0 1 56 20Z"
          fill="#FDE68A"
        />
        <circle cx="70" cy="24" r="2.5" fill="#FEF3C7" />
        <circle cx="24" cy="30" r="2" fill="#FEF3C7" />
        <circle cx="76" cy="40" r="1.8" fill="#FEF3C7" />
      </svg>
    );
  }

  if (isClear) {
    return (
      <svg viewBox="0 0 96 96" className="w-20 h-20 drop-shadow-lg flex-shrink-0" aria-hidden="true">
        <circle cx="48" cy="48" r="22" fill="#FDE047" />
        <circle cx="48" cy="48" r="29" fill="#FEF08A" fillOpacity="0.25" />
      </svg>
    );
  }

  if (isPartlyCloudy && !isNight) {
    return (
      <svg viewBox="0 0 96 96" className="w-20 h-20 drop-shadow-lg flex-shrink-0" aria-hidden="true">
        <circle cx="36" cy="36" r="15" fill="#FDE047" />
        <path
          d="M31 66h39a12 12 0 0 0 1.8-23.8A16 16 0 0 0 40 39a13 13 0 0 0-9 27Z"
          fill="#FFFFFF"
          fillOpacity="0.95"
        />
      </svg>
    );
  }

  return (
    <svg viewBox="0 0 96 96" className="w-20 h-20 drop-shadow-lg flex-shrink-0" aria-hidden="true">
      <path
        d="M27 62h43a13 13 0 0 0 2-25.8A18 18 0 0 0 36 32a14 14 0 0 0-9 30Z"
        fill="#F8FAFC"
        fillOpacity="0.95"
      />
    </svg>
  );
}

function haversineMeters(lat1, lon1, lat2, lon2) {
  const toRad = (deg) => (deg * Math.PI) / 180;
  const R = 6371000;
  const dLat = toRad(lat2 - lat1);
  const dLon = toRad(lon2 - lon1);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLon / 2) ** 2;
  return 2 * R * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

function formatDistance(meters) {
  if (meters == null || Number.isNaN(meters)) return '--';
  return meters >= 1000 ? `${(meters / 1000).toFixed(1)} km` : `${Math.round(meters)} m`;
}

function formatDuration(seconds) {
  if (seconds == null || Number.isNaN(seconds)) return '--';
  const mins = Math.max(1, Math.round(seconds / 60));
  if (mins >= 60) {
    const hrs = Math.floor(mins / 60);
    const rem = mins % 60;
    return rem > 0 ? `${hrs}h ${rem}m` : `${hrs}h`;
  }
  return `${mins} min`;
}

function formatManeuver(step) {
  const type = step?.maneuver?.type || 'continue';
  const mod = step?.maneuver?.modifier ? ` ${step.maneuver.modifier}` : '';
  const road = step?.name ? ` onto ${step.name}` : '';
  if (type === 'depart') return `Head${mod}${road}`;
  if (type === 'arrive') return 'Arrive at relief shelter';
  if (type === 'turn' || type === 'end of road' || type === 'fork') {
    return `Turn${mod}${road}`;
  }
  if (type === 'roundabout' || type === 'rotary') {
    return `Enter roundabout${road}`;
  }
  return `${type.charAt(0).toUpperCase() + type.slice(1)}${mod}${road}`;
}

export default function CitizenDashboard() {
  const { user, token, isCitizen, logout, exitPublicPortal } = useAuth();
  const { isConnected, subscribe } = useLiveSocket();

  // 'overview' (Current Weather + Admin-Approved AI Predictions) | 'map' (Nearby Shelter + Navigation + Zone Highlights)
  const [activeView, setActiveView] = useState('overview');

  const [mapState, setMapState] = useState({ flood_zones: [], shelters: [], recent_alerts: [] });
  const [nearestShelters, setNearestShelters] = useState([]);

  // Live user GPS location state + map viewport
  const [userLocation, setUserLocation] = useState(() => {
    if (user?.home_lat != null && user?.home_lng != null) {
      return { lat: Number(user.home_lat), lng: Number(user.home_lng) };
    }
    return null;
  });
  const [mapCenter, setMapCenter] = useState(() => {
    if (user?.home_lat != null && user?.home_lng != null) {
      return [Number(user.home_lat), Number(user.home_lng)];
    }
    return [12.9716, 77.5946];
  });
  const [mapZoom, setMapZoom] = useState(() =>
    user?.home_lat != null && user?.home_lng != null ? 14 : 12
  );
  const [locating, setLocating] = useState(false);
  const [geoStatus, setGeoStatus] = useState({ type: '', message: '' });
  const [refreshing, setRefreshing] = useState(false);

  // Live Current Weather (Open-Meteo + zone fallback)
  const [currentWeather, setCurrentWeather] = useState(null);

  // Active Admin-Approved AI Prediction Summary (null unless inside an active RED/ORANGE/YELLOW zone)
  const [aiForecast, setAiForecast] = useState(null);

  // Strict PostGIS-geofenced user zone status returned by backend
  const [userZoneStatus, setUserZoneStatus] = useState({
    zone_id: null,
    zone_name: 'Safe Area',
    zone_color: 'GREEN',
    status: 'SAFE',
  });

  // Live Admin Zone Alert Broadcast Banner (geofenced to current zone only)
  const [liveDispatchAlert, setLiveDispatchAlert] = useState(null);

  // Map view state: highlighted zone tier & shelter navigation route
  const [highlightedZoneColor, setHighlightedZoneColor] = useState(null);
  const [selectedShelterId, setSelectedShelterId] = useState(null);
  const [routeInfo, setRouteInfo] = useState(null);
  const [routingLoading, setRoutingLoading] = useState(false);

  // SOS emergency dispatch state
  const [sosSending, setSosSending] = useState(false);
  const [sosStatus, setSosStatus] = useState(null);

  const fetchNearestShelters = useCallback(async (lat, lng) => {
    try {
      const res = await fetch(`/api/v1/shelters/nearest?lat=${lat}&lng=${lng}&limit=6`);
      if (res.ok) {
        const data = await res.json();
        setNearestShelters(data);
      }
    } catch (err) {
      console.warn('Failed to fetch nearest shelters:', err);
    }
  }, []);

  const fetchCurrentWeather = useCallback(async (lat, lng) => {
    try {
      const weatherUrl =
        `https://api.open-meteo.com/v1/forecast?latitude=${lat}&longitude=${lng}` +
        `&current=temperature_2m,relative_humidity_2m,apparent_temperature,is_day,precipitation,weather_code,wind_speed_10m,pressure_msl,uv_index` +
        `&hourly=temperature_2m,weather_code,precipitation_probability` +
        `&daily=temperature_2m_max,temperature_2m_min,weather_code,sunrise,sunset&timezone=auto&forecast_hours=8&forecast_days=6`;

      const geocodeUrl = `https://nominatim.openstreetmap.org/reverse?format=jsonv2&lat=${lat}&lon=${lng}&zoom=14`;

      const [weatherRes, geoRes] = await Promise.allSettled([
        fetch(weatherUrl),
        fetch(geocodeUrl, { headers: { Accept: 'application/json' } }),
      ]);

      let resolvedLocationName = null;
      if (geoRes.status === 'fulfilled' && geoRes.value.ok) {
        try {
          const geoData = await geoRes.value.json();
          const addr = geoData?.address || {};
          const area = addr.suburb || addr.neighbourhood || addr.quarter || addr.city_district;
          const city = addr.city || addr.town || addr.village || addr.state_district || addr.state;
          if (area && city && area !== city) {
            resolvedLocationName = `${area}, ${city}`;
          } else {
            resolvedLocationName = city || area || geoData?.name || null;
          }
        } catch {
          resolvedLocationName = null;
        }
      }

      if (weatherRes.status === 'fulfilled' && weatherRes.value.ok) {
        const data = await weatherRes.value.json();
        if (data?.current) {
          const hourlyTimes = data.hourly?.time || [];
          const hourlyTemps = data.hourly?.temperature_2m || [];
          const hourlyCodes = data.hourly?.weather_code || [];
          const hourlyProbs = data.hourly?.precipitation_probability || [];

          const hourly = hourlyTimes.slice(0, 4).map((t, idx) => ({
            time: t,
            label: idx === 0 ? 'Now' : `+${idx}h`,
            hourClock: formatHourLabel(t),
            temp: hourlyTemps[idx],
            code: hourlyCodes[idx],
            precipProb: hourlyProbs[idx] ?? 0,
          }));

          const dailyDates = data.daily?.time || [];
          const dailyMax = data.daily?.temperature_2m_max || [];
          const dailyMin = data.daily?.temperature_2m_min || [];
          const dailyCodes = data.daily?.weather_code || [];

          const daily = dailyDates.slice(0, 6).map((d, idx) => ({
            date: d,
            dayLabel: formatDayShort(d),
            code: dailyCodes[idx],
            max: dailyMax[idx],
            min: dailyMin[idx],
          }));

          setCurrentWeather((prev) => ({
            temperature_c: data.current.temperature_2m,
            apparent_c: data.current.apparent_temperature,
            high_c: dailyMax[0] ?? null,
            low_c: dailyMin[0] ?? null,
            humidity_pct: data.current.relative_humidity_2m,
            precipitation_mm: data.current.precipitation ?? 0,
            wind_kmh: data.current.wind_speed_10m,
            pressure_hpa: data.current.pressure_msl,
            uv_index: data.current.uv_index,
            is_day: data.current.is_day ?? 1,
            weather_code: data.current.weather_code,
            condition: describeWeatherCode(data.current.weather_code),
            sunrise: data.daily?.sunrise?.[0] || null,
            sunset: data.daily?.sunset?.[0] || null,
            hourly,
            daily,
            locationName: resolvedLocationName || prev?.locationName || 'Bengaluru, KA',
            updated_at: data.current.time,
          }));
        }
      }
    } catch (err) {
      console.warn('Open-Meteo live weather unavailable:', err);
    }
  }, []);

  // Request real live browser GPS location
  const locateMe = useCallback(() => {
    if (!navigator.geolocation) {
      setGeoStatus({
        type: 'error',
        message: 'Geolocation is not supported by your browser.',
      });
      return;
    }

    setLocating(true);
    setGeoStatus({ type: 'info', message: 'Acquiring high-accuracy live GPS position...' });

    navigator.geolocation.getCurrentPosition(
      (pos) => {
        const coords = { lat: pos.coords.latitude, lng: pos.coords.longitude };
        setUserLocation(coords);
        setMapCenter([coords.lat, coords.lng]);
        setMapZoom(14);
        setGeoStatus({ type: '', message: '' });
        setLocating(false);
        fetchNearestShelters(coords.lat, coords.lng);
        fetchCurrentWeather(coords.lat, coords.lng);
        refreshMapData(coords.lat, coords.lng);
      },
      (err) => {
        setLocating(false);
        setGeoStatus({
          type: 'error',
          message: formatGeoError(err),
        });
      },
      GEOLOCATION_OPTIONS
    );
  }, [fetchNearestShelters, fetchCurrentWeather]);

  // Immediately locate user when opening CitizenDashboard
  useEffect(() => {
    locateMe();
  }, [locateMe]);

  const refreshMapData = useCallback(async (latOverride = null, lngOverride = null) => {
    setRefreshing(true);
    try {
      const targetLat = latOverride ?? userLocation?.lat ?? 12.9716;
      const targetLng = lngOverride ?? userLocation?.lng ?? 77.5946;
      const res = await fetch(`/api/v1/map/state?lat=${targetLat}&lng=${targetLng}`);
      if (res.ok) {
        const data = await res.json();
        setMapState(data);

        const backendStatus = data.user_zone_status;
        const localMatched = findActiveDemoZone(targetLat, targetLng, data.flood_zones || []);
        const isAlert = backendStatus
          ? backendStatus.status === 'ALERT'
          : Boolean(localMatched);

        if (backendStatus) {
          setUserZoneStatus(backendStatus);
        } else if (localMatched) {
          setUserZoneStatus({
            zone_id: localMatched.id,
            zone_name: localMatched.name,
            zone_color: localMatched.zone_color,
            status: 'ALERT',
          });
        } else {
          setUserZoneStatus({
            zone_id: null,
            zone_name: 'Safe Area',
            zone_color: 'GREEN',
            status: 'SAFE',
          });
        }

        if (isAlert) {
          const activeZoneId = backendStatus?.zone_id || localMatched?.id;
          const matchingZone =
            (data.flood_zones || []).find((z) => String(z.id) === String(activeZoneId)) ||
            localMatched;

          if (matchingZone) {
            setAiForecast({
              zone_color: matchingZone.zone_color || 'YELLOW',
              zone_name: matchingZone.name,
              predicted_rainfall_mmh: matchingZone.predicted_rainfall_mmh ?? matchingZone.rainfall_mmh ?? 0,
              flood_probability: matchingZone.flood_probability ?? 0,
              prediction_horizon_mins: matchingZone.prediction_horizon_mins ?? 60,
            });
          } else {
            setAiForecast(null);
          }

          if (data.recent_alerts && data.recent_alerts.length > 0) {
            setLiveDispatchAlert(data.recent_alerts[0]);
          } else {
            setLiveDispatchAlert(null);
          }
        } else {
          // Citizen is in a GREEN / SAFE area — suppress RED/ORANGE/YELLOW alerts completely
          setAiForecast(null);
          setLiveDispatchAlert(null);
        }
      }
    } catch (err) {
      console.warn('Map state load failed:', err);
    } finally {
      setRefreshing(false);
    }
  }, [userLocation?.lat, userLocation?.lng]);

  useEffect(() => {
    const lookupLat = userLocation?.lat ?? 12.9716;
    const lookupLng = userLocation?.lng ?? 77.5946;
    refreshMapData(lookupLat, lookupLng);
    fetchNearestShelters(lookupLat, lookupLng);
    fetchCurrentWeather(lookupLat, lookupLng);
  }, [refreshMapData, fetchNearestShelters, fetchCurrentWeather, userLocation?.lat, userLocation?.lng]);

  // Real-time WebSocket Subscriptions (strictly geofenced to user's active hazard zone)
  useEffect(() => {
    const unsubPrediction = subscribe('WEATHER_PREDICTION_UPDATED', () => {
      refreshMapData();
    });

    const unsubDispatch = subscribe('ZONE_ALERT_DISPATCHED', (data) => {
      const currentZoneId = userZoneStatus?.zone_id;
      const inActiveAlertZone = userZoneStatus?.status === 'ALERT' && userZoneStatus?.zone_color !== 'GREEN';
      if (inActiveAlertZone && currentZoneId && String(currentZoneId) === String(data.zone_id)) {
        setLiveDispatchAlert(data);
        refreshMapData();
      }
    });

    return () => {
      unsubPrediction();
      unsubDispatch();
    };
  }, [subscribe, refreshMapData, userZoneStatus?.zone_id, userZoneStatus?.status, userZoneStatus?.zone_color]);

  // Merge OPEN nearest shelters with any FULL shelters from mapState for complete visibility
  const combinedShelters = useMemo(() => {
    const openIds = new Set(nearestShelters.map((s) => s.id));
    const fullShelters = (mapState.shelters || []).filter((s) => !openIds.has(s.id));
    return [...nearestShelters, ...fullShelters];
  }, [nearestShelters, mapState.shelters]);

  const nearestOpenShelter = useMemo(() => {
    return (
      combinedShelters.find((s) => s.status === 'OPEN' && s.capacity_available > 0) ||
      combinedShelters[0] ||
      null
    );
  }, [combinedShelters]);

  const activeShelter = useMemo(() => {
    if (!combinedShelters.length) return null;
    if (selectedShelterId) {
      const found = combinedShelters.find((s) => s.id === selectedShelterId);
      if (found) return found;
    }
    return nearestOpenShelter;
  }, [combinedShelters, selectedShelterId, nearestOpenShelter]);

  // Compute navigation route to activeShelter whenever map view is open
  const computeRouteToShelter = useCallback(
    async (shelter) => {
      if (!shelter || shelter.lat == null || shelter.lng == null) {
        setRouteInfo(null);
        return;
      }
      const origin = userLocation || { lat: 12.9716, lng: 77.5946 };
      setRoutingLoading(true);

      try {
        const osrmUrl =
          `https://router.project-osrm.org/route/v1/driving/` +
          `${origin.lng},${origin.lat};${shelter.lng},${shelter.lat}` +
          `?overview=full&geometries=geojson&steps=true`;
        const res = await fetch(osrmUrl);
        if (res.ok) {
          const data = await res.json();
          const route = data?.routes?.[0];
          if (route?.geometry?.coordinates?.length >= 2) {
            const latLngCoords = route.geometry.coordinates.map(([lng, lat]) => [lat, lng]);
            const steps = (route.legs?.[0]?.steps || []).map((step) => ({
              instruction: formatManeuver(step),
              distance_meters: step.distance,
            }));
            setRouteInfo({
              coordinates: latLngCoords,
              distance_meters: route.distance,
              duration_seconds: route.duration,
              steps,
              isFallback: false,
              destinationName: shelter.name,
              origin,
              destination: { lat: shelter.lat, lng: shelter.lng },
            });
            setRoutingLoading(false);
            return;
          }
        }
      } catch (err) {
        console.warn('OSRM routing failed, using direct geodesic path:', err);
      }

      const directMeters =
        shelter.distance_meters ??
        haversineMeters(origin.lat, origin.lng, shelter.lat, shelter.lng);
      setRouteInfo({
        coordinates: [
          [origin.lat, origin.lng],
          [shelter.lat, shelter.lng],
        ],
        distance_meters: directMeters,
        duration_seconds: (directMeters / 1000 / 25) * 3600,
        steps: [
          {
            instruction: `Proceed directly toward ${shelter.name}`,
            distance_meters: directMeters,
          },
          {
            instruction: 'Arrive at relief shelter',
            distance_meters: 0,
          },
        ],
        isFallback: true,
        destinationName: shelter.name,
        origin,
        destination: { lat: shelter.lat, lng: shelter.lng },
      });
      setRoutingLoading(false);
    },
    [userLocation]
  );

  useEffect(() => {
    if (activeView === 'map' && activeShelter) {
      computeRouteToShelter(activeShelter);
    }
  }, [activeView, activeShelter, computeRouteToShelter]);

  const handleOpenNearbyShelter = () => {
    if (nearestOpenShelter) {
      setSelectedShelterId(nearestOpenShelter.id);
    }
    setHighlightedZoneColor(null);
    setActiveView('map');
  };

  const handleToggleZoneColor = (color) => {
    setHighlightedZoneColor((prev) => (prev === color ? null : color));
  };

  const handleTriggerSos = useCallback(async () => {
    if (sosSending) return;
    setSosSending(true);
    setSosStatus(null);

    let coords = userLocation;
    if (!coords && user?.home_lat != null && user?.home_lng != null) {
      coords = { lat: Number(user.home_lat), lng: Number(user.home_lng) };
    }
    if (!coords && navigator.geolocation) {
      coords = await new Promise((resolve) => {
        navigator.geolocation.getCurrentPosition(
          (pos) => {
            const c = { lat: pos.coords.latitude, lng: pos.coords.longitude };
            setUserLocation(c);
            resolve(c);
          },
          () => resolve(null),
          { enableHighAccuracy: true, timeout: 4000, maximumAge: 10000 }
        );
      });
    }

    try {
      const headers = { 'Content-Type': 'application/json' };
      if (token) headers.Authorization = `Bearer ${token}`;

      const res = await fetch('/api/v1/sos', {
        method: 'POST',
        headers,
        body: JSON.stringify({
          lat: coords?.lat ?? null,
          lng: coords?.lng ?? null,
          contact: user?.contact || 'Public Visitor',
          nearest_shelter_name: nearestOpenShelter?.name || null,
          nearest_zone_name: aiForecast?.zone_name || null,
          nearest_zone_color: aiForecast?.zone_color || null,
          note: 'Emergency SOS triggered from Citizen Portal first page',
        }),
      });

      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.detail || 'Failed to send SOS alert.');
      }

      const locText =
        data.lat != null && data.lng != null
          ? `(${data.lat.toFixed(4)}, ${data.lng.toFixed(4)})`
          : '(location unavailable)';
      setSosStatus({
        type: 'success',
        message: `SOS sent to Admin Command Center! Location ${locText} and your details have been dispatched.`,
      });
    } catch (err) {
      setSosStatus({
        type: 'error',
        message: err.message || 'Unable to send SOS right now. Call 1070 or 112 immediately.',
      });
    } finally {
      setSosSending(false);
    }
  }, [sosSending, userLocation, user, token, nearestOpenShelter, aiForecast]);

  // Only Admin-Approved SOS / Alerted Zones are shown to Citizens
  const approvedZones = useMemo(() => {
    const approvedIds = new Set(
      (mapState.recent_alerts || []).map((a) => String(a.zone_id))
    );
    if (liveDispatchAlert?.zone_id) {
      approvedIds.add(String(liveDispatchAlert.zone_id));
    }
    return (mapState.flood_zones || []).filter(
      (z) => Boolean(z.alert_sent_at) || approvedIds.has(String(z.id))
    );
  }, [mapState.flood_zones, mapState.recent_alerts, liveDispatchAlert]);

  // Weather & Approved Zone summary metrics for the Overview page
  const weatherSummary = useMemo(() => {
    const allZones = mapState.flood_zones || [];
    const counts = { RED: 0, ORANGE: 0, YELLOW: 0, GREEN: 0 };
    let peakRain = 0;
    let totalRain = 0;

    allZones.forEach((z) => {
      const obs = Number(z.rainfall_mmh ?? 0);
      if (obs > peakRain) peakRain = obs;
      totalRain += obs;
    });

    approvedZones.forEach((z) => {
      const c = z.zone_color || 'GREEN';
      if (counts[c] !== undefined) counts[c] += 1;
    });

    const avgRain = allZones.length > 0 ? totalRain / allZones.length : 0;
    return { counts, peakRain, avgRain, totalZones: approvedZones.length };
  }, [mapState.flood_zones, approvedZones]);

  // Detect if user's current coordinate falls inside an active RED/ORANGE/YELLOW demo flood zone
  const activeUserZone = useMemo(() => {
    const lat = userLocation?.lat ?? 12.9716;
    const lng = userLocation?.lng ?? 77.5946;
    return findActiveDemoZone(lat, lng, mapState.flood_zones);
  }, [userLocation?.lat, userLocation?.lng, mapState.flood_zones]);

  const isInHazardZone =
    userZoneStatus?.status === 'ALERT' || Boolean(activeUserZone);

  const weatherCardGradient = useMemo(() => {
    if (activeUserZone?.zone_color === 'RED') {
      return 'linear-gradient(165deg, #991b1b 0%, #7f1d1d 48%, #2a1019 100%)';
    }
    if (activeUserZone?.zone_color === 'ORANGE') {
      return 'linear-gradient(165deg, #b45309 0%, #7c2d12 48%, #271510 100%)';
    }
    if (activeUserZone?.zone_color === 'YELLOW') {
      return 'linear-gradient(165deg, #854d0e 0%, #4b3818 48%, #1c242b 100%)';
    }
    return 'linear-gradient(165deg, #2b6777 0%, #1d4e5f 48%, #132f3d 100%)';
  }, [activeUserZone?.zone_color]);

  const displayPrecipMmh = activeUserZone
    ? Number(activeUserZone.rainfall_mmh ?? 0)
    : Number(currentWeather?.precipitation_mm ?? 0);

  const currentBanner = ZONE_BANNER_STYLES[aiForecast?.zone_color || 'GREEN'] || ZONE_BANNER_STYLES.GREEN;
  const probPct = Math.round((aiForecast?.flood_probability || 0) * 100);
  const recentAlerts = isInHazardZone ? mapState.recent_alerts || [] : [];

  const googleMapsDirUrl = routeInfo
    ? `https://www.google.com/maps/dir/?api=1&origin=${routeInfo.origin.lat},${routeInfo.origin.lng}&destination=${routeInfo.destination.lat},${routeInfo.destination.lng}&travelmode=driving`
    : activeShelter
    ? `https://www.google.com/maps/dir/?api=1&destination=${activeShelter.lat},${activeShelter.lng}&travelmode=driving`
    : '#';

  return (
    <div
      className="flex flex-col h-screen w-screen overflow-hidden bg-slate-50 text-foreground"
      style={{ fontFamily: "'Plus Jakarta Sans', sans-serif" }}
    >
      {/* ==================================================================== */}
      {/* 1. REAL-TIME ADMIN ZONE ALERT DISPATCH BANNER (GEOFENCED ONLY)       */}
      {/* ==================================================================== */}
      {liveDispatchAlert && isInHazardZone && (
        <section
          className={`px-4 py-2 border-b flex items-center justify-between gap-3 text-xs z-30 ${
            (ZONE_BANNER_STYLES[liveDispatchAlert.zone_color] || ZONE_BANNER_STYLES.YELLOW).card
          }`}
        >
          <div className="flex items-center gap-2.5 overflow-hidden">
            <AlertTriangle className="w-4 h-4 flex-shrink-0 animate-bounce" />
            <div className="truncate sm:whitespace-normal">
              <span className="font-black uppercase tracking-wider mr-2">
                [{liveDispatchAlert.zone_color} ADMIN DISPATCH]
              </span>
              <span className="font-semibold">{liveDispatchAlert.message_template}</span>
              {liveDispatchAlert.dispatched_at && (
                <span className="ml-2 text-[10px] opacity-75 font-mono inline-flex items-center gap-1">
                  <Clock className="w-3 h-3" />
                  {new Date(liveDispatchAlert.dispatched_at).toLocaleTimeString()}
                </span>
              )}
            </div>
          </div>

          <button
            type="button"
            onClick={() => setLiveDispatchAlert(null)}
            className="p-1 rounded-lg hover:bg-black/10 transition-colors flex-shrink-0"
            aria-label="Dismiss alert banner"
          >
            <X className="w-4 h-4" />
          </button>
        </section>
      )}

      {/* ==================================================================== */}
      {/* 2. CITIZEN HEADER + LOCATE ME + HELPLINES + VIEW NAVIGATION          */}
      {/* ==================================================================== */}
      <header className="bg-white border-b border-slate-200 px-4 py-2.5 flex items-center justify-between gap-2 z-20 shadow-sm">
        <div className="flex items-center gap-3">
          {activeView === 'map' && (
            <button
              type="button"
              onClick={() => setActiveView('overview')}
              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-800 text-xs font-bold transition-colors"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">Weather &amp; AI</span>
            </button>
          )}
          <div className="w-8 h-8 rounded-lg bg-blue-600 flex items-center justify-center text-white font-black text-base shadow-sm">
            R
          </div>
          <div>
            <h1 className="text-sm font-black text-slate-900 leading-none">RESILIO Citizen Portal</h1>
            <p className="text-[10px] font-semibold text-slate-600 mt-0.5">
              {isCitizen ? (
                <span className="text-emerald-700 font-bold">OTP Verified: {user?.contact}</span>
              ) : (
                <span className="text-blue-700 font-bold">Public Live Weather &amp; Shelters</span>
              )}
            </p>
          </div>
        </div>

        {/* Live Status + Locate Me + Persistent Helpline Actions + Auth Controls */}
        <div className="flex items-center gap-2">
          <div className="hidden md:flex items-center gap-1.5 bg-slate-100 text-slate-700 px-2.5 py-1 rounded-full text-[11px] font-semibold">
            {isConnected ? (
              <>
                <Wifi className="w-3.5 h-3.5 text-emerald-600" />
                <span>Live</span>
              </>
            ) : (
              <>
                <WifiOff className="w-3.5 h-3.5 text-amber-600" />
                <span>Reconnecting</span>
              </>
            )}
          </div>

          <button
            type="button"
            onClick={locateMe}
            disabled={locating}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-blue-50 hover:bg-blue-100 border border-blue-200 text-blue-700 text-xs font-bold shadow-sm transition-colors disabled:opacity-60"
          >
            <LocateFixed className={`w-3.5 h-3.5 ${locating ? 'animate-spin' : ''}`} />
            <span>{locating ? 'Locating...' : 'Locate Me'}</span>
          </button>

          <a
            href="tel:1070"
            className="hidden sm:inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-red-600 hover:bg-red-700 text-white text-xs font-black shadow-sm transition-colors"
          >
            <PhoneCall className="w-3.5 h-3.5" />
            <span>Helpline (1070)</span>
          </a>

          <a
            href="tel:112"
            className="hidden lg:inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-900 hover:bg-slate-800 text-white text-xs font-bold shadow-sm transition-colors"
          >
            <PhoneCall className="w-3.5 h-3.5 text-red-400" />
            <span>Emergency (112)</span>
          </a>

          <button
            type="button"
            onClick={() => {
              refreshMapData();
              const lat = userLocation?.lat ?? 12.9716;
              const lng = userLocation?.lng ?? 77.5946;
              fetchNearestShelters(lat, lng);
              fetchCurrentWeather(lat, lng);
            }}
            className="p-1.5 rounded-lg border border-slate-200 text-slate-600 hover:bg-slate-100 transition-colors"
            title="Refresh telemetry"
          >
            <RefreshCw className={`w-4 h-4 ${refreshing ? 'animate-spin' : ''}`} />
          </button>

          {isCitizen ? (
            <button
              type="button"
              onClick={logout}
              className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-bold text-slate-700 hover:text-slate-900 bg-slate-100 hover:bg-slate-200 rounded-lg transition-colors"
            >
              <LogOut className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">Sign Out</span>
            </button>
          ) : (
            <button
              type="button"
              onClick={exitPublicPortal}
              className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-bold text-white bg-blue-600 hover:bg-blue-700 rounded-lg shadow-sm transition-colors"
            >
              <LogIn className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">OTP Alert Sign-In</span>
            </button>
          )}
        </div>
      </header>

      {/* Geolocation Status / Error Banner */}
      {geoStatus.message && (
        <div
          className={`px-4 py-2 border-b text-xs flex items-center justify-between gap-2 z-20 ${
            geoStatus.type === 'error'
              ? 'bg-amber-50 border-amber-200 text-amber-900'
              : 'bg-blue-50 border-blue-200 text-blue-900'
          }`}
        >
          <div className="flex items-center gap-2 font-medium">
            {geoStatus.type === 'error' ? (
              <AlertTriangle className="w-4 h-4 text-amber-600 flex-shrink-0" />
            ) : (
              <LocateFixed className="w-4 h-4 text-blue-600 animate-spin flex-shrink-0" />
            )}
            <span>{geoStatus.message}</span>
          </div>
          {geoStatus.type === 'error' && (
            <button
              type="button"
              onClick={() => setGeoStatus({ type: '', message: '' })}
              className="p-1 rounded hover:bg-black/10"
              aria-label="Dismiss location message"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          )}
        </div>
      )}

      {/* ==================================================================== */}
      {/* 3A. OVERVIEW PAGE: CURRENT WEATHER & ADMIN AI PREDICTIONS SIDE BY SIDE */}
      {/* ==================================================================== */}
      {activeView === 'overview' ? (
        <main className="flex-1 overflow-y-auto p-4 md:p-6 lg:p-8">
          <div className="max-w-6xl mx-auto space-y-6">
            {/* Side-by-Side Cards: Current Weather | AI Predictions Approved by Admin */}
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-5 items-stretch">
              {/* LEFT CARD: DEEP TEAL-BLUE ATMOSPHERIC WEATHER CARD */}
              <section
                className="rounded-[24px] overflow-hidden text-white flex flex-col justify-between shadow-xl border border-white/15"
                style={{
                  background: weatherCardGradient,
                  boxShadow: '0 20px 45px -15px rgba(19, 47, 61, 0.55), inset 0 1px 1px rgba(255, 255, 255, 0.28)',
                }}
              >
                <div className="p-6 space-y-5">
                  {/* Centered Hero Header */}
                  <div className="text-center space-y-1">
                    <p className="text-xs font-medium tracking-wide text-[#a8d5e2]">
                      {formatHeroDate()}
                    </p>
                    <h2
                      className="text-xl font-bold tracking-tight text-white flex items-center justify-center gap-1.5"
                      style={{ fontFamily: "'Outfit', sans-serif" }}
                    >
                      <MapPin className="w-4 h-4 text-[#a8d5e2] flex-shrink-0" />
                      <span>{currentWeather?.locationName || 'Bengaluru, KA'}</span>
                    </h2>
                    <div className="pt-1 flex items-center justify-center gap-2 flex-wrap">
                      {activeUserZone ? (
                        <span className="px-2.5 py-0.5 rounded-full bg-white/15 border border-white/30 text-[10px] font-bold uppercase tracking-wider text-white">
                          {activeUserZone.zone_color} ZONE &bull; {activeUserZone.name.split('(')[0].trim()}
                        </span>
                      ) : (
                        <span className="px-2.5 py-0.5 rounded-full bg-white/10 border border-white/20 text-[10px] font-semibold tracking-wider text-[#a8d5e2]">
                          {userLocation ? 'GPS Synced • Open-Meteo Live' : 'Open-Meteo Live'}
                        </span>
                      )}
                    </div>
                  </div>

                  {/* Centered Glowing Vector Weather Illustration */}
                  <div className="flex justify-center py-1">
                    <WeatherIllustration
                      code={currentWeather?.weather_code}
                      isDay={currentWeather?.is_day ?? 1}
                    />
                  </div>

                  {/* Centered Condition & Oversized Temperature */}
                  <div className="text-center space-y-1">
                    <p className="text-sm font-medium text-[#a8d5e2]">
                      {currentWeather?.condition || 'Fetching Live Weather...'}
                    </p>
                    <div
                      className="text-[68px] leading-none font-semibold tracking-tight text-white"
                      style={{ fontFamily: "'Outfit', sans-serif" }}
                    >
                      {currentWeather?.temperature_c != null
                        ? `${Math.round(currentWeather.temperature_c)}°`
                        : '--°'}
                    </div>
                    <p className="text-[11px] font-medium text-[#a8d5e2]/90 pt-1">
                      {currentWeather?.apparent_c != null
                        ? `Feels like ${Math.round(currentWeather.apparent_c)}°`
                        : 'Live ambient reading'}
                      {currentWeather?.high_c != null && currentWeather?.low_c != null && (
                        <span className="ml-2">
                          &bull; H: {Math.round(currentWeather.high_c)}&deg; L:{' '}
                          {Math.round(currentWeather.low_c)}&deg;
                        </span>
                      )}
                    </p>
                  </div>

                  {/* 6-Day Daily Forecast Strip */}
                  {currentWeather?.daily?.length > 0 && (
                    <div className="grid grid-cols-6 gap-1.5 pt-2 pb-1 border-y border-white/15">
                      {currentWeather.daily.map((day) => (
                        <div
                          key={day.date}
                          className="py-2 px-1 rounded-xl bg-white/5 hover:bg-white/10 transition-colors flex flex-col items-center gap-1 text-center"
                        >
                          <span className="text-[11px] font-semibold text-[#a8d5e2]">
                            {day.dayLabel}
                          </span>
                          <HourlyWeatherIcon code={day.code} className="w-4 h-4 text-white" />
                          <span className="text-[11px] font-bold text-white whitespace-nowrap">
                            {day.max != null ? Math.round(day.max) : '--'}&deg;{' '}
                            <span className="text-white/60 font-normal">
                              / {day.min != null ? Math.round(day.min) : '--'}&deg;
                            </span>
                          </span>
                        </div>
                      ))}
                    </div>
                  )}

                  {/* Paired Atmospheric Metric Rows */}
                  <div className="grid grid-cols-2 gap-x-5 gap-y-2 text-xs pt-1">
                    <div className="flex items-center justify-between py-1.5 border-b border-white/10">
                      <span className="text-[#a8d5e2] font-medium">Wind</span>
                      <span className="font-bold text-white">
                        {currentWeather?.wind_kmh != null
                          ? `${Math.round(currentWeather.wind_kmh)} km/h`
                          : '--'}
                      </span>
                    </div>
                    <div className="flex items-center justify-between py-1.5 border-b border-white/10">
                      <span className="text-[#a8d5e2] font-medium">Humidity</span>
                      <span className="font-bold text-white">
                        {currentWeather?.humidity_pct != null
                          ? `${Math.round(currentWeather.humidity_pct)}%`
                          : '--'}
                      </span>
                    </div>
                    <div className="flex items-center justify-between py-1.5 border-b border-white/10">
                      <span className="text-[#a8d5e2] font-medium">Atm Pressure</span>
                      <span className="font-bold text-white">
                        {currentWeather?.pressure_hpa != null
                          ? `${Math.round(currentWeather.pressure_hpa)} hPa`
                          : '--'}
                      </span>
                    </div>
                    <div className="flex items-center justify-between py-1.5 border-b border-white/10">
                      <span className="text-[#a8d5e2] font-medium">Precipitation</span>
                      <span className="font-bold text-white">
                        {displayPrecipMmh.toFixed(1)} mm/h
                      </span>
                    </div>
                    <div className="flex items-center justify-between py-1.5">
                      <span className="text-[#a8d5e2] font-medium">Sunrise</span>
                      <span className="font-bold text-white">
                        {formatTimeShort(currentWeather?.sunrise)}
                      </span>
                    </div>
                    <div className="flex items-center justify-between py-1.5">
                      <span className="text-[#a8d5e2] font-medium">Sunset</span>
                      <span className="font-bold text-white">
                        {formatTimeShort(currentWeather?.sunset)}
                      </span>
                    </div>
                  </div>

                  {/* 4-Slot Hourly Forecast Strip */}
                  {currentWeather?.hourly?.length > 0 && (
                    <div className="space-y-2 pt-1">
                      <p className="text-[11px] font-semibold uppercase tracking-wider text-[#a8d5e2]">
                        Hourly
                      </p>
                      <div className="grid grid-cols-4 gap-2">
                        {currentWeather.hourly.map((hr) => (
                          <div
                            key={hr.time}
                            className="py-2 px-2 rounded-xl bg-white/10 border border-white/15 flex flex-col items-center gap-1 text-center"
                          >
                            <span className="text-[10px] font-bold text-[#a8d5e2]">{hr.label}</span>
                            <HourlyWeatherIcon code={hr.code} className="w-4 h-4" />
                            <span className="text-xs font-bold text-white">
                              {hr.temp != null ? `${Math.round(hr.temp)}°` : '--'}
                            </span>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}
                </div>

                {/* OTP Alert Subscription Strip */}
                <div className="px-5 py-3 bg-black/20 border-t border-white/10">
                  {isCitizen ? (
                    <div className="flex items-center gap-2 text-xs text-[#a8d5e2] font-semibold">
                      <ShieldCheck className="w-4 h-4 text-emerald-300 flex-shrink-0" />
                      <span className="truncate">
                        Subscribed to SMS &amp; Email Zone Alerts ({user?.contact})
                      </span>
                    </div>
                  ) : (
                    <div className="flex items-center justify-between gap-3 text-xs">
                      <div className="flex items-center gap-2 text-[#a8d5e2] font-medium">
                        <BellRing className="w-4 h-4 text-sky-200 flex-shrink-0" />
                        <span>Sign in with OTP for instant 2km zone alerts.</span>
                      </div>
                      <button
                        type="button"
                        onClick={exitPublicPortal}
                        className="px-3 py-1 rounded-lg bg-white/20 hover:bg-white/30 text-white font-bold flex-shrink-0 transition-colors"
                      >
                        Verify OTP
                      </button>
                    </div>
                  )}
                </div>
              </section>

              {/* RIGHT CARD: GEOFENCED ADMIN-APPROVED ADVISORIES */}
              <section className="bg-white rounded-[24px] border border-slate-200 shadow-sm p-6 flex flex-col justify-between gap-4">
                <div className="space-y-4">
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2.5">
                      <div
                        className={`w-10 h-10 rounded-xl flex items-center justify-center ${
                          isInHazardZone
                            ? `${currentBanner.bg} ${currentBanner.text}`
                            : 'bg-emerald-600 text-white'
                        }`}
                      >
                        {isInHazardZone ? (
                          <AlertTriangle className="w-5 h-5" />
                        ) : (
                          <ShieldCheck className="w-5 h-5" />
                        )}
                      </div>
                      <div>
                        <h2
                          className="text-base font-bold text-slate-900"
                          style={{ fontFamily: "'Outfit', sans-serif" }}
                        >
                          Admin-Approved Advisories
                        </h2>
                        <p className="text-[11px] text-slate-500 font-medium">
                          PostGIS-geofenced to your live GPS position
                        </p>
                      </div>
                    </div>
                    <span
                      className={`px-2.5 py-1 rounded-full font-bold uppercase text-[10px] border ${
                        isInHazardZone
                          ? `${currentBanner.bg} ${currentBanner.text}`
                          : 'bg-emerald-600 text-white border-emerald-700'
                      }`}
                    >
                      {isInHazardZone && aiForecast ? aiForecast.zone_color : 'SAFE • GREEN'}
                    </span>
                  </div>

                  {/* Strict Geofenced Advisory Body */}
                  {isInHazardZone && aiForecast ? (
                    <>
                      <div className={`p-4 rounded-xl border space-y-2 ${currentBanner.card}`}>
                        <div className="flex items-center justify-between gap-2 flex-wrap">
                          <span className="font-bold text-sm">{aiForecast.zone_name}</span>
                          <span className="font-mono text-xs font-bold">
                            {aiForecast.predicted_rainfall_mmh} mm/h &bull; {probPct}% risk in{' '}
                            {aiForecast.prediction_horizon_mins}m
                          </span>
                        </div>
                        <p className="text-xs font-medium leading-relaxed">{currentBanner.advisory}</p>
                      </div>

                      <div className="space-y-2">
                        {recentAlerts.length > 0 ? (
                          <div className="space-y-2 max-h-60 overflow-y-auto pr-1">
                            {recentAlerts.map((alert) => {
                              const style = ZONE_BANNER_STYLES[alert.zone_color] || ZONE_BANNER_STYLES.YELLOW;
                              return (
                                <div
                                  key={alert.id}
                                  className="p-3 rounded-xl border border-slate-200 bg-slate-50 space-y-1"
                                >
                                  <div className="flex items-center justify-between gap-2">
                                    <span
                                      className={`px-2 py-0.5 rounded text-[10px] font-bold uppercase ${style.bg} ${style.text}`}
                                    >
                                      {alert.zone_color} &bull; {alert.zone_name || 'Flood Zone'}
                                    </span>
                                    {alert.dispatched_at && (
                                      <span className="text-[10px] font-mono text-slate-500">
                                        {new Date(alert.dispatched_at).toLocaleTimeString()}
                                      </span>
                                    )}
                                  </div>
                                  <p className="text-xs text-slate-700 font-medium">
                                    {alert.message_template}
                                  </p>
                                </div>
                              );
                            })}
                          </div>
                        ) : (
                          <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200 text-xs text-slate-600">
                            You are inside <strong>{aiForecast.zone_name}</strong>. Follow local
                            advisories and review nearby shelter routes below.
                          </div>
                        )}
                      </div>
                    </>
                  ) : (
                    <div className="space-y-3">
                      <div className="p-4 rounded-2xl border border-emerald-200 bg-emerald-50 text-emerald-950 space-y-1.5">
                        <div className="flex items-center gap-2 font-bold text-sm text-emerald-900">
                          <CheckCircle2 className="w-4 h-4 text-emerald-600 flex-shrink-0" />
                          <span>All Clear — Your Area is Safe (Green Zone)</span>
                        </div>
                        <p className="text-xs leading-relaxed text-emerald-800">
                          No active RED, ORANGE, or YELLOW flood warnings apply to your current GPS
                          location ({userZoneStatus?.zone_name || 'Safe Area'}).
                        </p>
                      </div>

                      <div className="p-4 rounded-2xl border border-slate-200 bg-slate-50 space-y-2 text-xs text-slate-700">
                        <p className="font-bold text-slate-900">Standard Preparedness Tips</p>
                        <ul className="space-y-1.5 list-disc list-inside text-slate-600">
                          <li>Keep local storm drains clear and monitor hourly rain updates.</li>
                          <li>Save emergency helplines <strong>1070</strong> / <strong>112</strong> for rapid access.</li>
                          <li>Use <strong>Near By Shelter</strong> below to preview evacuation routes anytime.</li>
                        </ul>
                      </div>
                    </div>
                  )}
                </div>
              </section>
            </div>

            {/* BELOW: NEARBY SHELTER PRIMARY ACTION BUTTON */}
            <div className="bg-white rounded-2xl border border-slate-200 shadow-sm p-5 flex flex-col sm:flex-row items-center justify-between gap-4">
              <div className="flex items-center gap-3.5">
                <div className="w-12 h-12 rounded-2xl bg-blue-600 text-white flex items-center justify-center shadow-md shadow-blue-600/20 flex-shrink-0">
                  <Building2 className="w-6 h-6" />
                </div>
                <div>
                  <h3 className="text-base font-black text-slate-900">
                    Evacuation &amp; Relief Shelter Navigation
                  </h3>
                  <p className="text-xs text-slate-600 mt-0.5">
                    {nearestOpenShelter ? (
                      <>
                        Nearest open shelter:{' '}
                        <strong className="text-slate-900">{nearestOpenShelter.name}</strong>
                        {nearestOpenShelter.distance_meters != null && (
                          <span className="ml-1.5 font-mono font-bold text-blue-700">
                            ({formatDistance(nearestOpenShelter.distance_meters)})
                          </span>
                        )}
                      </>
                    ) : (
                      'View live flood zones, nearest open relief shelters, and turn-by-turn evacuation route.'
                    )}
                  </p>
                </div>
              </div>

              <button
                type="button"
                onClick={handleOpenNearbyShelter}
                className="w-full sm:w-auto px-6 py-3.5 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-sm font-black shadow-lg shadow-blue-600/25 flex items-center justify-center gap-2 transition-all cursor-pointer"
              >
                <Navigation className="w-4 h-4" />
                <span>Near By Shelter</span>
              </button>
            </div>

            {sosStatus && (
              <div
                className={`p-4 rounded-2xl border flex items-center justify-between gap-3 text-xs font-semibold shadow-sm ${
                  sosStatus.type === 'success'
                    ? 'bg-emerald-50 border-emerald-300 text-emerald-950'
                    : 'bg-red-50 border-red-300 text-red-950'
                }`}
              >
                <div className="flex items-center gap-2">
                  <AlertTriangle
                    className={`w-4 h-4 flex-shrink-0 ${
                      sosStatus.type === 'success' ? 'text-emerald-600' : 'text-red-600'
                    }`}
                  />
                  <span>{sosStatus.message}</span>
                </div>
                <button
                  type="button"
                  onClick={() => setSosStatus(null)}
                  className="p-1 rounded hover:bg-black/10"
                  aria-label="Dismiss SOS status"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            )}
          </div>

          {/* FLOATING BLINKING RED ROUND SOS BUTTON ON FIRST PAGE */}
          <div className="fixed bottom-6 right-6 z-40 flex flex-col items-center gap-1.5">
            <div className="relative flex items-center justify-center">
              <span className="absolute inline-flex h-24 w-24 rounded-full bg-red-500 opacity-60 animate-ping" />
              <button
                type="button"
                onClick={handleTriggerSos}
                disabled={sosSending}
                aria-label="Send Emergency SOS to Admin"
                title="Send Emergency SOS with your live location to Admin"
                className="relative w-20 h-20 rounded-full bg-red-600 hover:bg-red-700 active:scale-95 text-white font-black text-xl tracking-wider border-4 border-white shadow-2xl shadow-red-600/50 flex items-center justify-center animate-pulse transition-transform cursor-pointer disabled:opacity-70"
              >
                {sosSending ? '...' : 'SOS'}
              </button>
            </div>
            <span className="px-2 py-0.5 rounded-full bg-slate-900/85 text-white text-[10px] font-bold shadow">
              Emergency SOS
            </span>
          </div>
        </main>
      ) : (
        /* ==================================================================== */
        /* 3B. MAP & SHELTERS PAGE: ROUTE NAVIGATION + ZONE HIGHLIGHT BUTTONS   */
        /* ==================================================================== */
        <main className="relative flex-1 overflow-hidden flex flex-col md:flex-row">
          {/* Left: Interactive Map + Bottom Zone Highlight Buttons */}
          <div className="relative flex-1 flex flex-col h-[52vh] md:h-full">
            <div className="relative flex-1">
              <FloodMap
                floodZones={approvedZones}
                shelters={mapState.shelters}
                userLocation={userLocation}
                center={mapCenter}
                zoom={mapZoom}
                interactive={true}
                highlightedZoneColor={highlightedZoneColor}
                routePath={routeInfo}
                selectedShelterId={activeShelter?.id}
                onSelectShelter={(shelter) => {
                  setSelectedShelterId(shelter.id);
                  setMapCenter([shelter.lat, shelter.lng]);
                  setMapZoom(15);
                }}
              />

              {/* Floating Locate Me Button on Map */}
              <button
                type="button"
                onClick={locateMe}
                disabled={locating}
                className="absolute top-3 right-3 z-20 bg-white/95 hover:bg-white backdrop-blur-md px-3 py-2 rounded-xl shadow-lg border border-slate-200 text-xs font-bold text-blue-700 flex items-center gap-1.5 transition-all disabled:opacity-60"
              >
                <LocateFixed className={`w-4 h-4 ${locating ? 'animate-spin' : ''}`} />
                <span>Locate Me</span>
              </button>
            </div>

            {/* Bottom Zone Highlight Controls (RED / ORANGE / YELLOW / GREEN) */}
            <div className="bg-white border-t border-slate-200 px-3 py-2.5 flex items-center justify-between gap-2 flex-wrap z-20">
              <div className="flex items-center gap-1.5 flex-wrap">
                <span className="text-[11px] font-bold text-slate-600 mr-1">Highlight Zones:</span>
                {ZONE_TIERS.map((tier) => {
                  const isActive = highlightedZoneColor === tier;
                  const style = ZONE_BANNER_STYLES[tier];
                  return (
                    <button
                      key={tier}
                      type="button"
                      onClick={() => handleToggleZoneColor(tier)}
                      className={`px-3 py-1.5 rounded-lg border text-xs font-black flex items-center gap-1.5 transition-all cursor-pointer ${
                        isActive ? `${style.pill} shadow-sm scale-[1.02]` : style.pillIdle
                      }`}
                    >
                      <span
                        className={`w-2.5 h-2.5 rounded-full ${
                          isActive ? 'bg-white' : style.dot
                        }`}
                      />
                      <span>
                        {tier} ({weatherSummary.counts[tier]})
                      </span>
                    </button>
                  );
                })}
              </div>

              {highlightedZoneColor && (
                <button
                  type="button"
                  onClick={() => setHighlightedZoneColor(null)}
                  className="px-2.5 py-1.5 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-bold transition-colors"
                >
                  Show All Zones
                </button>
              )}
            </div>
          </div>

          {/* Right Sidebar: Nearest Shelter Navigation + Shelters List + Helpline */}
          <aside className="w-full md:w-[420px] bg-white border-t md:border-t-0 md:border-l border-slate-200 p-4 md:p-5 overflow-y-auto flex flex-col justify-between gap-4 z-10 shadow-lg">
            <div className="space-y-4">
              {/* A. ACTIVE SHELTER NAVIGATION CARD */}
              {activeShelter && (
                <div className="p-3.5 rounded-2xl bg-blue-50 border border-blue-200 space-y-2.5">
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <Navigation className="w-4 h-4 text-blue-700 flex-shrink-0" />
                      <div>
                        <p className="text-[10px] font-black uppercase tracking-wider text-blue-700">
                          Navigation to Nearest Shelter
                        </p>
                        <h3 className="text-xs font-black text-slate-900">{activeShelter.name}</h3>
                      </div>
                    </div>
                    {routeInfo && (
                      <div className="text-right flex-shrink-0">
                        <span className="block text-xs font-black text-blue-800">
                          {formatDistance(routeInfo.distance_meters)}
                        </span>
                        <span className="block text-[10px] font-semibold text-blue-700">
                          ~{formatDuration(routeInfo.duration_seconds)}
                        </span>
                      </div>
                    )}
                  </div>

                  {routingLoading ? (
                    <div className="text-[11px] text-blue-800 font-medium flex items-center gap-1.5">
                      <Compass className="w-3.5 h-3.5 animate-spin" />
                      <span>Calculating evacuation route...</span>
                    </div>
                  ) : routeInfo?.steps?.length > 0 ? (
                    <div className="bg-white/90 rounded-xl border border-blue-100 p-2.5 max-h-32 overflow-y-auto space-y-1.5">
                      {routeInfo.steps.map((step, idx) => (
                        <div
                          key={idx}
                          className="flex items-center justify-between gap-2 text-[11px] text-slate-700"
                        >
                          <span className="font-medium">
                            <span className="font-bold text-blue-700 mr-1">{idx + 1}.</span>
                            {step.instruction}
                          </span>
                          {step.distance_meters > 0 && (
                            <span className="font-mono text-[10px] text-slate-500 flex-shrink-0">
                              {formatDistance(step.distance_meters)}
                            </span>
                          )}
                        </div>
                      ))}
                    </div>
                  ) : null}

                  <a
                    href={googleMapsDirUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="w-full py-2 px-3 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold shadow-sm transition-colors flex items-center justify-center gap-1.5"
                  >
                    <ExternalLink className="w-3.5 h-3.5" />
                    <span>Open Turn-by-Turn in Google Maps</span>
                  </a>
                </div>
              )}

              {/* B. NEARBY OPEN & REGIONAL SHELTERS LIST */}
              <div className="space-y-2.5">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <Building2 className="w-4 h-4 text-blue-600" />
                    <h3 className="font-bold text-sm text-slate-900">Nearby Relief Shelters</h3>
                  </div>
                  <span className="text-[11px] font-semibold text-slate-500">Click to Route</span>
                </div>

                <div className="space-y-2.5">
                  {combinedShelters.map((shelter) => {
                    const isOpen = shelter.status === 'OPEN' && shelter.capacity_available > 0;
                    const isSelected = activeShelter?.id === shelter.id;
                    const occupancyPct =
                      shelter.capacity_total > 0
                        ? Math.round((shelter.capacity_used / shelter.capacity_total) * 100)
                        : 0;

                    return (
                      <div
                        key={shelter.id}
                        onClick={() => {
                          setSelectedShelterId(shelter.id);
                          setMapCenter([shelter.lat, shelter.lng]);
                          setMapZoom(15);
                        }}
                        className={`p-3 rounded-xl border transition-all cursor-pointer space-y-1.5 ${
                          isSelected
                            ? 'border-blue-500 bg-blue-50/70 ring-1 ring-blue-300'
                            : 'border-slate-200 hover:border-blue-400 bg-slate-50/70 hover:bg-white'
                        }`}
                      >
                        <div className="flex items-center justify-between gap-2">
                          <h4 className="font-bold text-xs text-slate-900 line-clamp-1">
                            {shelter.name}
                          </h4>
                          <span
                            className={`text-[10px] font-black uppercase px-2 py-0.5 rounded flex-shrink-0 ${
                              isOpen
                                ? 'bg-emerald-100 text-emerald-800'
                                : 'bg-slate-200 text-slate-700'
                            }`}
                          >
                            {shelter.status}
                          </span>
                        </div>

                        <div className="flex items-center justify-between text-[11px] text-slate-600">
                          <span>
                            Beds Available:{' '}
                            <strong className={isOpen ? 'text-emerald-600' : 'text-slate-500'}>
                              {shelter.capacity_available} / {shelter.capacity_total}
                            </strong>
                          </span>

                          {shelter.distance_meters != null && (
                            <span className="text-[10px] font-mono font-bold bg-blue-50 text-blue-700 px-2 py-0.5 rounded">
                              {formatDistance(shelter.distance_meters)}
                            </span>
                          )}
                        </div>

                        <div className="w-full bg-slate-200 rounded-full h-1.5">
                          <div
                            className={`${isOpen ? 'bg-blue-600' : 'bg-slate-400'} h-1.5 rounded-full`}
                            style={{ width: `${occupancyPct}%` }}
                          />
                        </div>
                      </div>
                    );
                  })}

                  {combinedShelters.length === 0 && (
                    <div className="p-4 text-center text-xs text-slate-500 bg-slate-50 rounded-xl border border-slate-200">
                      Loading designated evacuation shelters...
                    </div>
                  )}
                </div>
              </div>
            </div>

            {/* C. PERSISTENT BOTTOM EMERGENCY HELPLINE BAR */}
            <div className="pt-3 border-t border-slate-200 grid grid-cols-2 gap-2">
              <a
                href="tel:1070"
                className="py-2.5 px-3 rounded-xl bg-red-600 hover:bg-red-700 text-white text-xs font-black flex items-center justify-center gap-1.5 shadow-md shadow-red-600/20 transition-colors"
              >
                <PhoneCall className="w-3.5 h-3.5" />
                <span>Helpline 1070</span>
              </a>
              <a
                href="tel:112"
                className="py-2.5 px-3 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs font-bold flex items-center justify-center gap-1.5 shadow-md transition-colors"
              >
                <PhoneCall className="w-3.5 h-3.5 text-red-400" />
                <span>Emergency 112</span>
              </a>
            </div>
          </aside>
        </main>
      )}
    </div>
  );
}
