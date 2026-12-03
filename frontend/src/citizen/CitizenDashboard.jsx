import React, { useState, useEffect, useCallback } from 'react';
import { useAuth } from '../shared/AuthContext';
import { useLiveSocket } from '../shared/useLiveSocket';
import FloodMap from '../shared/FloodMap';
import {
  AlertTriangle,
  BellRing,
  Building2,
  CheckCircle2,
  CloudRain,
  Clock,
  LocateFixed,
  LogIn,
  LogOut,
  MapPin,
  PhoneCall,
  RefreshCw,
  ShieldCheck,
  Wifi,
  WifiOff,
  X,
} from 'lucide-react';

const ZONE_BANNER_STYLES = {
  RED: {
    bg: 'bg-red-600',
    text: 'text-white',
    badge: 'bg-red-950 text-red-100 border-red-800',
    card: 'bg-red-50 border-red-300 text-red-950',
    advisory: 'CRITICAL FLOOD ALERT: High flash-flood probability. Evacuate low-lying areas immediately.',
  },
  ORANGE: {
    bg: 'bg-orange-500',
    text: 'text-white',
    badge: 'bg-orange-950 text-orange-100 border-orange-800',
    card: 'bg-orange-50 border-orange-300 text-orange-950',
    advisory: 'FLOOD WARNING: Heavy cloudburst predicted. Avoid flood-prone roads and prepare to move.',
  },
  YELLOW: {
    bg: 'bg-amber-500',
    text: 'text-slate-950',
    badge: 'bg-amber-950 text-amber-100 border-amber-800',
    card: 'bg-amber-50 border-amber-300 text-amber-950',
    advisory: 'WEATHER WATCH: Moderate-to-heavy rainfall forecast. Monitor local water levels.',
  },
  GREEN: {
    bg: 'bg-emerald-600',
    text: 'text-white',
    badge: 'bg-emerald-950 text-emerald-100 border-emerald-800',
    card: 'bg-emerald-50 border-emerald-200 text-emerald-950',
    advisory: 'NORMAL CONDITIONS: Predicted rainfall within safe drainage capacity.',
  },
};

const COLOR_WEIGHT = { RED: 4, ORANGE: 3, YELLOW: 2, GREEN: 1 };

const GEOLOCATION_OPTIONS = {
  enableHighAccuracy: true,
  timeout: 10000,
  maximumAge: 0,
};

function formatGeoError(err) {
  if (!err) return 'Unable to determine your live GPS location.';
  if (err.code === 1) {
    return 'Location permission denied. Allow browser location access and click "📍 Locate Me" to center the map on your position.';
  }
  if (err.code === 2) {
    return 'GPS position unavailable right now. Click "📍 Locate Me" to retry.';
  }
  if (err.code === 3) {
    return 'GPS lock timed out after 10s. Click "📍 Locate Me" to retry.';
  }
  return err.message || 'Unable to determine live GPS coordinates.';
}

export default function CitizenDashboard() {
  const { user, isCitizen, logout, exitPublicPortal } = useAuth();
  const { isConnected, subscribe } = useLiveSocket();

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

  // Active AI Prediction Summary
  const [aiForecast, setAiForecast] = useState({
    zone_color: 'YELLOW',
    zone_name: 'Hebbal Stormwater Catchment',
    predicted_rainfall_mmh: 48.5,
    flood_probability: 0.46,
    prediction_horizon_mins: 90,
  });

  // Live Admin Zone Alert Broadcast Banner
  const [liveDispatchAlert, setLiveDispatchAlert] = useState(null);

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
  }, [fetchNearestShelters]);

  // Immediately locate user when opening CitizenDashboard
  useEffect(() => {
    locateMe();
  }, [locateMe]);

  const refreshMapData = useCallback(async () => {
    setRefreshing(true);
    try {
      const res = await fetch('/api/v1/map/state');
      if (res.ok) {
        const data = await res.json();
        setMapState(data);

        if (data.flood_zones && data.flood_zones.length > 0) {
          const sorted = [...data.flood_zones].sort(
            (a, b) => (COLOR_WEIGHT[b.zone_color] || 0) - (COLOR_WEIGHT[a.zone_color] || 0)
          );
          const topZone = sorted[0];
          setAiForecast({
            zone_color: topZone.zone_color || 'GREEN',
            zone_name: topZone.name,
            predicted_rainfall_mmh: topZone.predicted_rainfall_mmh ?? topZone.rainfall_mmh ?? 0,
            flood_probability: topZone.flood_probability ?? 0,
            prediction_horizon_mins: topZone.prediction_horizon_mins ?? 60,
          });
        }

        if (data.recent_alerts && data.recent_alerts.length > 0) {
          setLiveDispatchAlert((prev) => prev || data.recent_alerts[0]);
        }
      }
    } catch (err) {
      console.warn('Map state load failed:', err);
    } finally {
      setRefreshing(false);
    }
  }, []);

  useEffect(() => {
    refreshMapData();
    const lookupLat = userLocation?.lat ?? 12.9716;
    const lookupLng = userLocation?.lng ?? 77.5946;
    fetchNearestShelters(lookupLat, lookupLng);
  }, [refreshMapData, fetchNearestShelters, userLocation?.lat, userLocation?.lng]);

  // Real-time WebSocket Subscriptions
  useEffect(() => {
    const unsubPrediction = subscribe('WEATHER_PREDICTION_UPDATED', (data) => {
      setAiForecast({
        zone_color: data.zone_color || 'GREEN',
        zone_name: data.zone_name,
        predicted_rainfall_mmh: data.predicted_rainfall_mmh ?? data.rainfall_mmh ?? 0,
        flood_probability: data.flood_probability ?? 0,
        prediction_horizon_mins: data.prediction_horizon_mins ?? 60,
      });
      refreshMapData();
    });

    const unsubDispatch = subscribe('ZONE_ALERT_DISPATCHED', (data) => {
      setLiveDispatchAlert(data);
      refreshMapData();
    });

    return () => {
      unsubPrediction();
      unsubDispatch();
    };
  }, [subscribe, refreshMapData]);

  const currentBanner = ZONE_BANNER_STYLES[aiForecast.zone_color] || ZONE_BANNER_STYLES.GREEN;
  const probPct = Math.round((aiForecast.flood_probability || 0) * 100);

  // Merge OPEN nearest shelters with any FULL shelters from mapState for complete visibility
  const openIds = new Set(nearestShelters.map((s) => s.id));
  const fullShelters = (mapState.shelters || []).filter((s) => !openIds.has(s.id));
  const combinedShelters = [...nearestShelters, ...fullShelters];

  return (
    <div className="flex flex-col h-screen w-screen overflow-hidden bg-background text-foreground">
      {/* ==================================================================== */}
      {/* 1. LIVE AI WEATHER FORECAST THREAT BANNER */}
      {/* ==================================================================== */}
      <section
        className={`${currentBanner.bg} ${currentBanner.text} px-4 py-2.5 shadow-md flex items-center justify-between text-xs z-30 transition-colors duration-300`}
      >
        <div className="flex items-center gap-2.5 overflow-hidden">
          <CloudRain className="w-5 h-5 flex-shrink-0 animate-pulse" />
          <div className="flex items-center gap-2 flex-wrap truncate">
            <span
              className={`px-2 py-0.5 rounded font-black tracking-wider uppercase text-[10px] border ${currentBanner.badge}`}
            >
              AI FORECAST: {aiForecast.zone_color}
            </span>
            <span className="font-bold truncate">{aiForecast.zone_name}</span>
            <span className="font-mono opacity-95">
              {aiForecast.predicted_rainfall_mmh} mm/h &bull; {probPct}% risk in {aiForecast.prediction_horizon_mins}m
            </span>
            <span className="hidden lg:inline opacity-90 border-l border-current/25 pl-2">
              {currentBanner.advisory}
            </span>
          </div>
        </div>

        <div className="flex items-center gap-2 flex-shrink-0 pl-2">
          <div className="flex items-center gap-1.5 bg-black/20 text-white px-2.5 py-1 rounded-full text-[11px] font-medium backdrop-blur-sm">
            {isConnected ? (
              <>
                <Wifi className="w-3.5 h-3.5 text-emerald-300" />
                <span className="hidden sm:inline">Live Alerts</span>
              </>
            ) : (
              <>
                <WifiOff className="w-3.5 h-3.5 text-amber-300" />
                <span className="hidden sm:inline">Reconnecting</span>
              </>
            )}
          </div>
        </div>
      </section>

      {/* ==================================================================== */}
      {/* 2. REAL-TIME ADMIN ZONE ALERT DISPATCH BANNER (RED / ORANGE / YELLOW) */}
      {/* ==================================================================== */}
      {liveDispatchAlert && (
        <section
          className={`px-4 py-2.5 border-b flex items-center justify-between gap-3 text-xs z-20 ${
            (ZONE_BANNER_STYLES[liveDispatchAlert.zone_color] || ZONE_BANNER_STYLES.YELLOW).card
          }`}
        >
          <div className="flex items-center gap-2.5 overflow-hidden">
            <AlertTriangle className="w-4 h-4 flex-shrink-0 animate-bounce" />
            <div className="truncate sm:whitespace-normal">
              <span className="font-black uppercase tracking-wider mr-2">
                [{liveDispatchAlert.zone_color} DISPATCH]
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
      {/* 3. CITIZEN HEADER + LOCATE ME + PERSISTENT HELPLINE BUTTONS */}
      {/* ==================================================================== */}
      <header className="bg-white border-b border-slate-200 px-4 py-2.5 flex items-center justify-between gap-2 z-20 shadow-sm">
        <div className="flex items-center gap-3">
          <div className="w-8 h-8 rounded-lg bg-blue-600 flex items-center justify-center text-white font-black text-base shadow-sm">
            R
          </div>
          <div>
            <h1 className="text-sm font-black text-slate-900 leading-none">RESILIO Citizen Portal</h1>
            <p className="text-[10px] font-semibold text-slate-600 mt-0.5">
              {isCitizen ? (
                <span className="text-emerald-700 font-bold">OTP Verified: {user?.contact}</span>
              ) : (
                <span className="text-blue-700 font-bold">Public Live Weather & Shelters</span>
              )}
            </p>
          </div>
        </div>

        {/* Locate Me + Persistent Helpline Actions + Auth Controls */}
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={locateMe}
            disabled={locating}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-blue-50 hover:bg-blue-100 border border-blue-200 text-blue-700 text-xs font-bold shadow-sm transition-colors disabled:opacity-60"
          >
            <LocateFixed className={`w-3.5 h-3.5 ${locating ? 'animate-spin' : ''}`} />
            <span>{locating ? 'Locating...' : '📍 Locate Me'}</span>
          </button>

          <a
            href="tel:1070"
            className="hidden sm:inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-red-600 hover:bg-red-700 text-white text-xs font-black shadow-sm transition-colors"
          >
            <PhoneCall className="w-3.5 h-3.5" />
            <span>📞 Helpline (1070)</span>
          </a>

          <a
            href="tel:112"
            className="hidden md:inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-900 hover:bg-slate-800 text-white text-xs font-bold shadow-sm transition-colors"
          >
            <PhoneCall className="w-3.5 h-3.5 text-red-400" />
            <span>Emergency (112)</span>
          </a>

          <button
            type="button"
            onClick={() => {
              refreshMapData();
              fetchNearestShelters(userLocation?.lat ?? 12.9716, userLocation?.lng ?? 77.5946);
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
              <span>Sign Out</span>
            </button>
          ) : (
            <button
              type="button"
              onClick={exitPublicPortal}
              className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-bold text-white bg-blue-600 hover:bg-blue-700 rounded-lg shadow-sm transition-colors"
            >
              <LogIn className="w-3.5 h-3.5" />
              <span>OTP Alert Sign-In</span>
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
      {/* 4. MAIN WORKSPACE: INTERACTIVE MAP + SHELTERS & ALERT SUBSCRIPTION */}
      {/* ==================================================================== */}
      <main className="relative flex-1 overflow-hidden flex flex-col md:flex-row">
        {/* Interactive AI Flood Zone & Shelter Map */}
        <div className="relative flex-1 h-[48vh] md:h-full">
          <FloodMap
            floodZones={mapState.flood_zones}
            shelters={mapState.shelters}
            userLocation={userLocation}
            center={mapCenter}
            zoom={mapZoom}
            interactive={true}
          />

          {/* Floating Locate Me Button on Map */}
          <button
            type="button"
            onClick={locateMe}
            disabled={locating}
            className="absolute top-3 right-3 z-20 bg-white/95 hover:bg-white backdrop-blur-md px-3 py-2 rounded-xl shadow-lg border border-slate-200 text-xs font-bold text-blue-700 flex items-center gap-1.5 transition-all disabled:opacity-60"
          >
            <LocateFixed className={`w-4 h-4 ${locating ? 'animate-spin' : ''}`} />
            <span>📍 Locate Me</span>
          </button>

          {/* Compact Map Legend Overlay */}
          <div className="hidden sm:flex absolute bottom-4 left-4 z-20 bg-white/95 backdrop-blur-md px-3 py-2 rounded-xl shadow-lg border border-slate-200 items-center gap-3 text-[11px] font-bold text-slate-700">
            <span className="flex items-center gap-1">
              <span className="w-2.5 h-2.5 rounded-full bg-red-500" /> RED
            </span>
            <span className="flex items-center gap-1">
              <span className="w-2.5 h-2.5 rounded-full bg-orange-500" /> ORANGE
            </span>
            <span className="flex items-center gap-1">
              <span className="w-2.5 h-2.5 rounded-full bg-amber-500" /> YELLOW
            </span>
            <span className="flex items-center gap-1">
              <span className="w-2.5 h-2.5 rounded-full bg-emerald-500" /> GREEN
            </span>
          </div>
        </div>

        {/* Right Sidebar: Subscription Card, Nearby Shelters & Mobile Helpline */}
        <aside className="w-full md:w-[400px] bg-white border-t md:border-t-0 md:border-l border-slate-200 p-4 md:p-5 overflow-y-auto flex flex-col justify-between gap-4 z-10 shadow-lg">
          <div className="space-y-4">
            {/* A. OTP ALERT SUBSCRIPTION STATUS CARD */}
            {isCitizen ? (
              <div className="p-3.5 rounded-2xl bg-emerald-50 border border-emerald-200 space-y-1.5">
                <div className="flex items-center gap-2 text-emerald-900 font-bold text-xs">
                  <ShieldCheck className="w-4 h-4 text-emerald-600 flex-shrink-0" />
                  <span>✅ Subscribed to SMS &amp; Email Zone Alerts</span>
                </div>
                <p className="text-[11px] text-emerald-800 font-medium">
                  Contact: <span className="font-mono font-bold">{user?.contact}</span>
                </p>
                <p className="text-[11px] text-emerald-700 font-mono flex items-center gap-1">
                  <MapPin className="w-3 h-3 flex-shrink-0" />
                  <span>
                    Live GPS Pin:{' '}
                    {userLocation
                      ? `${userLocation.lat.toFixed(4)}, ${userLocation.lng.toFixed(4)}`
                      : user?.home_lat != null && user?.home_lng != null
                      ? `${Number(user.home_lat).toFixed(4)}, ${Number(user.home_lng).toFixed(4)}`
                      : 'Pending GPS permission'}
                  </span>
                </p>
              </div>
            ) : (
              <div className="p-3.5 rounded-2xl bg-blue-50 border border-blue-200 space-y-2">
                <div className="flex items-start gap-2">
                  <BellRing className="w-4 h-4 text-blue-600 flex-shrink-0 mt-0.5" />
                  <div>
                    <h3 className="text-xs font-bold text-blue-950">
                      Get Automated Neighborhood Flood Alerts
                    </h3>
                    <p className="text-[11px] text-blue-800 mt-0.5">
                      Verify your Mobile or Email via OTP to receive instant Red, Orange, and Yellow warnings within 2km of your location.
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={exitPublicPortal}
                  className="w-full py-2 px-3 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold shadow-sm transition-colors flex items-center justify-center gap-1.5"
                >
                  <CheckCircle2 className="w-3.5 h-3.5" />
                  <span>Verify via OTP to Subscribe</span>
                </button>
              </div>
            )}

            {/* B. NEARBY OPEN & REGIONAL SHELTERS LIST */}
            <div className="space-y-2.5">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <Building2 className="w-4 h-4 text-blue-600" />
                  <h3 className="font-bold text-sm text-slate-900">Nearby Relief Shelters</h3>
                </div>
                <span className="text-[11px] font-semibold text-slate-500">PostGIS Distance</span>
              </div>

              <div className="space-y-2.5">
                {combinedShelters.map((shelter) => {
                  const isOpen = shelter.status === 'OPEN' && shelter.capacity_available > 0;
                  const occupancyPct = shelter.capacity_total > 0
                    ? Math.round((shelter.capacity_used / shelter.capacity_total) * 100)
                    : 0;

                  return (
                    <div
                      key={shelter.id}
                      onClick={() => {
                        setMapCenter([shelter.lat, shelter.lng]);
                        setMapZoom(15);
                      }}
                      className="p-3 rounded-xl border border-slate-200 hover:border-blue-400 bg-slate-50/70 hover:bg-white transition-all cursor-pointer space-y-1.5"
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
                            {shelter.distance_meters >= 1000
                              ? `${(shelter.distance_meters / 1000).toFixed(1)} km`
                              : `${Math.round(shelter.distance_meters)} m`}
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
              <span>📞 Helpline 1070</span>
            </a>
            <a
              href="tel:112"
              className="py-2.5 px-3 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs font-bold flex items-center justify-center gap-1.5 shadow-md transition-colors"
            >
              <PhoneCall className="w-3.5 h-3.5 text-red-400" />
              <span>📞 Emergency 112</span>
            </a>
          </div>
        </aside>
      </main>
    </div>
  );
}
