import React from 'react';
import { AuthProvider, useAuth } from './shared/AuthContext';
import SlidingAuthPortal from './shared/SlidingAuthPortal';
import CitizenDashboard from './citizen/CitizenDashboard';
import AdminDashboard from './officials/AdminDashboard';
import RescueLeadConsole from './officials/RescueLeadConsole';

function AppContent() {
  const { isAuthenticated, isCitizen, isGuest, isAdmin, isRescueLead, logout } = useAuth();

  // If not authenticated, render the sliding landing card with full Leaflet map backdrop
  if (!isAuthenticated) {
    return <SlidingAuthPortal />;
  }

  // Citizens and Guest SOS users land on the CitizenDashboard
  if (isCitizen || isGuest) {
    return <CitizenDashboard />;
  }

  // Admin Command Center (ADM-*)
  if (isAdmin) {
    return <AdminDashboard />;
  }

  // Field Rescue Lead Console (RES-*)
  if (isRescueLead) {
    return <RescueLeadConsole />;
  }

  // Fallback sign out if unexpected role state
  return (
    <div className="flex items-center justify-center h-screen bg-slate-900 text-white">
      <div className="p-6 text-center space-y-3">
        <p className="text-sm">Unrecognized session role.</p>
        <button
          onClick={logout}
          className="px-4 py-2 bg-blue-600 rounded-xl text-xs font-bold"
        >
          Sign Out
        </button>
      </div>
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
