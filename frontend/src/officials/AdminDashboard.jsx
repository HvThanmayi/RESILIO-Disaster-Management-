import React, { useState, useEffect, useCallback, useRef } from 'react';
import { useAuth } from '../shared/AuthContext';
import { useLiveSocket } from '../shared/useLiveSocket';
import FloodMap from '../shared/FloodMap';
import TicketInspectorModal from './TicketInspectorModal';
import RbacManagementTab from './RbacManagementTab';
import AuditLogTab from './AuditLogTab';
import RevocationModal from './RevocationModal';
import {
  Shield,
  Siren,
  CloudRain,
  Users,
  ScrollText,
  LogOut,
  Radio,
  ExternalLink,
  ChevronRight,
  Send,
  Navigation,
  RefreshCw,
  AlertTriangle,
  Building2,
  CheckCircle2,
  Sparkles,
} from 'lucide-react';

export default function AdminDashboard() {
  const { user, token, logout } = useAuth();
  const { isConnected, subscribe } = useLiveSocket();

  // Active View Tab: 'map' | 'weather' | 'rbac' | 'audit'
  const [activeTab, setActiveTab] = useState('map');

  // Core Data
  const [mapState, setMapState] = useState({ flood_zones: [], shelters: [], active_sos: [] });
  const [selectedTicket, setSelectedTicket] = useState(null);
  const [inspectorTicket, setInspectorTicket] = useState(null);
  const [isInspectorOpen, setIsInspectorOpen] = useState(false);
  const [mapCenter, setMapCenter] = useState([13.015, 80.22]);
  const [mapZoom, setMapZoom] = useState(12);

  // Weather Override States
  const [overrideZoneId, setOverrideZoneId] = useState('');
  const [overrideThreat, setOverrideThreat] = useState('WARNING');
  const [overrideRainfall, setOverrideRainfall] = useState('');
  const [overriding, setOverriding] = useState(false);
  const [weatherNotice, setWeatherNotice] = useState('');

  // Revocation State
  const [isRevoked, setIsRevoked] = useState(false);

  // 1. Fetch Complete Live Situation
  const fetchMapState = useCallback(async () => {
    try {
      const res = await fetch('/api/v1/map/state');
      if (res.ok) {
        const data = await res.json();
        setMapState(data);
      }
    } catch (err) {
      console.warn('Admin map state fetch failed:', err);
    }
  }, []);

  useEffect(() => {
    fetchMapState();
  }, [fetchMapState]);

  // 2. Real-Time WebSocket Event Subscriptions
  useEffect(() => {
    const unsubCreated = subscribe('SOS_CREATED', (ticket) => {
      setMapState((prev) => ({
        ...prev,
        active_sos: [ticket, ...prev.active_sos.filter((t) => t.id !== ticket.id)],
      }));
    });

    const unsubUpdated = subscribe('SOS_UPDATED', (ticket) => {
      setMapState((prev) => ({
        ...prev,
        active_sos: prev.active_sos.map((t) => (t.id === ticket.id ? ticket : t)),
      }));
      if (inspectorTicket && inspectorTicket.id === ticket.id) {
        setInspectorTicket(ticket);
      }
    });

    const unsubResolved = subscribe('SOS_RESOLVED', (data) => {
      setMapState((prev) => ({
        ...prev,
        active_sos: prev.active_sos.filter((t) => t.id !== data.ticket_id),
      }));
      if (inspectorTicket && inspectorTicket.id === data.ticket_id) {
        setIsInspectorOpen(false);
      }
    });

    const unsubWeather = subscribe('WEATHER_ALERT_UPDATED', (alert) => {
      setMapState((prev) => ({
        ...prev,
        flood_zones: prev.flood_zones.map((z) =>
          z.id === alert.zone_id
            ? { ...z, threat_level: alert.threat_level, rainfall_mmh: alert.rainfall_mmh }
            : z
        ),
      }));
    });

    const unsubRevoked = subscribe('ACCESS_REVOKED', (payload) => {
      const targetId = payload?.target_user_id || payload?.data?.target_user_id;
      if (user && String(user.id) === String(targetId)) {
        setIsRevoked(true);
      }
    });

    return () => {
      unsubCreated();
      unsubUpdated();
      unsubResolved();
      unsubWeather();
      unsubRevoked();
    };
  }, [subscribe, user, inspectorTicket]);

  // 3. Bi-directional Pan & Zoom on Queue Card Selection
  const handleSelectQueueTicket = (ticket) => {
    setSelectedTicket(ticket);
    setMapCenter([ticket.lat, ticket.lng]);
    setMapZoom(15);
  };

  // 4. Weather Threat Manual Override Action
  const handleWeatherOverride = async (e) => {
    e.preventDefault();
    if (!overrideZoneId) return;
    setOverriding(true);
    setWeatherNotice('');

    try {
      const res = await fetch(`/api/v1/admin/zones/${overrideZoneId}/override`, {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          threat_level: overrideThreat,
          rainfall_mmh: overrideRainfall ? parseFloat(overrideRainfall) : undefined,
        }),
      });

      if (!res.ok) {
        throw new Error('Weather zone override rejected.');
      }

      setWeatherNotice(`Hazard zone threat level manually escalated to ${overrideThreat}.`);
      fetchMapState();
    } catch (err) {
      setWeatherNotice('Error: ' + err.message);
    } finally {
      setOverriding(false);
    }
  };

  return (
    <div className="flex flex-col h-screen w-screen overflow-hidden bg-background">
      {/* Real-time Revocation Lockout Modal */}
      <RevocationModal isOpen={isRevoked} />

      {/* ==================================================================== */}
      {/* 1. TOP COMMAND BAR */}
      {/* ==================================================================== */}
      <header className="bg-slate-900 text-white px-4 py-2.5 flex items-center justify-between z-30 shadow-md">
        <div className="flex items-center gap-3">
          <div className="w-8 h-8 rounded-lg bg-blue-600 flex items-center justify-center font-black text-white text-base shadow">
            R
          </div>
          <div>
            <h1 className="text-sm font-black tracking-tight leading-none">
              RESILIO Command Center — Administrator
            </h1>
            <p className="text-[11px] text-slate-400 font-mono">
              Badge: <span className="text-blue-400 font-bold">{user?.official_id || 'ADM-MASTER'}</span> | {user?.contact}
            </p>
          </div>
        </div>

        {/* Navigation Tabs */}
        <div className="hidden md:flex p-1 bg-slate-800 rounded-xl text-xs font-bold gap-1">
          <button
            onClick={() => setActiveTab('map')}
            className={`px-3 py-1.5 rounded-lg transition-colors flex items-center gap-1.5 ${
              activeTab === 'map' ? 'bg-blue-600 text-white' : 'text-slate-300 hover:text-white'
            }`}
          >
            <Radio className="w-3.5 h-3.5" />
            <span>Map & Live SOS Queue</span>
            {mapState.active_sos.length > 0 && (
              <span className="ml-1 px-1.5 py-0.2 rounded-full bg-red-600 text-[10px] text-white">
                {mapState.active_sos.length}
              </span>
            )}
          </button>

          <button
            onClick={() => setActiveTab('weather')}
            className={`px-3 py-1.5 rounded-lg transition-colors flex items-center gap-1.5 ${
              activeTab === 'weather' ? 'bg-blue-600 text-white' : 'text-slate-300 hover:text-white'
            }`}
          >
            <CloudRain className="w-3.5 h-3.5" />
            <span>Weather Catchments</span>
          </button>

          <button
            onClick={() => setActiveTab('rbac')}
            className={`px-3 py-1.5 rounded-lg transition-colors flex items-center gap-1.5 ${
              activeTab === 'rbac' ? 'bg-blue-600 text-white' : 'text-slate-300 hover:text-white'
            }`}
          >
            <Users className="w-3.5 h-3.5" />
            <span>Personnel & RBAC</span>
          </button>

          <button
            onClick={() => setActiveTab('audit')}
            className={`px-3 py-1.5 rounded-lg transition-colors flex items-center gap-1.5 ${
              activeTab === 'audit' ? 'bg-blue-600 text-white' : 'text-slate-300 hover:text-white'
            }`}
          >
            <ScrollText className="w-3.5 h-3.5" />
            <span>Audit Trail</span>
          </button>
        </div>

        {/* Live Stream Status & Logout */}
        <div className="flex items-center gap-3">
          <div className="flex items-center gap-1.5 bg-slate-800 px-2.5 py-1 rounded-full text-[11px] font-medium text-slate-300">
            <span
              className={`w-2 h-2 rounded-full ${
                isConnected ? 'bg-emerald-400 animate-pulse' : 'bg-red-500'
              }`}
            />
            <span className="hidden sm:inline">{isConnected ? 'Live Telemetry' : 'Reconnecting'}</span>
          </div>

          <button
            onClick={logout}
            className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-xs font-bold text-slate-200 transition-colors"
          >
            <LogOut className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">Sign Out</span>
          </button>
        </div>
      </header>

      {/* Mobile Tab Bar */}
      <div className="md:hidden flex bg-slate-800 text-white text-[11px] font-bold border-b border-slate-700 overflow-x-auto">
        {[
          { id: 'map', label: 'Map & Queue' },
          { id: 'weather', label: 'Weather' },
          { id: 'rbac', label: 'RBAC' },
          { id: 'audit', label: 'Audit Trail' },
        ].map((tab) => (
          <button
            key={tab.id}
            onClick={() => setActiveTab(tab.id)}
            className={`px-3 py-2 whitespace-nowrap ${
              activeTab === tab.id ? 'border-b-2 border-blue-500 text-blue-400' : 'text-slate-300'
            }`}
          >
            {tab.label}
          </button>
        ))}
      </div>

      {/* ==================================================================== */}
      {/* 2. TAB 1: SPLIT-SCREEN OPERATIONS MAP & LIVE SOS QUEUE */}
      {/* ==================================================================== */}
      {activeTab === 'map' && (
        <div className="flex-1 flex flex-col md:flex-row overflow-hidden relative">
          {/* Map Viewport */}
          <div className="flex-1 h-[50vh] md:h-full relative">
            <FloodMap
              floodZones={mapState.flood_zones}
              shelters={mapState.shelters}
              sosTickets={mapState.active_sos}
              center={mapCenter}
              zoom={mapZoom}
              interactive={true}
            />

            {/* Floating Quick Stats Overlay */}
            <div className="absolute top-3 left-3 z-20 flex gap-2 pointer-events-none">
              <div className="bg-white/90 backdrop-blur-md px-3 py-1.5 rounded-xl shadow-md border border-slate-200 text-xs font-bold text-slate-800 pointer-events-auto flex items-center gap-1.5">
                <span className="w-2 h-2 rounded-full bg-red-600 animate-ping" />
                <span>{mapState.active_sos.length} Active Distress Signals</span>
              </div>
              <div className="hidden sm:flex bg-white/90 backdrop-blur-md px-3 py-1.5 rounded-xl shadow-md border border-slate-200 text-xs font-bold text-slate-800 pointer-events-auto items-center gap-1.5">
                <Building2 className="w-3.5 h-3.5 text-blue-600" />
                <span>{mapState.shelters.filter((s) => s.status === 'OPEN').length} Open Shelters</span>
              </div>
            </div>
          </div>

          {/* Right-Hand Synchronized Live SOS Queue */}
          <aside className="w-full md:w-[420px] bg-white border-t md:border-t-0 md:border-l border-slate-200 flex flex-col h-[50vh] md:h-full z-10 shadow-xl">
            {/* Queue Header */}
            <div className="p-3.5 bg-slate-50 border-b border-slate-200 flex items-center justify-between">
              <div>
                <h3 className="font-black text-xs uppercase tracking-wider text-slate-900 flex items-center gap-1.5">
                  <Siren className="w-4 h-4 text-red-600 animate-pulse" />
                  Live Emergency Queue
                </h3>
                <p className="text-[10px] font-semibold text-slate-500">
                  Real-time incoming citizen & guest signals
                </p>
              </div>

              <button
                onClick={fetchMapState}
                className="p-1.5 rounded-lg border border-slate-300 text-slate-600 hover:bg-white transition-colors"
                title="Refresh Map State"
              >
                <RefreshCw className="w-3.5 h-3.5" />
              </button>
            </div>

            {/* Queue Items List */}
            <div className="flex-1 overflow-y-auto p-3 space-y-2.5">
              {mapState.active_sos.map((ticket) => {
                const isSelected = selectedTicket && selectedTicket.id === ticket.id;

                return (
                  <div
                    key={ticket.id}
                    onClick={() => handleSelectQueueTicket(ticket)}
                    className={`p-3.5 rounded-2xl border transition-all cursor-pointer space-y-2 ${
                      isSelected
                        ? 'border-blue-600 bg-blue-50/60 shadow-md ring-2 ring-blue-500/20'
                        : 'border-slate-200 hover:border-slate-300 bg-white hover:bg-slate-50/50'
                    }`}
                  >
                    <div className="flex items-center justify-between">
                      <span className="text-[10px] font-black uppercase px-2 py-0.5 rounded bg-red-100 text-red-800 tracking-wider">
                        {ticket.status}
                      </span>
                      <span
                        className={`text-[10px] font-mono font-bold px-1.5 py-0.5 rounded ${
                          ticket.gps_source === 'LIVE_GPS'
                            ? 'bg-emerald-100 text-emerald-800'
                            : 'bg-amber-100 text-amber-800'
                        }`}
                      >
                        {ticket.gps_source}
                      </span>
                    </div>

                    <p className="text-xs text-slate-800 font-medium line-clamp-2">
                      {ticket.note || 'Urgent distress signal reported from device.'}
                    </p>

                    <div className="flex items-center justify-between text-[11px] font-mono text-slate-500 pt-1 border-t border-slate-100">
                      <span>{ticket.lat.toFixed(4)}, {ticket.lng.toFixed(4)}</span>
                      <span>{ticket.created_at ? new Date(ticket.created_at).toLocaleTimeString() : 'Recent'}</span>
                    </div>

                    {/* Dispatch Inspection Action Button */}
                    <div className="pt-1">
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          setInspectorTicket(ticket);
                          setIsInspectorOpen(true);
                        }}
                        className="w-full py-1.5 px-3 rounded-xl bg-blue-600 hover:bg-blue-700 active:bg-blue-800 text-white text-xs font-bold shadow-sm transition-colors flex items-center justify-center gap-1.5"
                      >
                        <Shield className="w-3.5 h-3.5" />
                        <span>Inspect & Assign Crew</span>
                      </button>
                    </div>
                  </div>
                );
              })}

              {mapState.active_sos.length === 0 && (
                <div className="p-8 text-center bg-slate-50 rounded-2xl border border-dashed border-slate-200 text-slate-400 space-y-2">
                  <CheckCircle2 className="w-8 h-8 text-emerald-500 mx-auto" />
                  <p className="text-xs font-bold text-slate-700">All Clear in Active Basins</p>
                  <p className="text-[11px]">No unresolved distress signals in the queue.</p>
                </div>
              )}
            </div>
          </aside>
        </div>
      )}

      {/* ==================================================================== */}
      {/* 3. TAB 2: WEATHER CATCHMENTS & MANUAL THREAT OVERRIDE */}
      {/* ==================================================================== */}
      {activeTab === 'weather' && (
        <div className="flex-1 p-4 sm:p-6 max-w-5xl mx-auto w-full overflow-y-auto space-y-6">
          <div>
            <h2 className="text-xl font-black text-slate-900 tracking-tight flex items-center gap-2">
              <CloudRain className="w-6 h-6 text-blue-600" />
              <span>Hydrological Catchments & Threat Level Overrides</span>
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Inspect OpenWeatherMap rainfall rates and manually escalate/de-escalate hazard polygons.
            </p>
          </div>

          {weatherNotice && (
            <div className="p-3 bg-blue-50 border border-blue-200 text-blue-800 text-xs font-bold rounded-xl flex items-center gap-2">
              <Sparkles className="w-4 h-4 flex-shrink-0" />
              <span>{weatherNotice}</span>
            </div>
          )}

          {/* Override Form */}
          <form
            onSubmit={handleWeatherOverride}
            className="p-5 bg-white rounded-2xl border border-slate-200 shadow-sm space-y-4"
          >
            <h3 className="font-bold text-sm text-slate-900">Execute Hazard Zone Override</h3>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">Select Flood Zone</label>
                <select
                  value={overrideZoneId}
                  onChange={(e) => setOverrideZoneId(e.target.value)}
                  className="w-full p-2.5 bg-slate-50 border border-slate-300 rounded-xl text-xs font-medium text-slate-900"
                >
                  <option value="">-- Choose Basin --</option>
                  {mapState.flood_zones.map((z) => (
                    <option key={z.id} value={z.id}>
                      {z.name} ({z.threat_level} - {z.rainfall_mmh} mm/h)
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">New Threat Level</label>
                <select
                  value={overrideThreat}
                  onChange={(e) => setOverrideThreat(e.target.value)}
                  className="w-full p-2.5 bg-slate-50 border border-slate-300 rounded-xl text-xs font-bold text-slate-900"
                >
                  <option value="SAFE">SAFE (Routine)</option>
                  <option value="WATCH">WATCH (Elevated)</option>
                  <option value="WARNING">WARNING (Severe)</option>
                  <option value="EVACUATE">EVACUATE (Mandatory)</option>
                </select>
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">
                  Simulated Rainfall mm/h (Optional)
                </label>
                <input
                  type="number"
                  step="0.1"
                  value={overrideRainfall}
                  onChange={(e) => setOverrideRainfall(e.target.value)}
                  placeholder="e.g. 115.5"
                  className="w-full p-2.5 bg-slate-50 border border-slate-300 rounded-xl text-xs font-mono text-slate-900"
                />
              </div>
            </div>

            <button
              type="submit"
              disabled={overriding || !overrideZoneId}
              className="py-2.5 px-6 rounded-xl bg-slate-900 hover:bg-slate-800 disabled:opacity-50 text-white text-xs font-bold shadow-md transition-all flex items-center gap-2"
            >
              {overriding ? (
                <span className="w-4 h-4 border-2 border-white border-t-transparent rounded-full animate-spin" />
              ) : (
                <>
                  <AlertTriangle className="w-4 h-4 text-amber-400" />
                  <span>Broadcast Weather Threat Override</span>
                </>
              )}
            </button>
          </form>

          {/* Zones Summary Grid */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
            {mapState.flood_zones.map((zone) => (
              <div
                key={zone.id}
                className="p-4 bg-white rounded-2xl border border-slate-200 shadow-sm space-y-2"
              >
                <div className="flex items-center justify-between">
                  <h4 className="font-bold text-xs text-slate-900">{zone.name}</h4>
                  <span
                    className={`text-[10px] font-black uppercase px-2 py-0.5 rounded text-white ${
                      zone.threat_level === 'EVACUATE'
                        ? 'bg-red-600'
                        : zone.threat_level === 'WARNING'
                        ? 'bg-orange-500'
                        : zone.threat_level === 'WATCH'
                        ? 'bg-amber-500'
                        : 'bg-emerald-600'
                    }`}
                  >
                    {zone.threat_level}
                  </span>
                </div>

                <div className="flex items-center justify-between text-xs text-slate-600 font-medium">
                  <span>Precipitation Rate:</span>
                  <span className="font-mono font-bold text-slate-900">{zone.rainfall_mmh} mm/h</span>
                </div>

                <p className="text-[11px] text-slate-400 font-mono">
                  Updated: {new Date(zone.updated_at).toLocaleString()}
                </p>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* ==================================================================== */}
      {/* 4. TAB 3: PERSONNEL & RBAC */}
      {/* ==================================================================== */}
      {activeTab === 'rbac' && <RbacManagementTab />}

      {/* ==================================================================== */}
      {/* 5. TAB 4: IMMUTABLE AUDIT TRAIL */}
      {/* ==================================================================== */}
      {activeTab === 'audit' && <AuditLogTab />}

      {/* Media Inspection & Rescue Lead Dispatch Modal */}
      <TicketInspectorModal
        isOpen={isInspectorOpen}
        onClose={() => setIsInspectorOpen(false)}
        ticket={inspectorTicket}
        onTicketUpdated={(updated) => {
          setMapState((prev) => ({
            ...prev,
            active_sos: prev.active_sos.map((t) => (t.id === updated.id ? updated : t)),
          }));
        }}
      />
    </div>
  );
}
