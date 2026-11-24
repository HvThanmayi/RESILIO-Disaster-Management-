import React, { useState, useEffect } from 'react';
import {
  X,
  Navigation,
  Clock,
  UserCheck,
  Send,
  ExternalLink,
  ShieldAlert,
  Image as ImageIcon,
  CheckCircle2,
  AlertTriangle,
} from 'lucide-react';
import { useAuth } from '../shared/AuthContext';

export default function TicketInspectorModal({ isOpen, onClose, ticket, onTicketUpdated }) {
  const { token } = useAuth();
  const [rescueLeads, setRescueLeads] = useState([]);
  const [selectedLeadId, setSelectedLeadId] = useState('');
  const [assigning, setAssigning] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [photoZoom, setPhotoZoom] = useState(false);

  // Fetch active Rescue Leads directory for assignment dropdown
  useEffect(() => {
    if (!isOpen || !token) return;

    fetch('/api/v1/admin/users?role=RESCUE_LEAD&status=ACTIVE', {
      headers: { Authorization: `Bearer ${token}` },
    })
      .then((res) => (res.ok ? res.json() : []))
      .then((data) => {
        setRescueLeads(data);
        if (ticket?.assigned_rescue_id) {
          setSelectedLeadId(ticket.assigned_rescue_id);
        } else if (data.length > 0) {
          setSelectedLeadId(data[0].id);
        }
      })
      .catch((err) => console.warn('Failed to load rescue leads:', err));
  }, [isOpen, token, ticket]);

  if (!isOpen || !ticket) return null;

  const handleDispatch = async () => {
    if (!selectedLeadId) {
      setErrorMsg('Please select an active Rescue Lead.');
      return;
    }
    setAssigning(true);
    setErrorMsg('');

    try {
      const res = await fetch(`/api/v1/sos/${ticket.id}/assign`, {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ rescue_lead_id: selectedLeadId }),
      });

      if (!res.ok) {
        const err = await res.json();
        throw new Error(err.detail || 'Dispatch assignment failed');
      }

      const updated = await res.json();
      if (onTicketUpdated) onTicketUpdated(updated);
      onClose();
    } catch (err) {
      setErrorMsg(err.message);
    } finally {
      setAssigning(false);
    }
  };

  const navUrl = `https://www.google.com/maps/dir/?api=1&destination=${ticket.lat},${ticket.lng}`;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/70 backdrop-blur-sm animate-fade-in">
      <div className="w-full max-w-2xl bg-white rounded-3xl shadow-2xl border border-slate-200 overflow-hidden flex flex-col max-h-[92vh]">
        {/* Header */}
        <div className="p-4 bg-slate-900 text-white flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-lg bg-red-600 flex items-center justify-center text-white font-bold">
              SOS
            </div>
            <div>
              <h3 className="font-black text-sm tracking-wide uppercase">
                Distress Signal Inspector & Unit Dispatch
              </h3>
              <p className="text-[11px] text-slate-400 font-mono">
                Ticket ID: {ticket.id}
              </p>
            </div>
          </div>
          <button
            onClick={onClose}
            className="w-8 h-8 rounded-full bg-slate-800 hover:bg-slate-700 flex items-center justify-center text-slate-300 hover:text-white transition-colors"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Modal Content */}
        <div className="p-5 sm:p-6 overflow-y-auto space-y-5">
          {errorMsg && (
            <div className="p-3 bg-red-50 border border-red-200 text-red-700 rounded-xl text-xs font-semibold flex items-center gap-2">
              <AlertTriangle className="w-4 h-4 flex-shrink-0" />
              <span>{errorMsg}</span>
            </div>
          )}

          {/* Top Status & Telemetry Strip */}
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 text-xs font-medium">
            <div className="p-2.5 bg-slate-50 rounded-xl border border-slate-200">
              <span className="text-[10px] uppercase font-bold text-slate-600 block">Status</span>
              <span className="font-bold text-red-600 uppercase">{ticket.status}</span>
            </div>

            <div className="p-2.5 bg-slate-50 rounded-xl border border-slate-200">
              <span className="text-[10px] uppercase font-bold text-slate-600 block">GPS Reliability</span>
              <span className={`font-mono text-[11px] font-bold ${ticket.gps_source === 'LIVE_GPS' ? 'text-emerald-600' : 'text-amber-600'}`}>
                {ticket.gps_source}
              </span>
            </div>

            <div className="p-2.5 bg-slate-50 rounded-xl border border-slate-200">
              <span className="text-[10px] uppercase font-bold text-slate-600 block">Received At</span>
              <span className="text-[11px] font-mono text-slate-700 truncate block">
                {ticket.created_at ? new Date(ticket.created_at).toLocaleTimeString() : 'Recent'}
              </span>
            </div>

            <div className="p-2.5 bg-slate-50 rounded-xl border border-slate-200">
              <span className="text-[10px] uppercase font-bold text-slate-600 block">Coordinates</span>
              <a
                href={navUrl}
                target="_blank"
                rel="noreferrer"
                className="text-[11px] font-mono text-blue-600 hover:underline flex items-center gap-1 font-bold"
              >
                <span>{ticket.lat.toFixed(4)}, {ticket.lng.toFixed(4)}</span>
                <ExternalLink className="w-3 h-3" />
              </a>
            </div>
          </div>

          {/* Media Verification Box */}
          <div>
            <label className="block text-xs font-bold text-slate-700 mb-1.5 flex items-center gap-1.5">
              <ImageIcon className="w-3.5 h-3.5 text-blue-600" />
              <span>Live-Captured Field Camera Media (Canvas Compressed)</span>
            </label>

            {ticket.media_url ? (
              <div className="relative rounded-2xl overflow-hidden border border-slate-300 bg-slate-900 group">
                <img
                  src={ticket.media_url}
                  alt="Citizen Field Verification"
                  onClick={() => setPhotoZoom(!photoZoom)}
                  className={`w-full object-cover transition-all cursor-zoom-in ${photoZoom ? 'max-h-[500px]' : 'max-h-64'}`}
                />
                <div className="absolute bottom-2 left-2 bg-black/70 backdrop-blur-md px-2.5 py-1 rounded text-white text-[10px] font-mono">
                  TAP IMAGE TO {photoZoom ? 'SHRINK' : 'ZOOM'}
                </div>
              </div>
            ) : (
              <div className="p-8 text-center bg-slate-100 rounded-2xl border border-dashed border-slate-300 text-slate-400 text-xs">
                No camera image attached to this distress signal.
              </div>
            )}
          </div>

          {/* Citizen Note */}
          <div>
            <label className="block text-xs font-bold text-slate-700 mb-1">
              Distress Description & Hazmat / Trapped Info
            </label>
            <div className="p-3 bg-slate-50 rounded-xl border border-slate-200 text-xs text-slate-800 leading-relaxed font-medium">
              {ticket.note || 'No descriptive notes provided by reporting citizen.'}
            </div>
          </div>

          {/* Rescue Lead Assignment Form */}
          <div className="p-4 bg-blue-50/70 border border-blue-200 rounded-2xl space-y-3">
            <div className="flex items-center gap-2">
              <UserCheck className="w-4 h-4 text-blue-600" />
              <h4 className="font-bold text-xs text-blue-950 uppercase tracking-wider">
                Assign Certified Rescue Lead
              </h4>
            </div>

            <div>
              <label className="block text-[11px] font-bold text-blue-900 mb-1">
                Select Active Field Rescue Lead (RES-*)
              </label>
              <select
                value={selectedLeadId}
                onChange={(e) => setSelectedLeadId(e.target.value)}
                className="w-full p-2.5 bg-white border border-blue-300 rounded-xl text-xs font-medium text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-500"
              >
                {rescueLeads.map((lead) => (
                  <option key={lead.id} value={lead.id}>
                    {lead.official_id} — {lead.contact} ({lead.status})
                  </option>
                ))}
              </select>
            </div>
          </div>
        </div>

        {/* Modal Footer */}
        <div className="p-4 bg-slate-50 border-t border-slate-200 flex items-center justify-between">
          <a
            href={navUrl}
            target="_blank"
            rel="noreferrer"
            className="text-xs font-bold text-blue-600 hover:text-blue-800 flex items-center gap-1.5"
          >
            <Navigation className="w-3.5 h-3.5" />
            <span>Open Navigation Map</span>
          </a>

          <div className="flex items-center gap-2">
            <button
              onClick={onClose}
              className="py-2 px-4 rounded-xl text-xs font-bold text-slate-600 hover:text-slate-800 transition-colors"
            >
              Close
            </button>
            <button
              onClick={handleDispatch}
              disabled={assigning}
              className="py-2.5 px-5 rounded-xl bg-blue-600 hover:bg-blue-700 active:bg-blue-800 disabled:opacity-60 text-white text-xs font-bold shadow-md shadow-blue-500/20 flex items-center gap-2 transition-all"
            >
              {assigning ? (
                <span className="w-3.5 h-3.5 border-2 border-white border-t-transparent rounded-full animate-spin" />
              ) : (
                <>
                  <Send className="w-3.5 h-3.5" />
                  <span>Dispatch Mission</span>
                </>
              )}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
