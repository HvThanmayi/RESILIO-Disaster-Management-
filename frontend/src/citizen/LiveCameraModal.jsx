import React, { useState, useEffect, useRef } from 'react';
import { Camera, AlertCircle, X, Check, RefreshCw, Send, ShieldAlert, Sparkles, Navigation } from 'lucide-react';
import { queueSOS } from './offlineOutbox';
import { useAuth } from '../shared/AuthContext';

export default function LiveCameraModal({ isOpen, onClose, onSosSubmitted }) {
  const { sessionToken, token } = useAuth();

  const [streamActive, setStreamActive] = useState(false);
  const [capturedBlob, setCapturedBlob] = useState(null);
  const [capturedPreviewUrl, setCapturedPreviewUrl] = useState(null);
  const [note, setNote] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [errorMessage, setErrorMessage] = useState('');

  // GPS 3-Second Race States
  const [gpsStatus, setGpsStatus] = useState('LOCKING'); // 'LOCKING' | 'LIVE_GPS' | 'CACHED_GPS'
  const [coordinates, setCoordinates] = useState({ lat: 13.015, lng: 80.22 }); // Baseline fallback

  const videoRef = useRef(null);
  const streamRef = useRef(null);
  const fileInputRef = useRef(null);

  // 1. Initiate 3-second GPS lock race on mount
  useEffect(() => {
    if (!isOpen) return;

    let timerId = null;
    let resolved = false;

    // Load last known cached coordinates from localStorage if available
    const lastCached = localStorage.getItem('resilio_last_gps');
    if (lastCached) {
      try {
        setCoordinates(JSON.parse(lastCached));
      } catch {}
    }

    // Set 3000ms strict timeout race
    timerId = setTimeout(() => {
      if (!resolved) {
        resolved = true;
        setGpsStatus('CACHED_GPS');
        console.warn('[RESILIO GPS] 3s GPS timeout exceeded. Falling back to CACHED_GPS.');
      }
    }, 3000);

    if (navigator.geolocation) {
      navigator.geolocation.getCurrentPosition(
        (pos) => {
          if (!resolved) {
            resolved = true;
            clearTimeout(timerId);
            const liveCoords = {
              lat: pos.coords.latitude,
              lng: pos.coords.longitude,
            };
            setCoordinates(liveCoords);
            setGpsStatus('LIVE_GPS');
            localStorage.setItem('resilio_last_gps', JSON.stringify(liveCoords));
          }
        },
        (err) => {
          if (!resolved) {
            resolved = true;
            clearTimeout(timerId);
            setGpsStatus('CACHED_GPS');
          }
        },
        { enableHighAccuracy: true, timeout: 3000, maximumAge: 5000 }
      );
    } else {
      resolved = true;
      clearTimeout(timerId);
      setGpsStatus('CACHED_GPS');
    }

    return () => {
      if (timerId) clearTimeout(timerId);
    };
  }, [isOpen]);

  // 2. Start Live WebRTC Environment Camera
  const startCamera = async () => {
    try {
      setErrorMessage('');
      const constraints = {
        video: {
          facingMode: { ideal: 'environment' },
          width: { ideal: 1280 },
          height: { ideal: 720 },
        },
        audio: false,
      };

      const stream = await navigator.mediaDevices.getUserMedia(constraints);
      streamRef.current = stream;
      if (videoRef.current) {
        videoRef.current.srcObject = stream;
      }
      setStreamActive(true);
    } catch (err) {
      console.warn('WebRTC camera not accessible, falling back to capture="environment" input:', err);
      setStreamActive(false);
      // Fallback: Trigger native camera file input
      if (fileInputRef.current) {
        fileInputRef.current.click();
      }
    }
  };

  const stopCamera = () => {
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((track) => track.stop());
      streamRef.current = null;
    }
    setStreamActive(false);
  };

  useEffect(() => {
    if (isOpen) {
      startCamera();
    } else {
      stopCamera();
      setCapturedBlob(null);
      setCapturedPreviewUrl(null);
      setNote('');
      setErrorMessage('');
    }
    return () => stopCamera();
  }, [isOpen]);

  // 3. Client-Side HTML5 Canvas Compression (Max Width 1024px, JPEG 0.72)
  const compressFrame = (sourceImageOrVideo, width, height) => {
    const canvas = document.createElement('canvas');
    const MAX_WIDTH = 1024;
    let targetWidth = width;
    let targetHeight = height;

    if (width > MAX_WIDTH) {
      targetHeight = Math.round((height * MAX_WIDTH) / width);
      targetWidth = MAX_WIDTH;
    }

    canvas.width = targetWidth;
    canvas.height = targetHeight;

    const ctx = canvas.getContext('2d');
    ctx.drawImage(sourceImageOrVideo, 0, 0, targetWidth, targetHeight);

    return new Promise((resolve) => {
      canvas.toBlob(
        (blob) => {
          resolve(blob);
        },
        'image/jpeg',
        0.72
      );
    });
  };

  // Capture from live WebRTC video feed
  const handleSnap = async () => {
    if (!videoRef.current) return;
    const video = videoRef.current;
    const blob = await compressFrame(video, video.videoWidth || 640, video.videoHeight || 480);
    stopCamera();
    setCapturedBlob(blob);
    setCapturedPreviewUrl(URL.createObjectURL(blob));
  };

  // Handle fallback capture="environment" file input
  const handleNativeCameraFallback = async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;

    const img = new Image();
    img.src = URL.createObjectURL(file);
    img.onload = async () => {
      const blob = await compressFrame(img, img.width, img.height);
      setCapturedBlob(blob);
      setCapturedPreviewUrl(URL.createObjectURL(blob));
    };
  };

  // Retake photo
  const handleRetake = () => {
    setCapturedBlob(null);
    if (capturedPreviewUrl) URL.revokeObjectURL(capturedPreviewUrl);
    setCapturedPreviewUrl(null);
    startCamera();
  };

  // 4. Submit Emergency SOS Report (Online direct or IndexedDB outbox queue)
  const handleSubmitSOS = async () => {
    setSubmitting(true);
    setErrorMessage('');

    const payload = {
      lat: coordinates.lat,
      lng: coordinates.lng,
      gps_source: gpsStatus,
      session_token: sessionToken,
      note: note.trim() || 'Urgent distress signal triggered.',
      image_blob: capturedBlob,
    };

    // If online, try direct dispatch
    if (navigator.onLine) {
      try {
        const formData = new FormData();
        formData.append('lat', String(payload.lat));
        formData.append('lng', String(payload.lng));
        formData.append('gps_source', payload.gps_source);
        formData.append('session_token', payload.session_token);
        formData.append('note', payload.note);
        if (payload.image_blob) {
          formData.append('media_file', payload.image_blob, 'live_sos.jpg');
        }

        const headers = {};
        if (token) headers['Authorization'] = `Bearer ${token}`;

        const res = await fetch('/api/v1/sos', {
          method: 'POST',
          headers,
          body: formData,
        });

        if (!res.ok) {
          throw new Error('Server returned an error, saving to offline outbox.');
        }

        const ticket = await res.json();
        onSosSubmitted(ticket);
        onClose();
        return;
      } catch (err) {
        console.warn('Direct upload failed. Enqueueing to offline IndexedDB outbox:', err);
      }
    }

    // Queue in IndexedDB Outbox
    try {
      await queueSOS(payload);
      onSosSubmitted({
        id: 'queued_' + Date.now(),
        lat: payload.lat,
        lng: payload.lng,
        gps_source: payload.gps_source,
        note: payload.note,
        status: 'ACTIVE',
        is_queued: true,
        created_at: new Date().toISOString(),
      });
      onClose();
    } catch (dbErr) {
      setErrorMessage('Failed to queue report in local outbox: ' + dbErr.message);
    } finally {
      setSubmitting(false);
    }
  };

  if (!isOpen) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/75 backdrop-blur-sm animate-fade-in">
      {/* Hidden fallback file input strictly enforcing live camera capture */}
      <input
        ref={fileInputRef}
        type="file"
        accept="image/*"
        capture="environment"
        onChange={handleNativeCameraFallback}
        className="hidden"
      />

      <div className="w-full max-w-lg bg-white rounded-3xl shadow-2xl overflow-hidden border border-slate-100 flex flex-col max-h-[90vh]">
        {/* Modal Header */}
        <div className="p-4 bg-red-600 text-white flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <ShieldAlert className="w-6 h-6 text-white animate-pulse" />
            <div>
              <h3 className="font-black text-sm tracking-wide uppercase">Trigger Live Emergency SOS</h3>
              <p className="text-[11px] text-red-100">Live camera capture & GPS telemetry required</p>
            </div>
          </div>
          <button
            onClick={onClose}
            className="w-8 h-8 rounded-full bg-white/20 hover:bg-white/30 flex items-center justify-center text-white transition-colors"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* GPS Status Indicator Banner */}
        <div className="px-4 py-2 bg-slate-100 border-b border-slate-200 flex items-center justify-between text-xs">
          <div className="flex items-center gap-2">
            <Navigation className="w-3.5 h-3.5 text-blue-600" />
            <span className="font-semibold text-slate-700">Telemetry:</span>
            <span
              className={`font-mono text-[11px] font-bold px-2 py-0.5 rounded ${
                gpsStatus === 'LIVE_GPS'
                  ? 'bg-emerald-100 text-emerald-800'
                  : 'bg-amber-100 text-amber-800'
              }`}
            >
              {gpsStatus === 'LOCKING' ? 'Acquiring GPS...' : gpsStatus}
            </span>
          </div>
          <span className="text-[11px] font-mono text-slate-500">
            {coordinates.lat.toFixed(4)}, {coordinates.lng.toFixed(4)}
          </span>
        </div>

        {/* Modal Body */}
        <div className="p-4 sm:p-5 overflow-y-auto space-y-4 flex-1">
          {errorMessage && (
            <div className="p-3 bg-red-50 border border-red-200 rounded-xl text-red-700 text-xs font-semibold flex items-center gap-2">
              <AlertCircle className="w-4 h-4 flex-shrink-0" />
              <span>{errorMessage}</span>
            </div>
          )}

          {/* Camera Viewport / Captured Preview */}
          <div className="relative aspect-video bg-slate-900 rounded-2xl overflow-hidden shadow-inner flex items-center justify-center border border-slate-800">
            {capturedPreviewUrl ? (
              <img
                src={capturedPreviewUrl}
                alt="Captured Disaster Scene"
                className="w-full h-full object-cover"
              />
            ) : streamActive ? (
              <video
                ref={videoRef}
                autoPlay
                playsInline
                muted
                className="w-full h-full object-cover"
              />
            ) : (
              <div className="text-center p-4 text-slate-400">
                <Camera className="w-10 h-10 mx-auto mb-2 text-slate-500" />
                <p className="text-xs">Live camera inactive or preparing...</p>
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  className="mt-3 text-xs font-bold px-3 py-1.5 rounded-lg bg-blue-600 text-white"
                >
                  Open Camera
                </button>
              </div>
            )}

            {/* Overlay Watermark Badge */}
            <div className="absolute top-2 left-2 px-2 py-1 rounded bg-black/60 backdrop-blur-md text-white text-[10px] font-mono flex items-center gap-1.5">
              <span className="w-2 h-2 rounded-full bg-red-500 animate-ping" />
              LIVE DISASTER VERIFICATION
            </div>
          </div>

          {/* Camera Action Buttons */}
          <div className="flex items-center justify-center gap-3">
            {capturedPreviewUrl ? (
              <button
                type="button"
                onClick={handleRetake}
                className="py-2 px-4 rounded-xl border border-slate-300 text-slate-700 text-xs font-bold hover:bg-slate-50 transition-colors flex items-center gap-1.5"
              >
                <RefreshCw className="w-3.5 h-3.5" />
                Retake Photo
              </button>
            ) : (
              streamActive && (
                <button
                  type="button"
                  onClick={handleSnap}
                  className="py-2.5 px-6 rounded-xl bg-slate-900 text-white text-xs font-bold hover:bg-slate-800 shadow-lg flex items-center gap-2"
                >
                  <Camera className="w-4 h-4 text-red-500" />
                  Capture Photo
                </button>
              )
            )}
          </div>

          {/* Situation Notes Input */}
          <div>
            <label className="block text-xs font-bold text-slate-700 mb-1">
              Distress Situation & Hazards
            </label>
            <textarea
              rows={3}
              value={note}
              onChange={(e) => setNote(e.target.value)}
              placeholder="e.g. Water depth approx 1.5m, 2 elderly family members stranded on ground floor, power disconnected."
              className="w-full p-3 bg-slate-50 border border-slate-300 rounded-xl text-xs text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-red-500 focus:bg-white transition-all resize-none"
            />
          </div>
        </div>

        {/* Modal Footer */}
        <div className="p-4 bg-slate-50 border-t border-slate-200 flex items-center justify-end gap-3">
          <button
            type="button"
            onClick={onClose}
            className="py-2.5 px-4 rounded-xl text-xs font-bold text-slate-600 hover:text-slate-800 transition-colors"
          >
            Cancel
          </button>
          <button
            type="button"
            disabled={submitting}
            onClick={handleSubmitSOS}
            className="py-2.5 px-6 rounded-xl bg-red-600 hover:bg-red-700 active:bg-red-800 disabled:opacity-60 text-white text-xs font-black uppercase tracking-wider shadow-lg shadow-red-600/30 flex items-center gap-2 transition-all"
          >
            {submitting ? (
              <span className="inline-block w-4 h-4 border-2 border-white border-t-transparent rounded-full animate-spin" />
            ) : (
              <>
                <Send className="w-4 h-4" />
                <span>Transmit Distress Signal</span>
              </>
            )}
          </button>
        </div>
      </div>
    </div>
  );
}
