import React, { useState, useEffect, useCallback } from 'react';
import { useAuth } from '../shared/AuthContext';
import { useLiveSocket } from '../shared/useLiveSocket';
import FloodMap from '../shared/FloodMap';
import LiveCameraModal from './LiveCameraModal';
import { subscribeOutbox, flushOutbox } from './offlineOutbox';
import {
  AlertTriangle,
  Shield,
  Siren,
  LogOut,
  Wifi,
  WifiOff,
  CheckCircle,
  Navigation,
  Clock,
  History,
  Building2,
  ChevronRight,
  RefreshCw,
  PhoneCall,
  User,
  HeartHandshake
} from 'lucide-react';

export default function CitizenDashboard() {
  const { user, role, isGuest, logout, sessionToken, token } = useAuth();
  const { isConnected, subscribe } = useLiveSocket();

  // Navigation tab: 'live' | 'history'
  const [activeTab, setActiveTab] = useState('live');

  // Core Data States
  const [mapState, setMapState] = useState({ flood_zones: [], shelters: [], active_sos: [] });
  const [nearestShelters, setNearestShelters] = useState([]);
  const [activeTicket, setActiveTicket] = useState(null);
  const [sosHistory, setSosHistory] = useState([]);
  const [loadingHistory, setLoadingHistory] = useState(false);

  // Weather Banner Telemetry
  const [weatherAlert, setWeatherAlert] = useState({
    threat_level: 'WATCH',
    rainfall_mmh: 46.0,
    zone_name: 'Cooum Urban Channel Corridor',
    updated_at: new Date().toISOString(),
  });

  // Offline Outbox Sync Pill
  const [isOnline, setIsOnline] = useState(navigator.onLine);
  const [pendingOutboxCount, setPendingOutboxCount] = useState(0);

  // UI Modals
  const [isCameraModalOpen, setIsCameraModalOpen] = useState(false);
  const [safeResolving, setSafeResolving] = useState(false);

  // 1. Online / Offline listeners & Outbox subscriptions
  useEffect(() => {
    const handleOnline = () => setIsOnline(true);
    const handleOffline = () => setIsOnline(false);

    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);

    const unsubscribe = subscribeOutbox((count) => {
      setPendingOutboxCount(count);
    });

    return () => {
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
      unsubscribe();
    };
  }, []);

  // 2. Fetch Initial Map State & Nearest Shelters
  const refreshMapData = useCallback(async () => {
    try {
      const res = await fetch('/api/v1/map/state');
      if (res.ok) {
        const data = await res.json();
        setMapState(data);

        // Derive highest threat level from zones
        if (data.flood_zones && data.flood_zones.length > 0) {
          const sorted = [...data.flood_zones].sort((a, b) => {
            const weights = { EVACUATE: 4, WARNING: 3, WATCH: 2, SAFE: 1 };
            return (weights[b.threat_level] || 0) - (weights[a.threat_level] || 0);
          });
          const highest = sorted[0];
          setWeatherAlert({
            threat_level: highest.threat_level,
            rainfall_mmh: highest.rainfall_mmh,
            zone_name: highest.name,
            updated_at: highest.updated_at,
          });
        }

        // Check if there is an active ticket belonging to this citizen / session_token
        if (data.active_sos) {
          const mine = data.active_sos.find(
            (t) => (user?.id && t.citizen_id === user.id) || t.session_token === sessionToken
          );
          if (mine) {
            setActiveTicket(mine);
          }
        }
      }
    } catch (err) {
      console.warn('Map state load failed:', err);
    }
  }, [user, sessionToken]);

  // Fetch nearest shelters
  const fetchNearestShelters = useCallback(async (lat = 13.015, lng = 80.22) => {
    try {
      const res = await fetch(`/api/v1/shelters/nearest?lat=${lat}&lng=${lng}&limit=3`);
      if (res.ok) {
        const data = await res.json();
        setNearestShelters(data);
      }
    } catch {}
  }, []);

  useEffect(() => {
    refreshMapData();
    fetchNearestShelters();
  }, [refreshMapData, fetchNearestShelters]);

  // 3. Fetch Citizen SOS History (authenticated users only)
  const fetchHistory = useCallback(async () => {
    if (isGuest || !token) return;
    setLoadingHistory(true);
    try {
      const res = await fetch('/api/v1/sos/history', {
        headers: { Authorization: `Bearer ${token}` },
      });
      if (res.ok) {
        const data = await res.json();
        setSosHistory(data);
      }
    } catch (err) {
      console.warn('Error fetching history:', err);
    } finally {
      setLoadingHistory(false);
    }
  }, [isGuest, token]);

  useEffect(() => {
    if (activeTab === 'history') {
      fetchHistory();
    }
  }, [activeTab, fetchHistory]);

  // 4. WebSocket Live Event Subscriptions
  useEffect(() => {
    const unsubCreated = subscribe('SOS_CREATED', (ticket) => {
      setMapState((prev) => ({
        ...prev,
        active_sos: [...prev.active_sos.filter((t) => t.id !== ticket.id), ticket],
      }));
      if ((user?.id && ticket.citizen_id === user.id) || ticket.session_token === sessionToken) {
        setActiveTicket(ticket);
      }
    });

    const unsubUpdated = subscribe('SOS_UPDATED', (ticket) => {
      setMapState((prev) => ({
        ...prev,
        active_sos: prev.active_sos.map((t) => (t.id === ticket.id ? ticket : t)),
      }));
      if (activeTicket && activeTicket.id === ticket.id) {
        setActiveTicket(ticket);
      }
    });

    const unsubResolved = subscribe('SOS_RESOLVED', (data) => {
      setMapState((prev) => ({
        ...prev,
        active_sos: prev.active_sos.filter((t) => t.id !== data.ticket_id),
      }));
      if (activeTicket && (activeTicket.id === data.ticket_id || activeTicket.id === 'queued_' + data.ticket_id)) {
        setActiveTicket(null);
      }
    });

    const unsubWeather = subscribe('WEATHER_ALERT_UPDATED', (data) => {
      setWeatherAlert({
        threat_level: data.threat_level,
        rainfall_mmh: data.rainfall_mmh,
        zone_name: data.zone_name,
        updated_at: data.updated_at,
      });
      refreshMapData();
    });

    return () => {
      unsubCreated();
      unsubUpdated();
      unsubResolved();
      unsubWeather();
    };
  }, [subscribe, user, sessionToken, activeTicket, refreshMapData]);

  // 5. "I AM SAFE" Resolution Button Handler
  const handleMarkSafe = async () => {
    if (!activeTicket) return;
    setSafeResolving(true);
    try {
      const res = await fetch(`/api/v1/sos/${activeTicket.id}/safe`, {
        method: 'PATCH',
      });
      if (res.ok) {
        setActiveTicket(null);
        refreshMapData();
      }
    } catch (err) {
      console.error('Failed to mark safe:', err);
    } finally {
      setSafeResolving(false);
    }
  };

  // Weather Banner Styling Matrix
  const WEATHER_BANNER_STYLES = {
    EVACUATE: {
      bg: 'bg-red-600',
      text: 'text-white',
      badge: 'bg-red-950 text-red-200 border-red-800',
      advisory: 'MANDATORY EVACUATION: Move immediately to nearest high-ground shelter.',
    },
    WARNING: {
      bg: 'bg-orange-500',
      text: 'text-white',
      badge: 'bg-orange-950 text-orange-200 border-orange-800',
      advisory: 'SEVERE FLOOD WARNING: Inundation probable. Prepare emergency essentials.',
    },
    WATCH: {
      bg: 'bg-amber-500',
      text: 'text-slate-950',
      badge: 'bg-amber-950 text-amber-200 border-amber-800',
      advisory: 'FLOOD WATCH ACTIVE: Waterways rising. Monitor alerts and avoid low crossings.',
    },
    SAFE: {
      bg: 'bg-emerald-600',
      text: 'text-white',
      badge: 'bg-emerald-950 text-emerald-200 border-emerald-800',
      advisory: 'NORMAL OPERATIONS: Precipitation below critical threshold.',
    },
  };

  const currentBanner = WEATHER_BANNER_STYLES[weatherAlert.threat_level] || WEATHER_BANNER_STYLES.SAFE;

  return (
    <div className="flex flex-col h-screen w-screen overflow-hidden bg-background">
      {/* ==================================================================== */}
      {/* 1. TOP LIVE WEATHER THREAT BANNER */}
      {/* ==================================================================== */}
      <section className={`${currentBanner.bg} ${currentBanner.text} px-4 py-2.5 shadow-md flex items-center justify-between text-xs z-30 transition-colors duration-300`}>
        <div className="flex items-center gap-2.5 overflow-hidden">
          <AlertTriangle className="w-5 h-5 flex-shrink-0 animate-pulse" />
          <div className="flex items-center gap-2 flex-wrap truncate">
            <span className={`px-2 py-0.5 rounded font-black tracking-wider uppercase text-[10px] border ${currentBanner.badge}`}>
              {weatherAlert.threat_level}
            </span>
            <span className="font-bold truncate">{weatherAlert.zone_name}</span>
            <span className="opacity-80">({weatherAlert.rainfall_mmh} mm/h)</span>
            <span className="hidden md:inline opacity-90 border-l border-current/20 pl-2">
              {currentBanner.advisory}
            </span>
          </div>
        </div>

        {/* Sync Status Pill */}
        <div className="flex items-center gap-2 flex-shrink-0 pl-2">
          {!isOnline || pendingOutboxCount > 0 ? (
            <button
              onClick={() => flushOutbox()}
              className="flex items-center gap-1.5 bg-amber-400 text-amber-950 px-2.5 py-1 rounded-full text-[11px] font-bold shadow animate-pulse hover:bg-amber-300 transition-colors"
            >
              <WifiOff className="w-3.5 h-3.5" />
              <span>Offline: {pendingOutboxCount} Queued</span>
              <RefreshCw className="w-3 h-3 ml-0.5" />
            </button>
          ) : (
            <div className="flex items-center gap-1.5 bg-black/20 text-white px-2.5 py-1 rounded-full text-[11px] font-medium backdrop-blur-sm">
              <Wifi className="w-3.5 h-3.5 text-emerald-300" />
              <span>Online</span>
            </div>
          )}
        </div>
      </section>

      {/* ==================================================================== */}
      {/* 2. CITIZEN NAVBAR */}
      {/* ==================================================================== */}
      <header className="bg-white border-b border-slate-200 px-4 py-2.5 flex items-center justify-between z-20 shadow-sm">
        <div className="flex items-center gap-3">
          <div className="w-8 h-8 rounded-lg bg-blue-600 flex items-center justify-center text-white font-black text-base shadow-sm">
            R
          </div>
          <div>
            <h1 className="text-sm font-black text-slate-900 leading-none">RESILIO Citizen Portal</h1>
            <p className="text-[10px] font-semibold text-slate-600">
              {isGuest ? (
                <span className="text-amber-700 font-bold">Guest Emergency Session</span>
              ) : (
                <span>{user?.contact}</span>
              )}
            </p>
          </div>
        </div>

        {/* Tab Controls & Signout */}
        <div className="flex items-center gap-2">
          {!isGuest && (
            <div className="flex p-0.5 bg-slate-100 rounded-lg text-xs font-bold mr-2">
              <button
                onClick={() => setActiveTab('live')}
                className={`px-3 py-1 rounded-md transition-colors ${
                  activeTab === 'live' ? 'bg-white text-blue-600 shadow-sm' : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                Live Map
              </button>
              <button
                onClick={() => setActiveTab('history')}
                className={`px-3 py-1 rounded-md transition-colors ${
                  activeTab === 'history' ? 'bg-white text-blue-600 shadow-sm' : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                My SOS History
              </button>
            </div>
          )}

          <button
            onClick={logout}
            className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-bold text-slate-600 hover:text-slate-900 bg-slate-100 hover:bg-slate-200 rounded-lg transition-colors"
          >
            <LogOut className="w-3.5 h-3.5" />
            <span>{isGuest ? 'Exit Guest' : 'Sign Out'}</span>
          </button>
        </div>
      </header>

      {/* ==================================================================== */}
      {/* 3. MAIN WORKSPACE (LIVE MAP vs SOS HISTORY) */}
      {/* ==================================================================== */}
      <main className="relative flex-1 overflow-hidden flex flex-col md:flex-row">
        {activeTab === 'live' ? (
          <>
            {/* Interactive Leaflet Flood & Shelter Map */}
            <div className="relative flex-1 h-[55vh] md:h-full">
              <FloodMap
                floodZones={mapState.flood_zones}
                shelters={mapState.shelters}
                sosTickets={mapState.active_sos}
                userLocation={activeTicket ? { lat: activeTicket.lat, lng: activeTicket.lng } : null}
                interactive={true}
              />

              {/* Floating Emergency Action Center (Bottom on Mobile, Top Left on Desktop) */}
              <div className="absolute bottom-4 left-4 right-4 md:right-auto md:w-96 z-20 space-y-3 pointer-events-none">
                
                {/* A. SINGLE ACTIVE TICKET PROGRESSION CARD */}
                {activeTicket ? (
                  <div className="bg-white/95 backdrop-blur-xl rounded-2xl shadow-2xl border border-red-200 p-4 space-y-3 pointer-events-auto animate-fade-in">
                    <div className="flex items-center justify-between">
                      <div className="flex items-center gap-2">
                        <span className="w-3 h-3 rounded-full bg-red-600 animate-ping" />
                        <h3 className="font-black text-xs text-red-600 uppercase tracking-wider">
                          Distress Signal Active
                        </h3>
                      </div>
                      <span className="text-[10px] font-mono font-bold px-2 py-0.5 rounded bg-red-50 text-red-700 border border-red-200 uppercase">
                        {activeTicket.status}
                      </span>
                    </div>

                    {/* Progress Stepper */}
                    <div className="grid grid-cols-4 gap-1 text-center text-[10px] font-bold">
                      {['ACTIVE', 'DISPATCHED', 'EN_ROUTE', 'ON_SCENE'].map((step, idx) => {
                        const statusWeights = { ACTIVE: 1, DISPATCHED: 2, EN_ROUTE: 3, ON_SCENE: 4 };
                        const currentWeight = statusWeights[activeTicket.status] || 1;
                        const isReached = currentWeight >= idx + 1;
                        return (
                          <div key={step} className="flex flex-col items-center">
                            <div
                              className={`w-full h-1.5 rounded-full mb-1 transition-colors ${
                                isReached ? 'bg-red-600' : 'bg-slate-200'
                              }`}
                            />
                            <span className={isReached ? 'text-slate-900 font-black' : 'text-slate-400'}>
                              {step === 'ACTIVE'
                                ? 'Queued'
                                : step === 'DISPATCHED'
                                ? 'Crew'
                                : step === 'EN_ROUTE'
                                ? 'En Route'
                                : 'On Scene'}
                            </span>
                          </div>
                        );
                      })}
                    </div>

                    <p className="text-xs text-slate-700 bg-slate-50 p-2.5 rounded-xl border border-slate-200">
                      {activeTicket.note || 'Distress signal received by Emergency Command.'}
                    </p>

                    {/* Action Controls: Update Location vs I AM SAFE */}
                    <div className="grid grid-cols-2 gap-2 pt-1">
                      <button
                        onClick={() => setIsCameraModalOpen(true)}
                        className="py-2 px-3 rounded-xl border border-slate-300 text-slate-700 hover:bg-slate-50 text-xs font-bold transition-colors"
                      >
                        Update Signal
                      </button>

                      <button
                        onClick={handleMarkSafe}
                        disabled={safeResolving}
                        className="py-2 px-3 rounded-xl bg-emerald-600 hover:bg-emerald-700 active:bg-emerald-800 text-white text-xs font-black uppercase tracking-wider shadow-md shadow-emerald-600/30 transition-all flex items-center justify-center gap-1.5"
                      >
                        {safeResolving ? (
                          <span className="w-3.5 h-3.5 border-2 border-white border-t-transparent rounded-full animate-spin" />
                        ) : (
                          <>
                            <CheckCircle className="w-4 h-4" />
                            <span>I Am Safe</span>
                          </>
                        )}
                      </button>
                    </div>
                  </div>
                ) : (
                  /* B. NO ACTIVE TICKET: BIG RED EMERGENCY SOS TRIGGER */
                  <button
                    type="button"
                    onClick={() => setIsCameraModalOpen(true)}
                    className="w-full pointer-events-auto bg-gradient-to-r from-red-600 via-rose-600 to-red-600 hover:from-red-500 hover:to-rose-500 text-white rounded-2xl p-4 shadow-2xl shadow-red-600/40 border border-red-400/40 flex items-center justify-between group transition-all"
                  >
                    <div className="flex items-center gap-3">
                      <div className="w-12 h-12 rounded-xl bg-white/20 backdrop-blur-md flex items-center justify-center">
                        <Siren className="w-6 h-6 text-white animate-bounce" />
                      </div>
                      <div className="text-left">
                        <span className="font-black text-base tracking-wide uppercase block">
                          Transmit Live SOS
                        </span>
                        <span className="text-xs text-white/90">
                          Enforces live camera & 3s GPS telemetry
                        </span>
                      </div>
                    </div>
                    <ChevronRight className="w-6 h-6 text-white/80 group-hover:translate-x-1 transition-transform" />
                  </button>
                )}
              </div>
            </div>

            {/* Sidebar / Bottom Drawer: Nearest Open Shelters */}
            <aside className="w-full md:w-96 bg-white border-t md:border-t-0 md:border-l border-slate-200 p-4 md:p-5 overflow-y-auto flex flex-col justify-between z-10 shadow-lg">
              <div className="space-y-4">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <Building2 className="w-4 h-4 text-blue-600" />
                    <h3 className="font-bold text-sm text-slate-900">Nearest Open Shelters</h3>
                  </div>
                  <span className="text-[11px] font-semibold text-slate-500">Live PostGIS KNN</span>
                </div>

                <div className="space-y-2.5">
                  {nearestShelters.map((shelter) => (
                    <div
                      key={shelter.id}
                      className="p-3 rounded-xl border border-slate-200 hover:border-blue-400 bg-slate-50/60 hover:bg-white transition-all space-y-1.5"
                    >
                      <div className="flex items-center justify-between">
                        <h4 className="font-bold text-xs text-slate-900 line-clamp-1">{shelter.name}</h4>
                        {shelter.distance_meters != null && (
                          <span className="text-[10px] font-mono font-bold bg-blue-50 text-blue-700 px-2 py-0.5 rounded">
                            {shelter.distance_meters > 1000
                              ? `${(shelter.distance_meters / 1000).toFixed(1)} km`
                              : `${Math.round(shelter.distance_meters)} m`}
                          </span>
                        )}
                      </div>

                      <div className="flex items-center justify-between text-[11px] text-slate-600">
                        <span>Available Capacity:</span>
                        <span className="font-bold text-emerald-600">
                          {shelter.capacity_available} / {shelter.capacity_total} beds
                        </span>
                      </div>

                      <div className="w-full bg-slate-200 rounded-full h-1">
                        <div
                          className="bg-blue-600 h-1 rounded-full"
                          style={{ width: `${(shelter.capacity_used / shelter.capacity_total) * 100}%` }}
                        />
                      </div>
                    </div>
                  ))}

                  {nearestShelters.length === 0 && (
                    <div className="p-4 text-center text-xs text-slate-400 bg-slate-50 rounded-xl">
                      Scanning for designated open relief shelters...
                    </div>
                  )}
                </div>
              </div>

              {/* Emergency Hotline Quick Bar */}
              <div className="pt-4 mt-4 border-t border-slate-100 flex items-center justify-between text-xs">
                <div className="flex items-center gap-2 text-slate-600">
                  <PhoneCall className="w-4 h-4 text-emerald-600" />
                  <span className="font-semibold">National Disaster Helpline:</span>
                </div>
                <a
                  href="tel:1070"
                  className="font-mono font-black text-emerald-600 hover:underline px-2 py-1 rounded bg-emerald-50"
                >
                  1070 / 112
                </a>
              </div>
            </aside>
          </>
        ) : (
          /* ================================================================ */
          /* TAB 2: MY SOS HISTORY (Authenticated Citizen Only) */
          /* ================================================================ */
          <div className="flex-1 p-4 md:p-8 overflow-y-auto max-w-4xl mx-auto w-full">
            <div className="flex items-center justify-between mb-6">
              <div>
                <h2 className="text-xl font-black text-slate-900 tracking-tight flex items-center gap-2">
                  <History className="w-5 h-5 text-blue-600" />
                  My Distress Signal History
                </h2>
                <p className="text-xs text-slate-500 mt-1">
                  Immutable record of past emergency requests and field resolutions.
                </p>
              </div>

              <button
                onClick={fetchHistory}
                className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-300 text-xs font-bold text-slate-700 hover:bg-slate-50"
              >
                <RefreshCw className="w-3.5 h-3.5" />
                Refresh
              </button>
            </div>

            {loadingHistory ? (
              <div className="p-12 text-center text-slate-400">
                <div className="w-6 h-6 border-2 border-blue-600 border-t-transparent rounded-full animate-spin mx-auto mb-2" />
                <p className="text-xs">Loading distress history...</p>
              </div>
            ) : sosHistory.length === 0 ? (
              <div className="p-12 text-center bg-white rounded-2xl border border-slate-200">
                <HeartHandshake className="w-12 h-12 text-slate-300 mx-auto mb-3" />
                <h4 className="font-bold text-sm text-slate-700">No Past Emergency Tickets</h4>
                <p className="text-xs text-slate-400 mt-1">You have no recorded SOS tickets on file.</p>
              </div>
            ) : (
              <div className="space-y-3">
                {sosHistory.map((ticket) => (
                  <div
                    key={ticket.id}
                    className="p-4 bg-white rounded-2xl border border-slate-200 shadow-sm flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                  >
                    <div className="space-y-1">
                      <div className="flex items-center gap-2">
                        <span
                          className={`text-[10px] font-black px-2 py-0.5 rounded uppercase tracking-wider ${
                            ticket.status === 'RESOLVED'
                              ? 'bg-emerald-100 text-emerald-800'
                              : 'bg-red-100 text-red-800'
                          }`}
                        >
                          {ticket.status}
                        </span>
                        <span className="text-xs font-mono text-slate-400">ID: {String(ticket.id).slice(0, 8)}...</span>
                        <span className="text-xs text-slate-400 flex items-center gap-1">
                          <Clock className="w-3 h-3" />
                          {new Date(ticket.created_at).toLocaleString()}
                        </span>
                      </div>
                      <p className="text-xs font-medium text-slate-800">{ticket.note || 'Emergency SOS report.'}</p>
                      <p className="text-[11px] font-mono text-slate-500">
                        GPS: {ticket.lat.toFixed(4)}, {ticket.lng.toFixed(4)} ({ticket.gps_source})
                      </p>
                    </div>

                    {ticket.media_url && (
                      <a
                        href={ticket.media_url}
                        target="_blank"
                        rel="noreferrer"
                        className="text-xs font-bold text-blue-600 hover:underline flex-shrink-0"
                      >
                        View Verification Photo &rarr;
                      </a>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>
        )}
      </main>

      {/* Live Camera WebRTC Modal */}
      <LiveCameraModal
        isOpen={isCameraModalOpen}
        onClose={() => setIsCameraModalOpen(false)}
        onSosSubmitted={(ticket) => {
          setActiveTicket(ticket);
          refreshMapData();
        }}
      />
    </div>
  );
}
