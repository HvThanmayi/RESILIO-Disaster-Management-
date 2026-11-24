import React, { useState, useEffect, useCallback } from 'react';
import {
  ShieldAlert,
  UserCheck,
  Shield,
  UserX,
  AlertTriangle,
  RefreshCw,
  Search,
  Lock,
  CheckCircle,
} from 'lucide-react';
import { useAuth } from '../shared/AuthContext';

export default function RbacManagementTab() {
  const { token, user: currentAdmin } = useAuth();
  const [users, setUsers] = useState([]);
  const [loading, setLoading] = useState(false);
  const [searchTerm, setSearchTerm] = useState('');
  const [roleFilter, setRoleFilter] = useState('ALL'); // 'ALL' | 'ADMIN' | 'RESCUE_LEAD'

  // Revocation Confirmation State
  const [targetRevokeUser, setTargetRevokeUser] = useState(null);
  const [revoking, setRevoking] = useState(false);
  const [feedback, setFeedback] = useState({ type: '', message: '' });

  const fetchUsers = useCallback(async () => {
    if (!token) return;
    setLoading(true);
    setFeedback({ type: '', message: '' });
    try {
      const res = await fetch('/api/v1/admin/users', {
        headers: { Authorization: `Bearer ${token}` },
      });
      if (res.ok) {
        const data = await res.json();
        setUsers(data);
      }
    } catch (err) {
      setFeedback({ type: 'error', message: 'Failed to fetch user directory.' });
    } finally {
      setLoading(false);
    }
  }, [token]);

  useEffect(() => {
    fetchUsers();
  }, [fetchUsers]);

  const confirmRevoke = async () => {
    if (!targetRevokeUser) return;
    setRevoking(true);
    setFeedback({ type: '', message: '' });

    try {
      const res = await fetch(`/api/v1/admin/users/${targetRevokeUser.id}/revoke`, {
        method: 'PATCH',
        headers: { Authorization: `Bearer ${token}` },
      });
      const data = await res.json();

      if (!res.ok) {
        throw new Error(data.detail || 'Revocation failed.');
      }

      setFeedback({
        type: 'success',
        message: `Account ${targetRevokeUser.official_id || targetRevokeUser.contact} has been successfully REVOKED. WebSocket kill-switch broadcasted.`,
      });

      // Update state locally
      setUsers((prev) =>
        prev.map((u) => (u.id === targetRevokeUser.id ? { ...u, status: 'REVOKED' } : u))
      );
      setTargetRevokeUser(null);
    } catch (err) {
      setFeedback({ type: 'error', message: err.message });
    } finally {
      setRevoking(false);
    }
  };

  const filteredUsers = users.filter((u) => {
    const matchesRole = roleFilter === 'ALL' || u.role === roleFilter;
    const matchesSearch =
      (u.official_id && u.official_id.toLowerCase().includes(searchTerm.toLowerCase())) ||
      (u.contact && u.contact.toLowerCase().includes(searchTerm.toLowerCase()));
    return matchesRole && matchesSearch;
  });

  return (
    <div className="p-4 sm:p-6 max-w-6xl mx-auto space-y-6">
      {/* Header and Controls */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h2 className="text-xl font-black text-slate-900 tracking-tight flex items-center gap-2">
            <Shield className="w-6 h-6 text-blue-600" />
            <span>Personnel & Role-Based Access Control</span>
          </h2>
          <p className="text-xs text-slate-500 mt-0.5">
            Manage official credentials, enforce instant kill-switch revocation, and monitor account status.
          </p>
        </div>

        <button
          onClick={fetchUsers}
          className="flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-slate-300 text-xs font-bold text-slate-700 hover:bg-slate-50 transition-colors self-start sm:self-auto"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
          <span>Refresh Directory</span>
        </button>
      </div>

      {feedback.message && (
        <div
          className={`p-3 rounded-xl text-xs font-semibold flex items-center gap-2 ${
            feedback.type === 'success'
              ? 'bg-emerald-50 text-emerald-800 border border-emerald-200'
              : 'bg-red-50 text-red-800 border border-red-200'
          }`}
        >
          {feedback.type === 'success' ? (
            <CheckCircle className="w-4 h-4 flex-shrink-0" />
          ) : (
            <AlertTriangle className="w-4 h-4 flex-shrink-0" />
          )}
          <span>{feedback.message}</span>
        </div>
      )}

      {/* Filter and Search Bar */}
      <div className="flex flex-col sm:flex-row gap-3">
        <div className="relative flex-1">
          <Search className="w-4 h-4 absolute left-3 top-3 text-slate-400" />
          <input
            type="text"
            value={searchTerm}
            onChange={(e) => setSearchTerm(e.target.value)}
            placeholder="Search by badge ID (e.g. RES-2001) or phone/email..."
            className="w-full pl-9 pr-3 py-2 bg-white border border-slate-300 rounded-xl text-xs text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-500"
          />
        </div>

        <div className="flex gap-1.5 bg-slate-100 p-1 rounded-xl text-xs font-bold self-start">
          {['ALL', 'ADMIN', 'RESCUE_LEAD'].map((r) => (
            <button
              key={r}
              onClick={() => setRoleFilter(r)}
              className={`px-3 py-1.5 rounded-lg transition-colors ${
                roleFilter === r ? 'bg-white text-blue-600 shadow-sm' : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              {r === 'ALL' ? 'All Roles' : r === 'ADMIN' ? 'Admins' : 'Rescue Leads'}
            </button>
          ))}
        </div>
      </div>

      {/* Personnel Table */}
      <div className="bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs font-sans">
            <thead className="bg-slate-50 border-b border-slate-200 text-slate-500 uppercase tracking-wider font-bold">
              <tr>
                <th className="py-3 px-4">Badge / Official ID</th>
                <th className="py-3 px-4">Role Tier</th>
                <th className="py-3 px-4">Contact</th>
                <th className="py-3 px-4">Account Status</th>
                <th className="py-3 px-4">Created Date</th>
                <th className="py-3 px-4 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 font-medium text-slate-800">
              {filteredUsers.map((u) => {
                const isSelf = currentAdmin && currentAdmin.id === u.id;
                const isRevoked = u.status === 'REVOKED';

                return (
                  <tr key={u.id} className="hover:bg-slate-50/70 transition-colors">
                    <td className="py-3.5 px-4 font-mono font-bold text-slate-900">
                      {u.official_id || '—'}
                      {isSelf && (
                        <span className="ml-2 px-1.5 py-0.5 rounded bg-blue-100 text-blue-700 text-[10px] font-sans">
                          You
                        </span>
                      )}
                    </td>

                    <td className="py-3.5 px-4">
                      <span
                        className={`inline-flex items-center gap-1 px-2 py-0.5 rounded text-[10px] font-bold tracking-wide uppercase ${
                          u.role === 'ADMIN'
                            ? 'bg-purple-100 text-purple-800'
                            : u.role === 'RESCUE_LEAD'
                            ? 'bg-blue-100 text-blue-800'
                            : 'bg-slate-100 text-slate-700'
                        }`}
                      >
                        {u.role === 'ADMIN' ? <Shield className="w-3 h-3" /> : <UserCheck className="w-3 h-3" />}
                        {u.role}
                      </span>
                    </td>

                    <td className="py-3.5 px-4 font-mono text-slate-600">{u.contact}</td>

                    <td className="py-3.5 px-4">
                      <span
                        className={`px-2 py-0.5 rounded font-bold text-[10px] tracking-wider uppercase ${
                          isRevoked ? 'bg-red-100 text-red-800' : 'bg-emerald-100 text-emerald-800'
                        }`}
                      >
                        {u.status}
                      </span>
                    </td>

                    <td className="py-3.5 px-4 text-slate-500 font-mono text-[11px]">
                      {new Date(u.created_at).toLocaleDateString()}
                    </td>

                    <td className="py-3.5 px-4 text-right">
                      {isRevoked ? (
                        <span className="text-[11px] font-semibold text-slate-400 italic">Revoked</span>
                      ) : isSelf ? (
                        <span className="text-[11px] font-semibold text-slate-400">Current Session</span>
                      ) : (
                        <button
                          onClick={() => setTargetRevokeUser(u)}
                          className="px-3 py-1.5 rounded-lg bg-red-50 hover:bg-red-100 text-red-600 text-xs font-bold transition-colors inline-flex items-center gap-1.5"
                        >
                          <UserX className="w-3.5 h-3.5" />
                          <span>Revoke Access</span>
                        </button>
                      )}
                    </td>
                  </tr>
                );
              })}

              {filteredUsers.length === 0 && (
                <tr>
                  <td colSpan={6} className="py-8 text-center text-slate-400 text-xs">
                    No matching personnel records found in directory.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Confirmation Revocation Modal */}
      {targetRevokeUser && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/70 backdrop-blur-sm animate-fade-in">
          <div className="max-w-md w-full bg-white rounded-3xl p-6 shadow-2xl border border-red-200 space-y-4">
            <div className="w-12 h-12 rounded-2xl bg-red-100 text-red-600 flex items-center justify-center mx-auto">
              <ShieldAlert className="w-6 h-6 animate-pulse" />
            </div>

            <div className="text-center space-y-1">
              <h3 className="text-base font-black text-slate-900 tracking-tight">
                Confirm Emergency Access Revocation?
              </h3>
              <p className="text-xs text-slate-600">
                You are about to revoke credentials for{' '}
                <strong className="text-slate-900 font-mono">
                  {targetRevokeUser.official_id || targetRevokeUser.contact}
                </strong>
                .
              </p>
            </div>

            <div className="p-3 bg-red-50 rounded-xl border border-red-200 text-xs text-red-800 space-y-1 font-medium">
              <p>&bull; Target user's JWT access token will be invalidated immediately.</p>
              <p>&bull; Live WebSocket kill-switch event will lock their screen instantly.</p>
              <p>&bull; This action is recorded in the permanent audit trail.</p>
            </div>

            <div className="grid grid-cols-2 gap-3 pt-2">
              <button
                type="button"
                onClick={() => setTargetRevokeUser(null)}
                className="py-2.5 rounded-xl border border-slate-300 text-slate-700 text-xs font-bold hover:bg-slate-50 transition-colors"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={confirmRevoke}
                disabled={revoking}
                className="py-2.5 rounded-xl bg-red-600 hover:bg-red-700 active:bg-red-800 text-white text-xs font-bold shadow-lg shadow-red-600/30 transition-all flex items-center justify-center gap-2"
              >
                {revoking ? (
                  <span className="w-4 h-4 border-2 border-white border-t-transparent rounded-full animate-spin" />
                ) : (
                  <>
                    <UserX className="w-4 h-4" />
                    <span>Confirm Revoke</span>
                  </>
                )}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
