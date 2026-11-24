import React, { useState, useEffect, useCallback } from 'react';
import { ScrollText, Search, RefreshCw, Lock, Clock, Shield } from 'lucide-react';
import { useAuth } from '../shared/AuthContext';

export default function AuditLogTab() {
  const { token } = useAuth();
  const [logs, setLogs] = useState([]);
  const [loading, setLoading] = useState(false);
  const [search, setSearch] = useState('');

  const fetchLogs = useCallback(async () => {
    if (!token) return;
    setLoading(true);
    try {
      const res = await fetch('/api/v1/admin/audit-logs?limit=100', {
        headers: { Authorization: `Bearer ${token}` },
      });
      if (res.ok) {
        const data = await res.json();
        setLogs(data);
      }
    } catch (err) {
      console.warn('Failed to fetch audit logs:', err);
    } finally {
      setLoading(false);
    }
  }, [token]);

  useEffect(() => {
    fetchLogs();
  }, [fetchLogs]);

  const filteredLogs = logs.filter((log) => {
    const s = search.toLowerCase();
    return (
      log.action.toLowerCase().includes(s) ||
      log.target_id.toLowerCase().includes(s) ||
      log.actor_role.toLowerCase().includes(s) ||
      (log.actor_id && log.actor_id.toLowerCase().includes(s))
    );
  });

  return (
    <div className="p-4 sm:p-6 max-w-6xl mx-auto space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h2 className="text-xl font-black text-slate-900 tracking-tight flex items-center gap-2">
            <ScrollText className="w-6 h-6 text-blue-600" />
            <span>Immutable Compliance Audit Trail</span>
          </h2>
          <p className="text-xs text-slate-500 mt-0.5">
            Cryptographically sealed, append-only ledger enforced by database immutability triggers.
          </p>
        </div>

        <button
          onClick={fetchLogs}
          className="flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-slate-300 text-xs font-bold text-slate-700 hover:bg-slate-50 transition-colors self-start sm:self-auto"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
          <span>Refresh Trail</span>
        </button>
      </div>

      {/* Tamper-Proof Notice */}
      <div className="p-3 bg-slate-100 rounded-2xl border border-slate-200 flex items-center justify-between text-xs text-slate-700">
        <div className="flex items-center gap-2 font-medium">
          <Lock className="w-4 h-4 text-emerald-600 flex-shrink-0" />
          <span>PostgreSQL Trigger Guard: UPDATE and DELETE operations are unconditionally rejected.</span>
        </div>
        <span className="text-[10px] font-mono font-bold bg-white px-2 py-0.5 rounded shadow-sm">
          SRID 4326 + WGS 84
        </span>
      </div>

      {/* Search Input */}
      <div className="relative">
        <Search className="w-4 h-4 absolute left-3 top-3 text-slate-400" />
        <input
          type="text"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Filter audit actions (e.g. USER_REVOKED, MISSION_ASSIGNED, WEATHER_OVERRIDE)..."
          className="w-full pl-9 pr-3 py-2 bg-white border border-slate-300 rounded-xl text-xs text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-500"
        />
      </div>

      {/* Logs Table */}
      <div className="bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs font-sans">
            <thead className="bg-slate-50 border-b border-slate-200 text-slate-500 uppercase tracking-wider font-bold">
              <tr>
                <th className="py-3 px-4">Timestamp (UTC)</th>
                <th className="py-3 px-4">Actor Role</th>
                <th className="py-3 px-4">Action Type</th>
                <th className="py-3 px-4">Target Resource / Entity</th>
                <th className="py-3 px-4">Actor UUID</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 font-medium text-slate-800">
              {filteredLogs.map((log) => {
                const isCritical = log.action.includes('REVOKE') || log.action.includes('EVACUATE');

                return (
                  <tr key={log.id} className="hover:bg-slate-50/70 transition-colors">
                    <td className="py-3 px-4 font-mono text-slate-500 text-[11px] whitespace-nowrap">
                      <span className="flex items-center gap-1">
                        <Clock className="w-3 h-3 text-slate-400" />
                        {new Date(log.timestamp).toLocaleString()}
                      </span>
                    </td>

                    <td className="py-3 px-4">
                      <span
                        className={`inline-flex items-center gap-1 px-2 py-0.5 rounded text-[10px] font-bold uppercase ${
                          log.actor_role === 'ADMIN'
                            ? 'bg-purple-100 text-purple-800'
                            : 'bg-blue-100 text-blue-800'
                        }`}
                      >
                        <Shield className="w-2.5 h-2.5" />
                        {log.actor_role}
                      </span>
                    </td>

                    <td className="py-3 px-4">
                      <span
                        className={`font-mono font-bold text-[11px] px-2 py-0.5 rounded ${
                          isCritical
                            ? 'bg-red-100 text-red-800'
                            : 'bg-slate-100 text-slate-800'
                        }`}
                      >
                        {log.action}
                      </span>
                    </td>

                    <td className="py-3 px-4 font-mono text-slate-700 text-xs truncate max-w-xs">
                      {log.target_id}
                    </td>

                    <td className="py-3 px-4 font-mono text-slate-400 text-[10px] truncate max-w-[120px]">
                      {log.actor_id || 'System'}
                    </td>
                  </tr>
                );
              })}

              {filteredLogs.length === 0 && (
                <tr>
                  <td colSpan={5} className="py-8 text-center text-slate-400 text-xs">
                    No audit records matching search filter.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
