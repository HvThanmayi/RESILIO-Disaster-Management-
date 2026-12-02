import React, { useState, useEffect, useCallback } from 'react';
import { useAuth } from './AuthContext';
import FloodMap from './FloodMap';
import CitizenDashboard from '../citizen/CitizenDashboard';
import {
  Shield,
  AlertTriangle,
  Phone,
  PhoneCall,
  Lock,
  KeyRound,
  ArrowRight,
  CheckCircle2,
  UserCheck,
  MapPin,
  CloudRain,
  BellRing,
  LocateFixed,
} from 'lucide-react';

const GEOLOCATION_OPTIONS = {
  enableHighAccuracy: true,
  timeout: 10000,
  maximumAge: 0,
};

function formatGeoError(err) {
  if (!err) return 'Unable to determine your live GPS location.';
  if (err.code === 1) {
    return 'Location permission denied. Allow browser location access and click "📍 Locate Me" to center on your position.';
  }
  if (err.code === 2) {
    return 'GPS position unavailable right now. Click "📍 Locate Me" to retry.';
  }
  if (err.code === 3) {
    return 'GPS lock timed out after 10s. Click "📍 Locate Me" to try again.';
  }
  return err.message || 'Unable to acquire live GPS coordinates.';
}

// Safely parse JSON or plain-text error responses from FastAPI / Vite proxy
async function parseApiResponse(res) {
  const text = await res.text();
  let data = null;
  if (text) {
    try {
      data = JSON.parse(text);
    } catch {
      data = null;
    }
  }
  if (!res.ok) {
    const rawDetail = data?.detail || data?.message || text?.trim() || `HTTP ${res.status}`;
    const isServerUnavailable = res.status >= 500;
    const message = isServerUnavailable
      ? `${rawDetail} (Verify FastAPI backend on port 8000 and PostgreSQL + PostGIS on port 5432 are running.)`
      : rawDetail;
    const err = new Error(message);
    err.status = res.status;
    err.isServerUnavailable = isServerUnavailable;
    throw err;
  }
  return data;
}

const DEMO_FALLBACK_ENABLED = import.meta.env.VITE_DEMO_FALLBACK === 'true';

// Acquire live browser GPS coordinates with high accuracy
function getLiveBrowserLocation() {
  return new Promise((resolve) => {
    if (!navigator.geolocation) {
      resolve({
        coords: null,
        error: 'Browser geolocation is not supported on this device.',
      });
      return;
    }

    navigator.geolocation.getCurrentPosition(
      (pos) => {
        resolve({
          coords: { lat: pos.coords.latitude, lng: pos.coords.longitude },
          error: null,
        });
      },
      (err) => {
        resolve({
          coords: null,
          error: formatGeoError(err),
        });
      },
      GEOLOCATION_OPTIONS
    );
  });
}

export default function SlidingAuthPortal() {
  const {
    loginAsCitizen,
    loginAsOfficial,
    isPublicPortal,
    enterPublicPortal,
  } = useAuth();

  const [activeTab, setActiveTab] = useState('citizen'); // 'citizen' | 'officials'
  const [mapState, setMapState] = useState({ flood_zones: [], shelters: [], recent_alerts: [] });

  // Live Browser GPS State
  const [userLocation, setUserLocation] = useState(null);
  const [locating, setLocating] = useState(false);
  const [gpsStatusMsg, setGpsStatusMsg] = useState('');

  // Citizen OTP Flow States
  const [citizenContact, setCitizenContact] = useState('');
  const [otpCode, setOtpCode] = useState('');
  const [otpSent, setOtpSent] = useState(false);
  const [devOtpHint, setDevOtpHint] = useState(null);
  const [citizenLoading, setCitizenLoading] = useState(false);
  const [citizenError, setCitizenError] = useState('');

  // Officials Login Flow States (ADMIN only)
  const [officialId, setOfficialId] = useState('');
  const [officialPassword, setOfficialPassword] = useState('');
  const [officialMfa, setOfficialMfa] = useState('');
  const [officialLoading, setOfficialLoading] = useState(false);
  const [officialError, setOfficialError] = useState('');

  const handleLocateMe = useCallback(async () => {
    setLocating(true);
    setGpsStatusMsg('');
    const { coords, error } = await getLiveBrowserLocation();
    if (coords) {
      setUserLocation(coords);
      setGpsStatusMsg('');
    } else if (error) {
      setGpsStatusMsg(error);
    }
    setLocating(false);
    return coords;
  }, []);

  // Fetch initial background map state and request live GPS location
  useEffect(() => {
    fetch('/api/v1/map/state')
      .then((res) => (res.ok ? parseApiResponse(res) : null))
      .then((data) => {
        if (data) setMapState(data);
      })
      .catch(() => {});

    handleLocateMe();
  }, [handleLocateMe]);

  // If user chose zero-login public read-only portal, render CitizenDashboard
  if (isPublicPortal) {
    return <CitizenDashboard />;
  }

  // 1. Citizen Send OTP Handler
  const handleSendOtp = async (e) => {
    e.preventDefault();
    setCitizenError('');
    if (!citizenContact.trim()) {
      setCitizenError('Please enter a valid mobile number or email address.');
      return;
    }
    setCitizenLoading(true);

    try {
      const res = await fetch('/api/v1/auth/citizen/send-otp', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ contact: citizenContact.trim() }),
      });
      const data = await parseApiResponse(res);
      setOtpSent(true);
      if (data?.dev_otp) {
        setDevOtpHint(data.dev_otp);
        setOtpCode(data.dev_otp);
      }
    } catch (err) {
      if (DEMO_FALLBACK_ENABLED && (err.isServerUnavailable || err instanceof TypeError)) {
        setOtpSent(true);
        setDevOtpHint('123456');
        setOtpCode('123456');
      } else {
        setCitizenError(
          err instanceof TypeError
            ? 'Cannot reach RESILIO backend on port 8000. Start uvicorn and PostgreSQL + PostGIS first.'
            : err.message
        );
      }
    } finally {
      setCitizenLoading(false);
    }
  };

  // 2. Citizen Verify OTP Handler (captures live high-accuracy GPS lat/lng for alert subscription)
  const handleVerifyOtp = async (e) => {
    e.preventDefault();
    setCitizenError('');
    if (!otpCode.trim()) {
      setCitizenError('Please enter the 6-digit verification code.');
      return;
    }
    setCitizenLoading(true);

    let resolvedCoords = userLocation;
    try {
      const { coords, error } = await getLiveBrowserLocation();
      resolvedCoords = coords || userLocation;
      if (coords) {
        setUserLocation(coords);
        setGpsStatusMsg('');
      } else if (error) {
        setGpsStatusMsg(error);
      }

      const bodyPayload = {
        contact: citizenContact.trim(),
        otp_code: otpCode.trim(),
        subscribed_alerts: true,
      };
      if (resolvedCoords) {
        bodyPayload.lat = resolvedCoords.lat;
        bodyPayload.lng = resolvedCoords.lng;
      }

      const res = await fetch('/api/v1/auth/citizen/verify-otp', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(bodyPayload),
      });
      const data = await parseApiResponse(res);
      loginAsCitizen(data.access_token, data.user);
    } catch (err) {
      if (
        DEMO_FALLBACK_ENABLED &&
        (err.isServerUnavailable || err instanceof TypeError) &&
        otpCode.trim() === '123456'
      ) {
        loginAsCitizen('demo_citizen_token', {
          id: '33333333-3333-4333-8333-333333333001',
          role: 'CITIZEN',
          official_id: null,
          contact: citizenContact.trim(),
          status: 'ACTIVE',
          subscribed_alerts: true,
          home_lat: resolvedCoords?.lat ?? null,
          home_lng: resolvedCoords?.lng ?? null,
          created_at: new Date().toISOString(),
        });
      } else {
        setCitizenError(
          err instanceof TypeError
            ? 'Cannot reach RESILIO backend on port 8000. Start uvicorn and PostgreSQL + PostGIS first.'
            : err.message
        );
      }
    } finally {
      setCitizenLoading(false);
    }
  };

  // 2b. Demo Auto-Fill (Citizen)
  const handleDemoFillCitizen = async () => {
    const demoContact = '+919876543210';
    setCitizenError('');
    setCitizenContact(demoContact);
    setCitizenLoading(true);

    try {
      const res = await fetch('/api/v1/auth/citizen/send-otp', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ contact: demoContact }),
      });
      const data = await parseApiResponse(res);
      const validOtp = data?.dev_otp || '123456';
      setDevOtpHint(validOtp);
      setOtpCode(validOtp);
      setOtpSent(true);
    } catch (err) {
      // Pre-fill demo OTP form regardless, and show clear backend/DB status if demo fallback is off
      setDevOtpHint('123456');
      setOtpCode('123456');
      setOtpSent(true);
      if (!DEMO_FALLBACK_ENABLED) {
        setCitizenError(
          err instanceof TypeError
            ? 'Demo credentials filled, but backend is unreachable on port 8000.'
            : `Demo credentials filled. ${err.message}`
        );
      }
    } finally {
      setCitizenLoading(false);
    }
  };

  // 3. Officials Login Handler (ADM-* Admin only)
  const handleOfficialLogin = async (e) => {
    e.preventDefault();
    setOfficialError('');
    if (!officialId.trim() || !officialPassword) {
      setOfficialError('Please supply Admin Badge ID and password.');
      return;
    }
    setOfficialLoading(true);

    try {
      const res = await fetch('/api/v1/auth/official/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          official_id: officialId.trim().toUpperCase(),
          password: officialPassword,
          mfa_code: officialMfa.trim() || '000000',
        }),
      });
      const data = await parseApiResponse(res);
      loginAsOfficial(data.access_token, data.role, data.user);
    } catch (err) {
      if (
        DEMO_FALLBACK_ENABLED &&
        (err.isServerUnavailable || err instanceof TypeError) &&
        officialId.trim().toUpperCase() === 'ADM-1001' &&
        officialPassword === 'ResilioPass@2026'
      ) {
        loginAsOfficial('demo_admin_token', 'ADMIN', {
          id: '11111111-1111-4111-8111-111111111001',
          role: 'ADMIN',
          official_id: 'ADM-1001',
          contact: '+919800001001',
          status: 'ACTIVE',
          subscribed_alerts: false,
          created_at: new Date().toISOString(),
        });
      } else {
        setOfficialError(
          err instanceof TypeError
            ? 'Cannot reach RESILIO backend on port 8000. Start uvicorn and PostgreSQL + PostGIS first.'
            : err.message
        );
      }
    } finally {
      setOfficialLoading(false);
    }
  };

  // 3b. Demo Auto-Fill (Admin)
  const handleDemoFillAdmin = () => {
    setOfficialError('');
    setOfficialId('ADM-1001');
    setOfficialPassword('ResilioPass@2026');
    setOfficialMfa('000000');
  };

  return (
    <div className="relative w-screen h-screen overflow-hidden bg-background">
      {/* Full-bleed interactive AI Flood Prediction & Shelter backdrop */}
      <div className="absolute inset-0 z-0">
        <FloodMap
          floodZones={mapState.flood_zones}
          shelters={mapState.shelters}
          userLocation={userLocation}
          center={userLocation ? [userLocation.lat, userLocation.lng] : [13.015, 80.22]}
          zoom={userLocation ? 14 : 12}
          interactive={true}
        />
        <div className="absolute inset-0 bg-slate-900/25 backdrop-blur-[1px] pointer-events-none" />
      </div>

      {/* Top Emergency Platform Header */}
      <header className="absolute top-4 left-4 right-4 z-20 flex items-center justify-between gap-2 pointer-events-none">
        <div className="flex items-center gap-2 bg-white/95 backdrop-blur-md px-3.5 py-2 rounded-xl shadow-lg border border-slate-200/80 pointer-events-auto">
          <div className="w-8 h-8 rounded-lg bg-blue-600 flex items-center justify-center text-white font-black text-lg">
            R
          </div>
          <div>
            <h1 className="text-sm font-black tracking-tight text-slate-900 leading-none">RESILIO</h1>
            <p className="text-[10px] font-semibold text-blue-600 tracking-wider uppercase">
              Predictive Flood Resilience
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2 pointer-events-auto">
          <button
            type="button"
            onClick={handleLocateMe}
            disabled={locating}
            className="flex items-center gap-1.5 bg-white/95 hover:bg-white backdrop-blur-md px-3 py-1.5 rounded-full shadow-md border border-slate-200 text-xs font-bold text-blue-700 transition-colors disabled:opacity-60"
          >
            <LocateFixed className={`w-3.5 h-3.5 ${locating ? 'animate-spin' : ''}`} />
            <span>{locating ? 'Locating...' : '📍 Locate Me'}</span>
          </button>

          <div className="hidden sm:flex items-center gap-2 bg-white/95 backdrop-blur-md px-3 py-1.5 rounded-full shadow-md text-xs font-medium text-slate-700">
            <span className="w-2 h-2 rounded-full bg-emerald-500 animate-pulse" />
            {userLocation
              ? `Live GPS: ${userLocation.lat.toFixed(4)}, ${userLocation.lng.toFixed(4)}`
              : 'AI Weather Predictions & Shelter Map Live'}
          </div>
        </div>
      </header>

      {/* Geolocation Error / Permission Guidance Banner */}
      {gpsStatusMsg && (
        <div className="absolute top-16 left-4 right-4 z-20 max-w-md mx-auto bg-amber-50/95 border border-amber-300 text-amber-950 text-xs px-3.5 py-2 rounded-xl shadow-lg flex items-center gap-2">
          <AlertTriangle className="w-4 h-4 text-amber-600 flex-shrink-0" />
          <span className="font-medium">{gpsStatusMsg}</span>
        </div>
      )}

      {/* Centered Frosted Glass Access Portal */}
      <main className="relative z-10 flex items-center justify-center h-full px-4 py-8 overflow-y-auto">
        <div className="w-full max-w-md bg-white/92 backdrop-blur-xl rounded-3xl shadow-2xl border border-white/60 p-6 sm:p-8 transition-all duration-300">
          {/* Animated Sliding Pill Toggle */}
          <div className="relative p-1 bg-slate-200/70 rounded-2xl flex items-center mb-5">
            <div
              className={`absolute top-1 bottom-1 w-[calc(50%-4px)] bg-white rounded-xl shadow-md transition-all duration-300 ease-out ${
                activeTab === 'citizen' ? 'left-1' : 'left-[calc(50%+2px)]'
              }`}
            />
            <button
              type="button"
              onClick={() => setActiveTab('citizen')}
              className={`relative z-10 w-1/2 py-2 text-xs sm:text-sm font-bold tracking-tight rounded-xl transition-colors duration-200 flex items-center justify-center gap-2 ${
                activeTab === 'citizen' ? 'text-blue-600' : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <BellRing className="w-4 h-4" />
              Citizen Access
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('officials')}
              className={`relative z-10 w-1/2 py-2 text-xs sm:text-sm font-bold tracking-tight rounded-xl transition-colors duration-200 flex items-center justify-center gap-2 ${
                activeTab === 'officials' ? 'text-blue-600' : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <Shield className="w-4 h-4" />
              Officials Login
            </button>
          </div>

          {/* ================================================================ */}
          {/* TAB 1: CITIZEN ACCESS (HELPLINE + PUBLIC PORTAL + OTP ALERTS) */}
          {/* ================================================================ */}
          {activeTab === 'citizen' && (
            <div className="space-y-3.5">
              {/* Zero-Login Action 1: Direct Emergency Helpline Call */}
              <a
                href="tel:1070"
                className="w-full block bg-gradient-to-r from-red-600 via-rose-600 to-red-600 hover:from-red-500 hover:to-rose-500 text-white rounded-2xl p-3.5 shadow-lg shadow-red-500/25 transition-all duration-200 border border-red-400/30"
              >
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-3">
                    <div className="w-10 h-10 rounded-xl bg-white/20 backdrop-blur-md flex items-center justify-center">
                      <PhoneCall className="w-5 h-5 text-white animate-pulse" />
                    </div>
                    <div>
                      <h3 className="font-black text-sm text-white tracking-wide uppercase">
                        🚨 Call Disaster Helpline (1070 / 112)
                      </h3>
                      <p className="text-[11px] text-white/90">
                        Immediate voice emergency rescue & dispatch
                      </p>
                    </div>
                  </div>
                  <ArrowRight className="w-5 h-5 text-white/80 flex-shrink-0" />
                </div>
              </a>

              {/* Zero-Login Action 2: Public Read-Only Weather & Shelters Portal */}
              <button
                type="button"
                onClick={enterPublicPortal}
                className="w-full py-2.5 px-4 bg-blue-50 hover:bg-blue-100 border border-blue-200 text-blue-700 rounded-xl text-xs sm:text-sm font-bold transition-all flex items-center justify-center gap-2"
              >
                <CloudRain className="w-4 h-4" />
                <span>View Live Weather & Nearby Shelters</span>
                <ArrowRight className="w-4 h-4" />
              </button>

              <div className="relative flex py-1.5 items-center">
                <div className="flex-grow border-t border-slate-300" />
                <span className="flex-shrink mx-3 text-[11px] font-bold text-slate-600 uppercase tracking-wider">
                  subscribe to zone alerts via OTP
                </span>
                <div className="flex-grow border-t border-slate-300" />
              </div>

              <div className="flex justify-end">
                <button
                  type="button"
                  onClick={handleDemoFillCitizen}
                  disabled={citizenLoading}
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-amber-50 hover:bg-amber-100 border border-amber-200 text-amber-800 text-[11px] font-bold transition-colors disabled:opacity-60"
                >
                  <span>⚡ Demo Auto-Fill (Citizen)</span>
                </button>
              </div>

              {citizenError && (
                <div className="p-3 rounded-xl bg-red-50 border border-red-200 text-red-700 text-xs font-semibold flex items-center gap-2">
                  <AlertTriangle className="w-4 h-4 flex-shrink-0" />
                  <span>{citizenError}</span>
                </div>
              )}

              {/* Step A: Request OTP Form */}
              {!otpSent ? (
                <form onSubmit={handleSendOtp} className="space-y-3">
                  <div>
                    <label className="block text-xs font-bold text-slate-700 mb-1">
                      Mobile Number or Email
                    </label>
                    <div className="relative">
                      <div className="absolute inset-y-0 left-0 pl-3 flex items-center pointer-events-none text-slate-400">
                        <Phone className="w-4 h-4" />
                      </div>
                      <input
                        type="text"
                        value={citizenContact}
                        onChange={(e) => setCitizenContact(e.target.value)}
                        placeholder="+91 98765 43210 or user@example.com"
                        className="w-full pl-9 pr-3 py-2.5 bg-white border border-slate-300 rounded-xl text-sm font-medium text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-500 focus:border-transparent transition-all"
                      />
                    </div>
                    <p className="text-[10px] text-slate-600 mt-1 flex items-center gap-1">
                      <MapPin className="w-3 h-3 text-blue-600 flex-shrink-0" />
                      <span>
                        {userLocation
                          ? `Live GPS locked (${userLocation.lat.toFixed(4)}, ${userLocation.lng.toFixed(4)}) for neighborhood alerts.`
                          : 'Zero government IDs collected. Uses live browser GPS to subscribe you to neighborhood flood warnings.'}
                      </span>
                    </p>
                  </div>

                  <button
                    type="submit"
                    disabled={citizenLoading}
                    className="w-full py-2.5 px-4 bg-blue-600 hover:bg-blue-700 active:bg-blue-800 disabled:opacity-60 text-white rounded-xl text-sm font-bold shadow-md shadow-blue-500/20 transition-all flex items-center justify-center gap-2"
                  >
                    {citizenLoading ? (
                      <span className="inline-block w-4 h-4 border-2 border-white border-t-transparent rounded-full animate-spin" />
                    ) : (
                      <>
                        <span>Send Verification Code</span>
                        <ArrowRight className="w-4 h-4" />
                      </>
                    )}
                  </button>
                </form>
              ) : (
                /* Step B: Verify OTP Form */
                <form onSubmit={handleVerifyOtp} className="space-y-3">
                  <div className="p-2.5 bg-blue-50/80 border border-blue-200 rounded-xl text-xs text-blue-900 flex items-center justify-between">
                    <div>
                      <p className="font-semibold">Code sent to: {citizenContact}</p>
                      {devOtpHint && (
                        <p className="text-[11px] text-blue-700 font-mono mt-0.5">
                          Dev Code: <strong>{devOtpHint}</strong>
                        </p>
                      )}
                    </div>
                    <button
                      type="button"
                      onClick={() => setOtpSent(false)}
                      className="text-blue-700 hover:text-blue-900 font-bold underline text-[11px]"
                    >
                      Change
                    </button>
                  </div>

                  <div>
                    <label className="block text-xs font-bold text-slate-700 mb-1">
                      Enter 6-Digit Code
                    </label>
                    <div className="relative">
                      <div className="absolute inset-y-0 left-0 pl-3 flex items-center pointer-events-none text-slate-400">
                        <KeyRound className="w-4 h-4" />
                      </div>
                      <input
                        type="text"
                        maxLength={8}
                        value={otpCode}
                        onChange={(e) => setOtpCode(e.target.value)}
                        placeholder="123456"
                        className="w-full pl-9 pr-3 py-2.5 bg-white border border-slate-300 rounded-xl text-sm font-mono tracking-widest text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-500 focus:border-transparent transition-all"
                      />
                    </div>
                  </div>

                  <button
                    type="submit"
                    disabled={citizenLoading}
                    className="w-full py-2.5 px-4 bg-emerald-600 hover:bg-emerald-700 active:bg-emerald-800 disabled:opacity-60 text-white rounded-xl text-sm font-bold shadow-md shadow-emerald-500/20 transition-all flex items-center justify-center gap-2"
                  >
                    {citizenLoading ? (
                      <span className="inline-block w-4 h-4 border-2 border-white border-t-transparent rounded-full animate-spin" />
                    ) : (
                      <>
                        <CheckCircle2 className="w-4 h-4" />
                        <span>Verify & Subscribe to Alerts</span>
                      </>
                    )}
                  </button>
                </form>
              )}
            </div>
          )}

          {/* ================================================================ */}
          {/* TAB 2: OFFICIALS LOGIN (ADM-* ADMIN ONLY) */}
          {/* ================================================================ */}
          {activeTab === 'officials' && (
            <form onSubmit={handleOfficialLogin} className="space-y-3.5">
              <div className="p-2.5 bg-slate-100 rounded-xl text-xs text-slate-700 flex items-center justify-between gap-2">
                <div>
                  <p className="font-semibold text-slate-900">Restricted Command Center Access</p>
                  <p className="text-[11px] text-slate-700 mt-0.5">
                    Authorized Disaster Administrators (<span className="font-mono font-bold">ADM-*</span>)
                  </p>
                </div>
                <button
                  type="button"
                  onClick={handleDemoFillAdmin}
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-amber-50 hover:bg-amber-100 border border-amber-200 text-amber-800 text-[11px] font-bold transition-colors flex-shrink-0"
                >
                  <span>⚡ Demo Auto-Fill (Admin)</span>
                </button>
              </div>

              {officialError && (
                <div className="p-3 rounded-xl bg-red-50 border border-red-200 text-red-700 text-xs font-semibold flex items-center gap-2">
                  <AlertTriangle className="w-4 h-4 flex-shrink-0" />
                  <span>{officialError}</span>
                </div>
              )}

              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">
                  Admin Badge Identifier
                </label>
                <div className="relative">
                  <div className="absolute inset-y-0 left-0 pl-3 flex items-center pointer-events-none text-slate-400">
                    <UserCheck className="w-4 h-4" />
                  </div>
                  <input
                    type="text"
                    value={officialId}
                    onChange={(e) => setOfficialId(e.target.value)}
                    placeholder="e.g. ADM-1001"
                    className="w-full pl-9 pr-3 py-2.5 bg-white border border-slate-300 rounded-xl text-sm font-mono uppercase text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-500 focus:border-transparent transition-all"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">
                  Password
                </label>
                <div className="relative">
                  <div className="absolute inset-y-0 left-0 pl-3 flex items-center pointer-events-none text-slate-400">
                    <Lock className="w-4 h-4" />
                  </div>
                  <input
                    type="password"
                    value={officialPassword}
                    onChange={(e) => setOfficialPassword(e.target.value)}
                    placeholder="••••••••••••"
                    className="w-full pl-9 pr-3 py-2.5 bg-white border border-slate-300 rounded-xl text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-500 focus:border-transparent transition-all"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">
                  MFA Verification Code
                </label>
                <div className="relative">
                  <div className="absolute inset-y-0 left-0 pl-3 flex items-center pointer-events-none text-slate-400">
                    <KeyRound className="w-4 h-4" />
                  </div>
                  <input
                    type="text"
                    maxLength={6}
                    value={officialMfa}
                    onChange={(e) => setOfficialMfa(e.target.value)}
                    placeholder="000000"
                    className="w-full pl-9 pr-3 py-2.5 bg-white border border-slate-300 rounded-xl text-sm font-mono tracking-widest text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-500 focus:border-transparent transition-all"
                  />
                </div>
                <p className="text-[10px] text-slate-600 mt-1">Default test MFA code: 000000</p>
              </div>

              <button
                type="submit"
                disabled={officialLoading}
                className="w-full py-2.5 px-4 bg-slate-900 hover:bg-slate-800 active:bg-slate-950 disabled:opacity-60 text-white rounded-xl text-sm font-bold shadow-lg transition-all flex items-center justify-center gap-2 mt-2"
              >
                {officialLoading ? (
                  <span className="inline-block w-4 h-4 border-2 border-white border-t-transparent rounded-full animate-spin" />
                ) : (
                  <>
                    <Shield className="w-4 h-4" />
                    <span>Authorize Admin Command Center</span>
                  </>
                )}
              </button>
            </form>
          )}
        </div>
      </main>
    </div>
  );
}
