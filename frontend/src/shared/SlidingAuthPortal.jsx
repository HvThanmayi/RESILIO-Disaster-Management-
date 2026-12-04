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
    const rawDetail =
      data?.detail ||
      data?.message ||
      text?.trim() ||
      `HTTP ${res.status}`;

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
          coords: {
            lat: pos.coords.latitude,
            lng: pos.coords.longitude,
          },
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

  const [activeTab, setActiveTab] = useState('citizen');

  const [mapState, setMapState] = useState({
    flood_zones: [],
    shelters: [],
    recent_alerts: [],
  });

  // Live Browser GPS State
  const [userLocation, setUserLocation] = useState(null);
  const [locating, setLocating] = useState(false);
  const [gpsStatusMsg, setGpsStatusMsg] = useState('');

  // Citizen OTP Flow States
  const [citizenContact, setCitizenContact] = useState('');
  const [otpCode, setOtpCode] = useState('');
  const [citizenDemoOtp, setCitizenDemoOtp] = useState('');
  const [otpSent, setOtpSent] = useState(false);
  const [citizenLoading, setCitizenLoading] = useState(false);
  const [citizenError, setCitizenError] = useState('');

  // Officials Login Flow States (ADMIN only)
  const [officialId, setOfficialId] = useState('');
  const [officialPassword, setOfficialPassword] = useState('');
  const [officialOtp, setOfficialOtp] = useState('');
  const [officialDemoOtp, setOfficialDemoOtp] = useState('');
  const [officialOtpSent, setOfficialOtpSent] = useState(false);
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
        if (data) {
          setMapState(data);
        }
      })
      .catch(() => {});

    handleLocateMe();
  }, [handleLocateMe]);

  // If user chose zero-login public read-only portal, render CitizenDashboard
  if (isPublicPortal) {
    return <CitizenDashboard />;
  }

  // ============================================================================
  // 1. CITIZEN SEND OTP HANDLER
  // ============================================================================

  const requestCitizenOtp = async (contactValue, autoFillDemoOtp = false) => {
    setCitizenError('');

    const trimmedContact = contactValue.trim();
    if (!trimmedContact) {
      setCitizenError(
        'Please enter a valid mobile number or email address.'
      );
      return;
    }

    setCitizenLoading(true);

    try {
      const res = await fetch('/api/v1/auth/citizen/send-otp', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          contact: trimmedContact,
        }),
      });

      const data = await parseApiResponse(res);
      const returnedDemoOtp = data?.demo_otp || '';

      setCitizenDemoOtp(returnedDemoOtp);
      setOtpSent(true);
      setOtpCode(autoFillDemoOtp ? (returnedDemoOtp || '123456') : '');
    } catch (err) {
      setCitizenError(
        err instanceof TypeError
          ? 'Cannot reach RESILIO backend on port 8000. Start uvicorn and PostgreSQL + PostGIS first.'
          : err.message
      );
    } finally {
      setCitizenLoading(false);
    }
  };

  const handleSendOtp = async (e) => {
    e.preventDefault();
    await requestCitizenOtp(citizenContact, false);
  };

  const handleDemoCitizenFill = async () => {
    const demoContact = '+919876543210';
    setCitizenContact(demoContact);
    await requestCitizenOtp(demoContact, true);
  };

  // ============================================================================
  // 2. CITIZEN VERIFY OTP HANDLER
  // Captures live high-accuracy GPS lat/lng for alert subscription
  // ============================================================================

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
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify(bodyPayload),
      });

      const data = await parseApiResponse(res);

      loginAsCitizen(data.access_token, data.user);
    } catch (err) {
      setCitizenError(
        err instanceof TypeError
          ? 'Cannot reach RESILIO backend on port 8000. Start uvicorn and PostgreSQL + PostGIS first.'
          : err.message
      );
    } finally {
      setCitizenLoading(false);
    }
  };

  // ============================================================================
  // 3. ADMIN SEND OTP
  // Badge ID + Password -> Backend validates credentials -> OTP dispatched
  // ============================================================================

  const requestOfficialOtp = async (
    badgeValue,
    passwordValue,
    autoFillDemoOtp = false
  ) => {
    setOfficialError('');

    const normalizedId = badgeValue.trim().toUpperCase();
    if (!normalizedId || !passwordValue) {
      setOfficialError(
        'Please supply Admin Badge ID and password.'
      );
      return;
    }

    setOfficialLoading(true);

    try {
      const res = await fetch('/api/v1/auth/official/send-otp', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          official_id: normalizedId,
          password: passwordValue,
        }),
      });

      const data = await parseApiResponse(res);
      const returnedDemoOtp = data?.demo_otp || '';

      setOfficialDemoOtp(returnedDemoOtp);
      setOfficialOtp(autoFillDemoOtp ? (returnedDemoOtp || '123456') : '');
      setOfficialOtpSent(true);
    } catch (err) {
      setOfficialError(
        err instanceof TypeError
          ? 'Cannot reach RESILIO backend on port 8000. Start uvicorn and PostgreSQL + PostGIS first.'
          : err.message
      );
    } finally {
      setOfficialLoading(false);
    }
  };

  const handleOfficialSendOtp = async (e) => {
    e.preventDefault();
    await requestOfficialOtp(officialId, officialPassword, false);
  };

  const handleDemoAdminFill = async () => {
    const demoId = 'ADM-1001';
    const demoPwd = 'ResilioPass@2026';
    setOfficialId(demoId);
    setOfficialPassword(demoPwd);
    await requestOfficialOtp(demoId, demoPwd, true);
  };

  // ============================================================================
  // 4. ADMIN VERIFY OTP
  // OTP -> Backend verifies -> JWT returned
  // ============================================================================

  const handleOfficialVerifyOtp = async (e) => {
    e.preventDefault();

    setOfficialError('');

    if (!officialOtp.trim()) {
      setOfficialError(
        'Please enter the 6-digit MFA verification code.'
      );
      return;
    }

    setOfficialLoading(true);

    try {
      const res = await fetch('/api/v1/auth/official/verify-otp', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          official_id: officialId.trim().toUpperCase(),
          otp_code: officialOtp.trim(),
        }),
      });

      const data = await parseApiResponse(res);

      loginAsOfficial(
        data.access_token,
        data.role,
        data.user
      );
    } catch (err) {
      setOfficialError(
        err instanceof TypeError
          ? 'Cannot reach RESILIO backend on port 8000. Start uvicorn and PostgreSQL + PostGIS first.'
          : err.message
      );
    } finally {
      setOfficialLoading(false);
    }
  };

  // ============================================================================
  // 5. RESET ADMIN OTP FLOW
  // ============================================================================

  const handleBackToOfficialCredentials = () => {
    setOfficialError('');
    setOfficialOtp('');
    setOfficialDemoOtp('');
    setOfficialOtpSent(false);
  };

  return (
    <div
      className="relative w-screen h-screen overflow-hidden bg-slate-100"
      style={{ fontFamily: "'Plus Jakarta Sans', sans-serif" }}
    >

      {/* Full-bleed interactive AI Flood Prediction & Shelter backdrop */}
      <div className="absolute inset-0 z-0">
        <FloodMap
          floodZones={mapState.flood_zones}
          shelters={mapState.shelters}
          userLocation={userLocation}
          center={
            userLocation
              ? [userLocation.lat, userLocation.lng]
              : [12.9716, 77.5946]
          }
          zoom={userLocation ? 14 : 12}
          interactive={true}
        />

        <div className="absolute inset-0 bg-slate-900/15 backdrop-blur-[1px] pointer-events-none" />
      </div>

      {/* Top Emergency Platform Header */}
      <header className="absolute top-4 left-4 right-4 z-20 flex items-center justify-between gap-2 pointer-events-none">

        <div className="flex items-center gap-2.5 bg-white/92 backdrop-blur-xl px-4 py-2 rounded-2xl shadow-lg border border-slate-200/80 pointer-events-auto">

          <div className="w-8 h-8 rounded-xl bg-gradient-to-br from-sky-600 to-cyan-600 flex items-center justify-center text-white font-black text-base shadow-md shadow-sky-600/20">
            R
          </div>

          <div>
            <h1
              className="text-sm font-bold tracking-tight text-slate-900 leading-none"
              style={{ fontFamily: "'Outfit', sans-serif" }}
            >
              RESILIO
            </h1>

            <p className="text-[10px] font-semibold text-sky-700 tracking-wider uppercase mt-0.5">
              Predictive Flood Resilience
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2 pointer-events-auto">

          <button
            type="button"
            onClick={handleLocateMe}
            disabled={locating}
            className="flex items-center gap-1.5 bg-white/92 hover:bg-white backdrop-blur-xl px-3.5 py-1.5 rounded-full shadow-md border border-slate-200/80 text-xs font-semibold text-sky-700 transition-colors disabled:opacity-60"
          >
            <LocateFixed
              className={`w-3.5 h-3.5 ${
                locating ? 'animate-spin' : ''
              }`}
            />

            <span>
              {locating ? 'Locating...' : 'Locate Me'}
            </span>
          </button>

          <div className="hidden sm:flex items-center gap-2 bg-white/92 backdrop-blur-xl px-3.5 py-1.5 rounded-full shadow-md border border-slate-200/80 text-xs font-medium text-slate-700">

            <span className="w-2 h-2 rounded-full bg-emerald-500 animate-pulse" />

            {userLocation
              ? `Live GPS: ${userLocation.lat.toFixed(4)}, ${userLocation.lng.toFixed(4)}`
              : 'AI Weather Predictions & Shelter Map Live'}
          </div>
        </div>
      </header>

      {/* Geolocation Error / Permission Guidance Banner */}
      {gpsStatusMsg && (
        <div className="absolute top-16 left-4 right-4 z-20 max-w-md mx-auto bg-amber-50/95 border border-amber-300 text-amber-950 text-xs px-3.5 py-2 rounded-xl shadow-lg backdrop-blur-xl flex items-center gap-2">

          <AlertTriangle className="w-4 h-4 text-amber-600 flex-shrink-0" />

          <span className="font-medium">
            {gpsStatusMsg}
          </span>
        </div>
      )}

      {/* Centered Light-Frosted Glassmorphism Access Portal */}
      <main className="relative z-10 flex items-center justify-center h-full px-4 py-8 overflow-y-auto">

        <div className="w-full max-w-md bg-white/90 backdrop-blur-2xl rounded-3xl shadow-[0_24px_80px_rgba(15,23,42,0.18)] border border-white/80 p-6 sm:p-8 text-slate-900 transition-all duration-300">

          {/* Hero Header Inside Card */}
          <div className="mb-5 text-center space-y-1.5">
            <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-sky-50 border border-sky-200 text-[10px] font-bold uppercase tracking-widest text-sky-700">
              <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 animate-pulse" />
              <span>RESILIO</span>
            </div>
            <h2
              className="text-xl sm:text-2xl font-bold tracking-tight text-slate-900"
              style={{ fontFamily: "'Outfit', sans-serif" }}
            >
              Predictive Flood Resilience
            </h2>
            <p className="text-xs text-slate-500">
              Real-time PostGIS hazard geofencing &amp; AI early warnings
            </p>
          </div>

          {/* Animated Sliding Pill Toggle */}
          <div className="relative p-1 bg-slate-100 rounded-2xl flex items-center mb-5 border border-slate-200/80">

            <div
              className={`absolute top-1 bottom-1 w-[calc(50%-4px)] bg-white rounded-xl shadow-md transition-all duration-300 ease-out ${
                activeTab === 'citizen'
                  ? 'left-1'
                  : 'left-[calc(50%+2px)]'
              }`}
            />

            <button
              type="button"
              onClick={() => setActiveTab('citizen')}
              className={`relative z-10 w-1/2 py-2 text-xs sm:text-sm font-bold tracking-tight rounded-xl transition-colors duration-200 flex items-center justify-center gap-2 ${
                activeTab === 'citizen'
                  ? 'text-sky-700'
                  : 'text-slate-500 hover:text-slate-900'
              }`}
            >
              <BellRing className="w-4 h-4" />
              Citizen Access
            </button>

            <button
              type="button"
              onClick={() => setActiveTab('officials')}
              className={`relative z-10 w-1/2 py-2 text-xs sm:text-sm font-bold tracking-tight rounded-xl transition-colors duration-200 flex items-center justify-center gap-2 ${
                activeTab === 'officials'
                  ? 'text-emerald-700'
                  : 'text-slate-500 hover:text-slate-900'
              }`}
            >
              <Shield className="w-4 h-4" />
              Officials Login
            </button>
          </div>

          {/* ================================================================ */}
          {/* TAB 1: CITIZEN ACCESS */}
          {/* ================================================================ */}

          {activeTab === 'citizen' && (
            <div className="space-y-3.5">

              {/* Zero-Login Action 1: Direct Emergency Helpline Call */}
              <a
                href="tel:112"
                className="w-full block bg-gradient-to-r from-rose-600 to-red-600 hover:from-rose-500 hover:to-red-500 text-white rounded-2xl p-3.5 shadow-lg shadow-rose-500/20 transition-all duration-200 border border-rose-400/30"
              >
                <div className="flex items-center justify-between gap-3">

                  <div className="flex items-center gap-3">

                    <div className="w-10 h-10 rounded-xl bg-white/20 backdrop-blur-md flex items-center justify-center flex-shrink-0">
                      <PhoneCall className="w-5 h-5 text-white animate-pulse" />
                    </div>

                    <div>
                      <h3
                        className="font-bold text-sm text-white tracking-wide"
                        style={{ fontFamily: "'Outfit', sans-serif" }}
                      >
                        Call Emergency Helpline
                      </h3>

                      <p className="text-[11px] text-rose-100">
                        Immediate voice emergency rescue &amp; dispatch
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
                className="w-full py-2.5 px-4 bg-sky-50 hover:bg-sky-100 border border-sky-200 text-sky-700 rounded-xl text-xs sm:text-sm font-semibold transition-all flex items-center justify-center gap-2"
              >
                <CloudRain className="w-4 h-4 text-sky-600" />

                <span>
                  View Live Weather &amp; Nearby Shelters
                </span>

                <ArrowRight className="w-4 h-4 text-sky-600" />
              </button>

              <div className="relative flex py-1.5 items-center">
                <div className="flex-grow border-t border-slate-200" />

                <span className="flex-shrink mx-3 text-[10px] font-bold text-slate-500 uppercase tracking-widest">
                  subscribe to zone alerts via OTP
                </span>

                <div className="flex-grow border-t border-slate-200" />
              </div>

              {citizenError && (
                <div className="p-3 rounded-xl bg-red-50 border border-red-200 text-red-700 text-xs font-semibold flex items-center gap-2">
                  <AlertTriangle className="w-4 h-4 flex-shrink-0 text-red-600" />
                  <span>{citizenError}</span>
                </div>
              )}

              {/* Step A: Request OTP Form */}
              {!otpSent ? (
                <form onSubmit={handleSendOtp} className="space-y-3">

                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                      Mobile Number or Email
                    </label>

                    <div className="relative">
                      <div className="absolute inset-y-0 left-0 pl-3.5 flex items-center pointer-events-none text-slate-400">
                        <Phone className="w-4 h-4" />
                      </div>

                      <input
                        type="text"
                        value={citizenContact}
                        onChange={(e) =>
                          setCitizenContact(e.target.value)
                        }
                        placeholder="+91 98765 43210 or user@example.com"
                        className="w-full pl-10 pr-3.5 py-2.5 bg-white border border-slate-300 rounded-xl text-sm font-medium text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-sky-500 focus:border-transparent transition-all"
                      />
                    </div>

                    <p className="text-[11px] text-slate-500 mt-1.5 flex items-center gap-1.5">
                      <MapPin className="w-3.5 h-3.5 text-sky-600 flex-shrink-0" />

                      <span>
                        {userLocation
                          ? `Live GPS locked (${userLocation.lat.toFixed(4)}, ${userLocation.lng.toFixed(4)}) for neighborhood alerts.`
                          : 'Zero government IDs collected. Uses live browser GPS for neighborhood flood warnings.'}
                      </span>
                    </p>
                  </div>

                  <button
                    type="submit"
                    disabled={citizenLoading}
                    className="w-full py-2.5 px-4 bg-gradient-to-r from-sky-600 to-cyan-600 hover:from-sky-500 hover:to-cyan-500 disabled:opacity-60 text-white rounded-xl text-sm font-semibold shadow-lg shadow-sky-600/20 transition-all flex items-center justify-center gap-2"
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

                  <button
                    type="button"
                    onClick={handleDemoCitizenFill}
                    disabled={citizenLoading}
                    className="w-full py-2 px-3 bg-slate-50 hover:bg-sky-50 border border-slate-200 hover:border-sky-200 text-slate-600 hover:text-sky-700 rounded-xl text-xs font-semibold transition-all flex items-center justify-center gap-1.5 disabled:opacity-60"
                  >
                    <span>Demo Auto-Fill (Citizen: +919876543210)</span>
                  </button>
                </form>
              ) : (
                /* Step B: Verify OTP Form */
                <form onSubmit={handleVerifyOtp} className="space-y-3">

                  <div className="p-3 bg-sky-50 border border-sky-200 rounded-xl text-xs text-sky-900 flex items-center justify-between">

                    <div>
                      <p className="font-semibold">
                        Code sent to: {citizenContact}
                      </p>
                    </div>

                    <button
                      type="button"
                      onClick={() => {
                        setOtpSent(false);
                        setOtpCode('');
                        setCitizenDemoOtp('');
                        setCitizenError('');
                      }}
                      className="text-sky-700 hover:text-sky-900 font-bold underline text-[11px]"
                    >
                      Change
                    </button>
                  </div>

                  <div>
                    <div className="flex items-center justify-between gap-2 mb-1.5">
                      <label className="block text-xs font-semibold text-slate-700">
                        Enter 6-Digit Code
                      </label>
                      {citizenDemoOtp && (
                        <button
                          type="button"
                          onClick={() => setOtpCode(citizenDemoOtp)}
                          className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-sky-50 border border-sky-200 text-[11px] font-semibold text-sky-700 hover:bg-sky-100 transition-colors"
                        >
                          Demo OTP: <span className="font-mono">{citizenDemoOtp}</span>
                        </button>
                      )}
                    </div>

                    <div className="relative">
                      <div className="absolute inset-y-0 left-0 pl-3.5 flex items-center pointer-events-none text-slate-400">
                        <KeyRound className="w-4 h-4" />
                      </div>

                      <input
                        type="text"
                        maxLength={6}
                        value={otpCode}
                        onChange={(e) =>
                          setOtpCode(
                            e.target.value
                              .replace(/\D/g, '')
                              .slice(0, 6)
                          )
                        }
                        placeholder="123456"
                        inputMode="numeric"
                        autoComplete="one-time-code"
                        className="w-full pl-10 pr-3.5 py-2.5 bg-white border border-slate-300 rounded-xl text-sm font-mono tracking-widest text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-sky-500 focus:border-transparent transition-all"
                      />
                    </div>
                  </div>

                  <button
                    type="submit"
                    disabled={citizenLoading}
                    className="w-full py-2.5 px-4 bg-gradient-to-r from-emerald-600 to-teal-600 hover:from-emerald-500 hover:to-teal-500 disabled:opacity-60 text-white rounded-xl text-sm font-semibold shadow-lg shadow-emerald-600/20 transition-all flex items-center justify-center gap-2"
                  >
                    {citizenLoading ? (
                      <span className="inline-block w-4 h-4 border-2 border-white border-t-transparent rounded-full animate-spin" />
                    ) : (
                      <>
                        <CheckCircle2 className="w-4 h-4" />
                        <span>Verify &amp; Subscribe to Alerts</span>
                      </>
                    )}
                  </button>
                </form>
              )}
            </div>
          )}

          {/* ================================================================ */}
          {/* TAB 2: OFFICIALS LOGIN */}
          {/* ================================================================ */}

          {activeTab === 'officials' && (
            <div className="space-y-3.5">

              {officialError && (
                <div className="p-3 rounded-xl bg-red-50 border border-red-200 text-red-700 text-xs font-semibold flex items-center gap-2">
                  <AlertTriangle className="w-4 h-4 flex-shrink-0 text-red-600" />
                  <span>{officialError}</span>
                </div>
              )}

              {!officialOtpSent ? (
                /* ============================================================
                   ADMIN STEP 1: BADGE ID + PASSWORD
                   ============================================================ */

                <form
                  onSubmit={handleOfficialSendOtp}
                  className="space-y-3.5"
                >

                  <div className="p-3 bg-slate-100 border border-slate-200 rounded-xl text-xs text-slate-700">
                    <p className="font-semibold text-slate-900">
                      Restricted Command Center Access
                    </p>

                    <p className="text-[11px] text-slate-600 mt-0.5">
                      Authorized Disaster Administrators (
                      <span className="font-mono font-bold text-slate-900">
                        ADM-*
                      </span>
                      )
                    </p>
                  </div>

                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                      Admin Badge Identifier
                    </label>

                    <div className="relative">
                      <div className="absolute inset-y-0 left-0 pl-3.5 flex items-center pointer-events-none text-slate-400">
                        <UserCheck className="w-4 h-4" />
                      </div>

                      <input
                        type="text"
                        value={officialId}
                        onChange={(e) =>
                          setOfficialId(e.target.value)
                        }
                        placeholder="e.g. ADM-1001"
                        autoComplete="username"
                        className="w-full pl-10 pr-3.5 py-2.5 bg-white border border-slate-300 rounded-xl text-sm font-mono uppercase text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-emerald-500 focus:border-transparent transition-all"
                      />
                    </div>
                  </div>

                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                      Password
                    </label>

                    <div className="relative">
                      <div className="absolute inset-y-0 left-0 pl-3.5 flex items-center pointer-events-none text-slate-400">
                        <Lock className="w-4 h-4" />
                      </div>

                      <input
                        type="password"
                        value={officialPassword}
                        onChange={(e) =>
                          setOfficialPassword(e.target.value)
                        }
                        placeholder="••••••••••••"
                        autoComplete="current-password"
                        className="w-full pl-10 pr-3.5 py-2.5 bg-white border border-slate-300 rounded-xl text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-emerald-500 focus:border-transparent transition-all"
                      />
                    </div>
                  </div>

                  <button
                    type="submit"
                    disabled={officialLoading}
                    className="w-full py-2.5 px-4 bg-gradient-to-r from-sky-600 to-cyan-600 hover:from-sky-500 hover:to-cyan-500 disabled:opacity-60 text-white rounded-xl text-sm font-semibold shadow-lg shadow-sky-600/20 transition-all flex items-center justify-center gap-2 mt-2"
                  >
                    {officialLoading ? (
                      <span className="inline-block w-4 h-4 border-2 border-white border-t-transparent rounded-full animate-spin" />
                    ) : (
                      <>
                        <Shield className="w-4 h-4" />
                        <span>Send MFA Verification Code</span>
                      </>
                    )}
                  </button>

                  <button
                    type="button"
                    onClick={handleDemoAdminFill}
                    disabled={officialLoading}
                    className="w-full py-2 px-3 bg-slate-50 hover:bg-emerald-50 border border-slate-200 hover:border-emerald-200 text-slate-600 hover:text-emerald-700 rounded-xl text-xs font-semibold transition-all flex items-center justify-center gap-1.5 disabled:opacity-60"
                  >
                    <span>Demo Auto-Fill (Admin: ADM-1001)</span>
                  </button>
                </form>
              ) : (
                /* ============================================================
                   ADMIN STEP 2: OTP VERIFICATION
                   ============================================================ */

                <form
                  onSubmit={handleOfficialVerifyOtp}
                  className="space-y-3.5"
                >

                  <div className="p-3 bg-sky-50 border border-sky-200 rounded-xl text-xs text-sky-900 flex items-center justify-between gap-2">

                    <div>
                      <p className="font-semibold">
                        Verification code sent to registered contact.
                      </p>

                      <p className="text-[11px] text-sky-700 mt-0.5">
                        Administrator: {officialId.trim().toUpperCase()}
                      </p>
                    </div>

                    <button
                      type="button"
                      onClick={handleBackToOfficialCredentials}
                      className="text-sky-700 hover:text-sky-900 font-bold underline text-[11px] flex-shrink-0"
                    >
                      Back
                    </button>
                  </div>

                  <div>
                    <div className="flex items-center justify-between gap-2 mb-1.5">
                      <label className="block text-xs font-semibold text-slate-700">
                        MFA Verification Code
                      </label>
                      {officialDemoOtp && (
                        <button
                          type="button"
                          onClick={() => setOfficialOtp(officialDemoOtp)}
                          className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-emerald-50 border border-emerald-200 text-[11px] font-semibold text-emerald-700 hover:bg-emerald-100 transition-colors"
                        >
                          Demo OTP: <span className="font-mono">{officialDemoOtp}</span>
                        </button>
                      )}
                    </div>

                    <div className="relative">
                      <div className="absolute inset-y-0 left-0 pl-3.5 flex items-center pointer-events-none text-slate-400">
                        <KeyRound className="w-4 h-4" />
                      </div>

                      <input
                        type="text"
                        maxLength={6}
                        value={officialOtp}
                        onChange={(e) =>
                          setOfficialOtp(
                            e.target.value
                              .replace(/\D/g, '')
                              .slice(0, 6)
                          )
                        }
                        placeholder="6-digit code"
                        inputMode="numeric"
                        autoComplete="one-time-code"
                        autoFocus
                        className="w-full pl-10 pr-3.5 py-2.5 bg-white border border-slate-300 rounded-xl text-sm font-mono tracking-widest text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-emerald-500 focus:border-transparent transition-all"
                      />
                    </div>

                    <p className="text-[11px] text-slate-500 mt-1">
                      Enter the one-time code sent to the administrator&apos;s registered contact.
                    </p>
                  </div>

                  <button
                    type="submit"
                    disabled={officialLoading}
                    className="w-full py-2.5 px-4 bg-gradient-to-r from-emerald-600 to-teal-600 hover:from-emerald-500 hover:to-teal-500 disabled:opacity-60 text-white rounded-xl text-sm font-semibold shadow-lg shadow-emerald-600/20 transition-all flex items-center justify-center gap-2 mt-2"
                  >
                    {officialLoading ? (
                      <span className="inline-block w-4 h-4 border-2 border-white border-t-transparent rounded-full animate-spin" />
                    ) : (
                      <>
                        <Shield className="w-4 h-4" />
                        <span>Verify &amp; Authorize Command Center</span>
                      </>
                    )}
                  </button>
                </form>
              )}
            </div>
          )}
        </div>
      </main>
    </div>
  );
}
