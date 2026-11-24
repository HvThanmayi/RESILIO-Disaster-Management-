import React, { useState, useEffect, useCallback } from 'react';
import { useAuth } from '../shared/AuthContext';
import { useLiveSocket } from '../shared/useLiveSocket';
import RevocationModal from './RevocationModal';
import {
  Compass,
  Navigation,
  LogOut,
  Clock,
  Radio,
  ExternalLink,
  CheckCircle,
  Truck,
  HeartHandshake,
  Image as ImageIcon,
  MessageSquare,
  AlertTriangle,
  RefreshCw,
  X,
  Phone,
} from 'lucide-react';

export default function RescueLeadConsole() {
  const { user, token, logout } = useAuth();
  const { isConnected, subscribe } = useLiveSocket();

  const [missions, setMissions] = useState([]);
  const [loading, setLoading] = useState(false);
  const [selectedPhoto, setSelectedPhoto] = useState(null);
  const [fieldNote, setFieldNote] = useState({});
  const [updatingId, setUpdatingId] = useState(null);
  const [feedback, setFeedback] = useState('');

  // Revocation Lockout State
  const [isRevoked, setIsRevoked] = useState(false);

  // 1. Fetch Active Missions Assigned to this Rescue Lead
  const fetchMissions = useCallback(async () => {
    if (!token) return;
    setLoading(true);
    try {
      const res = await fetch('/api/v1/map/state');
      if (res.ok) {
        const data = await res.json();
        // Filter active tickets assigned to this logged-in Rescue Lead
        const myMissions = (data.active_sos || []).filter(
          (ticket) => String(ticket.assigned_rescue_id) === String(user?.id)
        );
        setMissions(myMissions);
      }
    } catch (err) {
      console.warn('Failed to fetch assigned missions:', err);
    } finally {
      setLoading(false);
    }
  }, [token, user]);

  useEffect(() => {
    fetchMissions();
  }, [fetchMissions]);

  // 2. Real-Time WebSocket Event Subscriptions
  useEffect(() => {
    const unsubUpdated = subscribe('SOS_UPDATED', (ticket) => {
      if (String(ticket.assigned_rescue_id) === String(user?.id)) {
        setMissions((prev) => {
          const exists = prev.some((m) => m.id === ticket.id);
          if (exists) {
            return prev.map((m) => (m.id === ticket.id ? ticket : m));
          } else {
            return [ticket, ...prev];
          }
        });
      } else {
        // If unassigned or transferred away, remove from this lead's list
        setMissions((prev) => prev.filter((m) => m.id !== ticket.id));
      }
    });

    const unsubResolved = subscribe('SOS_RESOLVED', (data) => {
      setMissions((prev) => prev.filter((m) => m.id !== data.ticket_id));
    });

    const unsubRevoked = subscribe('ACCESS_REVOKED', (payload) => {
      const targetId = payload?.target_user_id || payload?.data?.target_user_id;
      if (user && String(user.id) === String(targetId)) {
        setIsRevoked(true);
      }
    });

    return () => {
      unsubUpdated();
      unsubResolved();
      unsubRevoked();
    };
  }, [subscribe, user]);

  // 3. Sequential Mission Status Progression Handler
  const handleUpdateStatus = async (ticketId, nextStatus) => {
    setUpdatingId(ticketId);
    setFeedback('');

    const noteText = fieldNote[ticketId] || '';

    try {
      const res = await fetch(`/api/v1/sos/${ticketId}/status`, {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          status: nextStatus,
          note: noteText,
        }),
      });

      if (!res.ok) {
        const err = await res.json();
        throw new Error(err.detail || 'Status transition failed.');
      }

      const updated = await res.json();
      setFeedback(`Mission status successfully updated to ${nextStatus}.`);

      if (nextStatus === 'RESCUED' || updated.status === 'RESOLVED') {
        setMissions((prev) => prev.filter((m) => m.id !== ticketId));
      } else {
        setMissions((prev) => prev.map((m) => (m.id === ticketId ? updated : m)));
      }

      // Clear note
      setFieldNote((prev) => ({ ...prev, [ticketId]: '' }));
    } catch (err) {
      setFeedback('Error: ' + err.message);
    } finally {
      setUpdatingId(null);
    }
  };

  return (
    <div className="min-h-screen w-screen bg-background flex flex-col font-sans">
      {/* Real-time Revocation Lockout Modal */}
      <RevocationModal isOpen={isRevoked} />

      {/* Header */}
      <header className="bg-slate-900 text-white px-4 py-3 flex items-center justify-between shadow-md sticky top-0 z-20">
        <div className="flex items-center gap-3">
          <div className="w-8 h-8 rounded-lg bg-blue-600 flex items-center justify-center font-black text-white text-sm">
            R
          </div>
          <div>
            <h1 className="text-sm font-black tracking-tight leading-none">
              Field Rescue Lead Console
            </h1>
            <p className="text-[11px] text-blue-400 font-mono font-bold">
              Badge: {user?.official_id || 'RES-OFFICER'} ({user?.contact})
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2">
          <div className="flex items-center gap-1.5 bg-slate-800 px-2.5 py-1 rounded-full text-[10px] font-bold text-slate-300">
            <span
              className={`w-2 h-2 rounded-full ${
                isConnected ? 'bg-emerald-400 animate-pulse' : 'bg-red-500'
              }`}
            />
            <span className="hidden sm:inline">{isConnected ? 'Field Radio Active' : 'Connecting'}</span>
          </div>

          <button
            onClick={logout}
            className="flex items-center gap-1 px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-xs font-bold text-slate-200 transition-colors"
          >
            <LogOut className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">Sign Out</span>
          </button>
        </div>
      </header>

      {/* Main Content Area */}
      <main className="flex-1 max-w-3xl w-full mx-auto p-4 sm:p-6 space-y-4">
        {/* Missions Summary Bar */}
        <div className="flex items-center justify-between bg-white p-4 rounded-2xl border border-slate-200 shadow-sm">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-blue-50 text-blue-600 flex items-center justify-center">
              <Compass className="w-5 h-5 animate-spin-slow" />
            </div>
            <div>
              <h2 className="text-sm font-black text-slate-900 uppercase tracking-wide">
                Assigned Extraction Missions
              </h2>
              <p className="text-xs text-slate-500">
                {missions.length} active extraction ticket{missions.length === 1 ? '' : 's'} assigned to your unit
              </p>
            </div>
          </div>

          <button
            onClick={fetchMissions}
            className="p-2 rounded-xl border border-slate-300 text-slate-600 hover:bg-slate-50 transition-colors"
            title="Refresh Missions"
          >
            <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
          </button>
        </div>

        {feedback && (
          <div className="p-3 bg-blue-50 border border-blue-200 text-blue-900 rounded-xl text-xs font-semibold flex items-center gap-2">
            <Radio className="w-4 h-4 flex-shrink-0 text-blue-600" />
            <span>{feedback}</span>
          </div>
        )}

        {/* Assigned Mission Cards List */}
        <div className="space-y-4">
          {missions.map((mission) => {
            const navUrl = `https://www.google.com/maps/dir/?api=1&destination=${mission.lat},${mission.lng}`;
            const isUpdating = updatingId === mission.id;

            return (
              <div
                key={mission.id}
                className="bg-white rounded-3xl border-2 border-slate-200 shadow-md p-5 space-y-4 transition-all"
              >
                {/* Mission Status Top Bar */}
                <div className="flex items-center justify-between border-b border-slate-100 pb-3">
                  <div className="flex items-center gap-2">
                    <span className="text-[10px] font-black uppercase px-2.5 py-1 rounded-full bg-red-600 text-white tracking-wider">
                      {mission.status}
                    </span>
                    <span
                      className={`text-[10px] font-mono font-bold px-2 py-0.5 rounded ${
                        mission.gps_source === 'LIVE_GPS'
                          ? 'bg-emerald-100 text-emerald-800'
                          : 'bg-amber-100 text-amber-800'
                      }`}
                    >
                      {mission.gps_source}
                    </span>
                  </div>

                  <span className="text-xs font-mono text-slate-400">
                    ID: {String(mission.id).slice(0, 8)}...
                  </span>
                </div>

                {/* Victim Location & Coordinates Box */}
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 p-3 bg-slate-50 rounded-2xl border border-slate-200">
                  <div className="space-y-0.5">
                    <span className="text-[10px] font-bold uppercase tracking-wider text-slate-500 block">
                      Target Coordinates
                    </span>
                    <span className="text-sm font-mono font-black text-slate-900">
                      {mission.lat.toFixed(5)}, {mission.lng.toFixed(5)}
                    </span>
                  </div>

                  <a
                    href={navUrl}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center justify-center gap-2 py-2 px-4 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold shadow-md shadow-blue-500/20 transition-all self-start sm:self-auto"
                  >
                    <Navigation className="w-3.5 h-3.5" />
                    <span>Turn-by-Turn Navigation &rarr;</span>
                  </a>
                </div>

                {/* Live Field Photo Thumbnail & Situation Note */}
                <div className="flex gap-4">
                  {mission.media_url ? (
                    <div
                      onClick={() => setSelectedPhoto(mission.media_url)}
                      className="w-24 h-24 rounded-2xl overflow-hidden border border-slate-300 bg-slate-900 flex-shrink-0 cursor-pointer relative group"
                    >
                      <img
                        src={mission.media_url}
                        alt="Victim Field Scene"
                        className="w-full h-full object-cover group-hover:scale-105 transition-transform"
                      />
                      <div className="absolute inset-0 bg-black/40 flex items-center justify-center text-white opacity-0 group-hover:opacity-100 transition-opacity">
                        <ImageIcon className="w-5 h-5" />
                      </div>
                    </div>
                  ) : (
                    <div className="w-24 h-24 rounded-2xl bg-slate-100 border border-slate-200 flex-shrink-0 flex items-center justify-center text-slate-400 text-[10px] text-center p-2 font-medium">
                      No Photo Available
                    </div>
                  )}

                  <div className="flex-1 space-y-1">
                    <span className="text-[10px] font-bold uppercase tracking-wider text-slate-500">
                      Distress Situation
                    </span>
                    <p className="text-xs text-slate-800 font-medium leading-relaxed">
                      {mission.note || 'Urgent distress signal. No specific notes provided.'}
                    </p>
                  </div>
                </div>

                {/* Field Progress Notes Input */}
                <div className="space-y-1">
                  <label className="block text-[11px] font-bold text-slate-700">
                    Field Progress Note (Optional)
                  </label>
                  <input
                    type="text"
                    value={fieldNote[mission.id] || ''}
                    onChange={(e) =>
                      setFieldNote((prev) => ({ ...prev, [mission.id]: e.target.value }))
                    }
                    placeholder="e.g. Navigating flood depth 1.1m; rescue boat deployed."
                    className="w-full px-3 py-2 bg-slate-50 border border-slate-300 rounded-xl text-xs text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-500"
                  />
                </div>

                {/* Sequential Mission Progression Controls */}
                <div className="pt-2 border-t border-slate-100">
                  <span className="text-[10px] font-bold uppercase tracking-wider text-slate-500 block mb-2">
                    Action Required: Transition Mission Status
                  </span>

                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                    {/* 1. DISPATCHED -> EN_ROUTE */}
                    <button
                      onClick={() => handleUpdateStatus(mission.id, 'EN_ROUTE')}
                      disabled={isUpdating || mission.status === 'EN_ROUTE' || mission.status === 'ON_SCENE'}
                      className={`py-2.5 px-3 rounded-xl text-xs font-bold transition-all flex items-center justify-center gap-1.5 ${
                        mission.status === 'DISPATCHED'
                          ? 'bg-blue-600 hover:bg-blue-700 text-white shadow-md'
                          : 'bg-slate-100 text-slate-400 cursor-not-allowed'
                      }`}
                    >
                      <Truck className="w-3.5 h-3.5" />
                      <span>1. Mark En Route</span>
                    </button>

                    {/* 2. EN_ROUTE -> ON_SCENE */}
                    <button
                      onClick={() => handleUpdateStatus(mission.id, 'ON_SCENE')}
                      disabled={isUpdating || mission.status !== 'EN_ROUTE'}
                      className={`py-2.5 px-3 rounded-xl text-xs font-bold transition-all flex items-center justify-center gap-1.5 ${
                        mission.status === 'EN_ROUTE'
                          ? 'bg-amber-500 hover:bg-amber-600 text-white shadow-md'
                          : 'bg-slate-100 text-slate-400 cursor-not-allowed'
                      }`}
                    >
                      <Navigation className="w-3.5 h-3.5" />
                      <span>2. Mark On Scene</span>
                    </button>

                    {/* 3. ON_SCENE -> RESCUED */}
                    <button
                      onClick={() => handleUpdateStatus(mission.id, 'RESCUED')}
                      disabled={isUpdating || mission.status !== 'ON_SCENE'}
                      className={`py-2.5 px-3 rounded-xl text-xs font-bold transition-all flex items-center justify-center gap-1.5 ${
                        mission.status === 'ON_SCENE'
                          ? 'bg-emerald-600 hover:bg-emerald-700 text-white shadow-md'
                          : 'bg-slate-100 text-slate-400 cursor-not-allowed'
                      }`}
                    >
                      <HeartHandshake className="w-3.5 h-3.5" />
                      <span>3. Confirm Rescued</span>
                    </button>
                  </div>
                </div>
              </div>
            );
          })}

          {missions.length === 0 && (
            <div className="p-12 text-center bg-white rounded-3xl border border-slate-200 shadow-sm space-y-3">
              <div className="w-12 h-12 rounded-full bg-emerald-100 text-emerald-600 flex items-center justify-center mx-auto">
                <CheckCircle className="w-6 h-6" />
              </div>
              <h3 className="font-bold text-sm text-slate-800">No Pending Extraction Missions</h3>
              <p className="text-xs text-slate-500 max-w-sm mx-auto">
                Standing by for mission assignment from Central Command (ADM-*). Maintain radio readiness.
              </p>
            </div>
          )}
        </div>
      </main>

      {/* Photo Zoom Lightbox Modal */}
      {selectedPhoto && (
        <div
          onClick={() => setSelectedPhoto(null)}
          className="fixed inset-0 z-50 bg-black/85 backdrop-blur-md flex items-center justify-center p-4 cursor-pointer"
        >
          <div className="relative max-w-2xl max-h-[85vh] rounded-2xl overflow-hidden border border-white/20">
            <img src={selectedPhoto} alt="Zoomed Scene" className="w-full h-full object-contain" />
            <button
              onClick={() => setSelectedPhoto(null)}
              className="absolute top-3 right-3 w-8 h-8 rounded-full bg-black/70 text-white flex items-center justify-center"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
