# 🌊 RESILIO — Integrated Flash Flood Resilience & AI Alert Platform

**RESILIO** is a full-stack, software-driven pre- and post-disaster flash flood prediction and alerting platform. Built without physical hardware sensor dependencies, it combines live **Open-Meteo** meteorological telemetry, a `scikit-learn` flash-flood prediction engine, PostGIS spatial geofencing, real-time WebSocket command-and-control, turn-by-turn evacuation shelter routing, and direct emergency helpline actions.

---

## ✨ Key Capabilities
- **AI Weather Prediction Engine (`scikit-learn` + Open-Meteo):**
  - Evaluates hydrological features (`rainfall_mmh`, `rainfall_3h_cum_mm`, `pressure_drop_hpa`, `humidity_pct`, `wind_gust_kmh`, `elevation_risk_factor`) using a `RandomForestClassifier` and `GradientBoostingRegressor` to classify PostGIS `flood_zones` into **`GREEN`**, **`YELLOW`**, **`ORANGE`**, and **`RED`** risk levels.
  - Fetches **authentic real-time Open-Meteo weather** (`current`, `hourly`, `6-day` forecast, sunrise/sunset, and Nominatim locality name) for `GREEN`/safe locations, while preserving simulated storm telemetry on active `RED`/`ORANGE`/`YELLOW` demo catchments (including `Basavanagudi — BMS College Catchment`).
- **Strict PostGIS Geofencing & Safe-Zone SOS Gating:**
  - `GET /api/v1/map/state?lat=...&lng=...` and `GET /api/v1/citizen/my-zone-alerts` use PostGIS `ST_Contains` so citizens in `GREEN`/safe areas see a calm **"All Clear — Your Area is Safe (Green Zone)"** status with zero Red/Orange banners and a hidden SOS button.
  - Citizens located inside an active `RED`, `ORANGE`, or `YELLOW` zone immediately receive only that zone's severity banner, nearest `OPEN` shelter route, and the floating **Emergency SOS** dispatch button (`POST /api/v1/sos`).
- **Zero-Manual-Work Admin AI Threat Console:**
  - Admins review live AI-predicted zone cards alongside an interactive Leaflet hazard map, receive real-time **Citizen SOS Alert** banners (`CITIZEN_SOS_ALERT`) with `Locate on Map` & `Send Alert` actions, and trigger one-click color-coded `RED`/`ORANGE`/`YELLOW` warnings to subscribed citizens within `2000m` via PostGIS `ST_DWithin`.
- **Modern Citizen & Auth Experience:**
  - **Light-Frosted Glassmorphic Auth Portal:** `Outfit` + `Plus Jakarta Sans` UI over a live Bengaluru OpenStreetMap backdrop, toggling between **Citizen Access** (OTP + optional GPS home coordinates) and **Officials Login** (`ADM-*` password + 2-step OTP).
  - **Deep Teal-Blue Atmospheric Weather Card:** Displays live Open-Meteo temperature, custom vector weather illustration, 6-day forecast, 4-slot hourly strip, atmospheric metrics, **Call Emergency Helpline**, and OSRM / geodesic **Near By Shelter** navigation.

---

## 🏗️ Repository Structure
```text
RESILIO-Disaster-Management-/
├── .gitignore                   # Secret, dependency & build exclusions
├── docker-compose.yml           # Full-stack PostGIS + FastAPI + Vite services
├── start-resilio.bat            # One-click Windows launcher (starts Docker & opens browser)
├── start-resilio.ps1            # PowerShell orchestration for full-stack startup
├── stop-resilio.bat             # One-click Docker Compose shutdown
├── README.md                    # Project overview & quickstart
├── RULEBOOK.md                  # Security, RBAC & engineering guardrails
├── ARCHITECTURE_AND_PLAN.md     # System blueprint & schema contracts
├── render.yaml                  # Free-tier Render deployment blueprint
├── shared/
│   └── api_contracts.md         # Locked REST & WebSocket payloads
├── scripts/
│   └── test_contracts.mjs       # Automated cross-module contract & security suite
├── database/                    # Module 1: PostgreSQL + PostGIS schemas & Bengaluru seeds
│   ├── 01_init_postgis.sql
│   ├── 02_seed_zones_shelters.sql
│   └── 03_spatial_queries.sql
├── backend/                     # Module 2: FastAPI, scikit-learn AI, WebSockets & Auth
│   ├── Dockerfile
│   ├── requirements.txt
│   ├── .env.example
│   └── app/
└── frontend/                    # React + Vite + Tailwind + Leaflet PWA
    ├── Dockerfile
    ├── vite.config.js
    ├── package.json
    ├── .env.example
    └── src/
        ├── shared/              # AuthContext, useLiveSocket, FloodMap, SlidingAuthPortal
        ├── citizen/             # Module 3: CitizenDashboard (Weather, Geofenced Alerts, Shelters, SOS)
        └── officials/           # Module 4: AdminDashboard, RbacManagementTab, AuditLogTab
```

---

## 🚀 Quickstart Guide

### Option A: One-Click Full Stack (Recommended on Windows)
Double-click **`start-resilio.bat`** (or run `.\start-resilio.bat` in PowerShell). It automatically:
1. Launches Docker Desktop if not running.
2. Starts **`resilio-postgis`** (`:5432`), **`resilio-backend`** (`:8000`), and **`resilio-frontend`** (`:5173`) via `docker compose up -d --build`.
3. Waits for health checks and opens **`http://localhost:5173`** in your browser.

To stop all containers: double-click **`stop-resilio.bat`** or run `docker compose down`.

### Option B: Docker Compose CLI
```bash
docker compose up -d --build
```
- Frontend App: `http://localhost:5173`
- Backend API Docs: `http://localhost:8000/docs`
- Live WebSocket Hub: `ws://localhost:8000/ws/live`

### Option C: Local Development (Without Backend/Frontend Containers)
1. **Database:**
   ```bash
   docker compose up -d db
   ```
2. **Backend (FastAPI + scikit-learn + WebSockets):**
   ```bash
   cd backend
   cp .env.example .env
   python -m venv venv
   # Windows: venv\Scripts\activate | Unix: source venv/bin/activate
   pip install -r requirements.txt
   uvicorn app.main:app --reload --port 8000
   ```
3. **Frontend (React + Vite PWA):**
   ```bash
   cd frontend
   cp .env.example .env
   npm install
   npm run dev
   ```

---

## 🔑 Pre-Seeded Test Credentials (Bengaluru Metro Basin)

- **Default Admin Password:** `ResilioPass@2026` (in dev/demo mode, `Admin@123` and `resilio123` are also accepted for `ADM-1001` / `ADM-1002`)
- **Demo OTP (`123456`):** When `ENVIRONMENT != "production"` (or `ALLOW_DEMO_OTP=true`), **`123456`** is accepted as the master demo OTP for both Citizen and Admin (`ADM-*`) logins, and `send-otp` returns `demo_otp: "123456"` with a hint pill in the UI.
- **One-Click Demo Auto-Fill:** The login portal includes **Demo Auto-Fill (Citizen: +919876543210)** and **Demo Auto-Fill (Admin: ADM-1001)** buttons that populate credentials, dispatch OTP, and pre-fill `123456`.

| Account | Role | ID / Contact | Seeded Location / Notes |
| :--- | :--- | :--- | :--- |
| **Admin 1** | `ADMIN` | `ADM-1001` | AI Threat Console, one-click zone alerts, SOS triage & audit logs |
| **Admin 2** | `ADMIN` | `ADM-1002` | Command center operations |
| **Citizen 1** | `CITIZEN` | `+919876543210` | Subscribed in `RED` Bellandur Lake Basin |
| **Citizen 2** | `CITIZEN` | `citizen.deepa@example.com` | Subscribed within 2km buffer of `RED` Bellandur zone |
| **Citizen 3** | `CITIZEN` | `+919876543212` | Subscribed in `ORANGE` Koramangala 4th Block Valley |
| **BMSCE Demo Zone** | *(Geo)* | `12.9410, 77.5655` | `ORANGE` Basavanagudi — BMS College Catchment |
| **Public Visitor** | *(No Login)* | *Zero-Login Button* | Live Open-Meteo weather, geofenced advisories, shelters & helpline |
