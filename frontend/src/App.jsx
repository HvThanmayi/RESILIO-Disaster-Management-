import React from 'react';
import { AuthProvider, useAuth } from './shared/AuthContext';
import SlidingAuthPortal from './shared/SlidingAuthPortal';
import CitizenDashboard from './citizen/CitizenDashboard';
import { Shield, LogOut, Radio, UserCheck } from 'lucide-react';

function AppContent() {
  const { isAuthenticated, isCitizen, isGuest, role, user, logout } = useAuth();

  // If not authenticated, render the sliding landing card with full Leaflet map backdrop
  if (!isAuthenticated) {
    return <SlidingAuthPortal />;
  }

  // Citizens and Guest SOS users land on the CitizenDashboard
  if (isCitizen || isGuest) {
    return <CitizenDashboard />;
  }

  // Officials View (Admin & Rescue Lead)
  return (
    <div className="flex flex-col h-screen w-screen bg-background">
      <header className="bg-slate-900 text-white px-5 py-3 flex items-center justify-between shadow-md">
        <div className="flex items-center gap-3">
          <div className="w-8 h-8 rounded-lg bg-blue-600 flex items-center justify-center text-white font-black">
            R
          </div>
          <div>
            <h1 className="text-sm font-black tracking-tight leading-none">
              RESILIO Command Center — {role === 'ADMIN' ? 'Administrator' : 'Field Rescue Lead'}
            </h1>
            <p className="text-[11px] text-slate-400 font-mono">
              Badge: <span className="text-blue-400 font-bold">{user?.official_id || 'OFFICIAL'}</span> ({user?.contact})
            </p>
          </div>
        </div>

        <button
          onClick={logout}
          className="flex items-center gap-2 px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-xs font-bold text-slate-200 transition-colors"
        >
          <LogOut className="w-3.5 h-3.5" />
          <span>Sign Out</span>
        </button>
      </header>

      <main className="flex-1 flex items-center justify-center p-6 text-center">
        <div className="max-w-md p-8 bg-white rounded-3xl shadow-xl border border-slate-200 space-y-4">
          <div className="w-16 h-16 rounded-2xl bg-blue-50 text-blue-600 flex items-center justify-center mx-auto shadow-inner">
            <Radio className="w-8 h-8 animate-pulse" />
          </div>
          <h2 className="text-lg font-black text-slate-900 tracking-tight">
            {role === 'ADMIN' ? 'Admin Command Center Connected' : 'Field Rescue Console Connected'}
          </h2>
          <p className="text-xs text-slate-600 leading-relaxed">
            Authenticated via RBAC badge <strong className="font-mono text-slate-900">{user?.official_id}</strong>.
            Real-time WebSocket event listener is active. Full operational map and assignment controls are configured.
          </p>
          <div className="p-3 bg-slate-50 rounded-xl text-left text-xs font-mono text-slate-600 space-y-1">
            <p><strong>Role:</strong> {role}</p>
            <p><strong>Status:</strong> ACTIVE (Verified)</p>
            <p><strong>Session:</strong> Persistent across restarts</p>
          </div>
        </div>
      </main>
    </div>
  );
}

export default function App() {
  return (
    <AuthProvider>
      <AppContent />
    </AuthProvider>
  );
}
