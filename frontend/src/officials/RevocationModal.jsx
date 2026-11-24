import React from 'react';
import { ShieldAlert, LogOut, Lock } from 'lucide-react';
import { useAuth } from '../shared/AuthContext';

export default function RevocationModal({ isOpen, reason }) {
  const { logout } = useAuth();

  if (!isOpen) return null;

  return (
    <div className="fixed inset-0 z-[9999] bg-red-950/95 backdrop-blur-xl flex items-center justify-center p-4 animate-fade-in select-none">
      <div className="max-w-lg w-full bg-red-900 border-2 border-red-500 rounded-3xl p-6 sm:p-8 text-white shadow-2xl text-center space-y-5 animate-bounce-short">
        <div className="w-20 h-20 bg-red-800/80 rounded-2xl flex items-center justify-center mx-auto border-2 border-red-400 shadow-inner">
          <ShieldAlert className="w-12 h-12 text-white animate-pulse" />
        </div>

        <div className="space-y-2">
          <span className="inline-block px-3 py-1 rounded-full bg-red-950 text-red-200 text-xs font-black tracking-widest uppercase border border-red-700">
            Emergency Kill-Switch Triggered
          </span>
          <h2 className="text-2xl font-black tracking-tight text-white uppercase">
            Access Revoked by Administrator
          </h2>
          <p className="text-xs text-red-200 leading-relaxed font-medium">
            {reason || 'Your official credentials have been deactivated by the Central Command. All operational controls, location telemetry, and database writes are locked.'}
          </p>
        </div>

        <div className="p-4 bg-red-950/80 rounded-2xl border border-red-800 text-left text-xs font-mono text-red-300 space-y-1">
          <div className="flex items-center gap-2 text-red-200 font-bold mb-1">
            <Lock className="w-3.5 h-3.5" />
            <span>Security Enforcement Details:</span>
          </div>
          <p>&bull; JWT access token invalidated</p>
          <p>&bull; Active WebSocket connection closed</p>
          <p>&bull; Event logged in immutable audit trail</p>
        </div>

        <button
          onClick={logout}
          className="w-full py-3 px-6 rounded-xl bg-white text-red-900 hover:bg-red-50 active:bg-red-100 font-black text-xs uppercase tracking-wider shadow-xl transition-all flex items-center justify-center gap-2"
        >
          <LogOut className="w-4 h-4" />
          <span>Acknowledge & Exit to Landing Portal</span>
        </button>
      </div>
    </div>
  );
}
