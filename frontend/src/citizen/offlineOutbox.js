/**
 * RESILIO Offline Outbox - IndexedDB Engine for Low-Bandwidth & Disconnected Operations.
 * Manages queued SOS reports, detects online connectivity, and flushes to /api/v1/sos.
 */

const DB_NAME = 'resilio_outbox';
const DB_VERSION = 1;
const STORE_NAME = 'pending_sos';

let dbPromise = null;
const statusListeners = new Set();

function notifyListeners(count) {
  statusListeners.forEach((cb) => {
    try {
      cb(count);
    } catch (err) {
      console.error('Error notifying outbox listener:', err);
    }
  });
}

// Initialize or get IndexedDB connection
export function getDB() {
  if (dbPromise) return dbPromise;

  dbPromise = new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, DB_VERSION);

    request.onupgradeneeded = (event) => {
      const db = event.target.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        db.createObjectStore(STORE_NAME, { keyPath: 'id', autoIncrement: true });
      }
    };

    request.onsuccess = (event) => {
      resolve(event.target.result);
    };

    request.onerror = (event) => {
      reject(event.target.error);
    };
  });

  return dbPromise;
}

// Queue an SOS report in IndexedDB
export async function queueSOS(report) {
  const db = await getDB();
  const entry = {
    ...report,
    queued_at: new Date().toISOString(),
    retry_count: 0,
  };

  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readwrite');
    const store = tx.objectStore(STORE_NAME);
    const request = store.add(entry);

    request.onsuccess = async () => {
      const count = await getPendingCount();
      notifyListeners(count);
      resolve(request.result);

      // Attempt immediate background flush if network is available
      if (navigator.onLine) {
        flushOutbox();
      }
    };

    request.onerror = () => reject(request.error);
  });
}

// Get count of queued reports
export async function getPendingCount() {
  try {
    const db = await getDB();
    return new Promise((resolve) => {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const store = tx.objectStore(STORE_NAME);
      const request = store.count();
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => resolve(0);
    });
  } catch {
    return 0;
  }
}

// Flush pending reports with automatic multipart construction
let isFlushing = false;

export async function flushOutbox(onSuccessTicket = null) {
  if (isFlushing || !navigator.onLine) return;
  isFlushing = true;

  try {
    const db = await getDB();
    const items = await new Promise((resolve) => {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const store = tx.objectStore(STORE_NAME);
      const request = store.getAll();
      request.onsuccess = () => resolve(request.result || []);
      request.onerror = () => resolve([]);
    });

    for (const item of items) {
      try {
        const formData = new FormData();
        formData.append('lat', String(item.lat));
        formData.append('lng', String(item.lng));
        formData.append('gps_source', item.gps_source || 'LIVE_GPS');
        formData.append('session_token', item.session_token);
        if (item.note) formData.append('note', item.note);

        if (item.image_blob) {
          formData.append('media_file', item.image_blob, `sos_${Date.now()}.jpg`);
        }

        const headers = {};
        const authToken = localStorage.getItem('resilio_token');
        if (authToken) {
          headers['Authorization'] = `Bearer ${authToken}`;
        }

        const response = await fetch('/api/v1/sos', {
          method: 'POST',
          headers,
          body: formData,
        });

        if (response.ok) {
          const syncedTicket = await response.json();
          // Remove from store
          await new Promise((res) => {
            const txDel = db.transaction(STORE_NAME, 'readwrite');
            txDel.objectStore(STORE_NAME).delete(item.id);
            txDel.oncomplete = () => res();
          });

          if (onSuccessTicket) {
            onSuccessTicket(syncedTicket);
          }
        }
      } catch (postErr) {
        console.warn('Network delivery failed for queued outbox item, will retry:', postErr);
        break; // Stop loop and retry later
      }
    }
  } finally {
    isFlushing = false;
    const finalCount = await getPendingCount();
    notifyListeners(finalCount);
  }
}

// Subscribe to outbox pending count changes
export function subscribeOutbox(callback) {
  statusListeners.add(callback);
  getPendingCount().then(callback);
  return () => statusListeners.delete(callback);
}

// Register global browser online listener to auto-sync
if (typeof window !== 'undefined') {
  window.addEventListener('online', () => {
    console.log('[RESILIO Outbox] Device back online. Flushing queued SOS reports...');
    flushOutbox();
  });
}
