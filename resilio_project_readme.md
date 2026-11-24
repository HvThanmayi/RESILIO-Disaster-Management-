# 🌊 RESILIO — Integrated Flash Flood Resilience & Emergency Response Platform

**RESILIO** is a full-stack, software-driven pre- and post-disaster flash flood resilience platform. Built without physical hardware sensor dependencies, it combines live meteorological telemetry, PostGIS spatial geofencing, offline-resilient Progressive Web App (PWA) reporting, and real-time WebSocket command-and-control.

---

## ✨ Key Capabilities
- **Unified Sliding Landing Portal:** Full-screen interactive Leaflet.js flood map overlaid with a single frosted-glass card featuring a smooth toggle between **Citizen Access** (Mobile/Email OTP + Zero-Login Emergency Guest SOS) and **Officials Login** (`ADM-*` Admin vs. `RES-*` Field Rescue Lead automatic role routing).
- **Persistent Sessions:** Authenticated users remain logged in across browser restarts until explicit sign-out or Admin access revocation.
- **Low-Bandwidth Live SOS Engine:**
  - Enforces live camera capture only (gallery uploads disabled).
  - Compresses media client-side via HTML5 Canvas and applies a 3-second GPS lock fallback.
  - Queues offline reports in **IndexedDB** and auto-syncs when connectivity returns.
  - Prevents queue spam via single-active-ticket enforcement and provides a one-tap **`I AM SAFE`** resolution button.
- **Real-Time Command & Field Operations:**
  - Bi-directional WebSocket sync between Citizen SOS pins, Admin Command Center, and Field Rescue Lead consoles.
  - Automated OpenWeatherMap rainfall threshold alerts (`WATCH`, `WARNING`, `EVACUATE`) mapped onto PostGIS hazard polygons.
  - Strict RBAC user management with immutable audit logs and instant revocation alerts.

---

## 🏗️ Repository Structure
```text
resilio/
├── RULEBOOK.md                  # Mandatory Git, Security & AI Rules
├── README.md                    # Project Overview & Quickstart
├── ARCHITECTURE_AND_PLAN.md     # Full System Blueprint & AI Context
├── shared/
│   └── api_contracts.md         # Locked REST & WebSocket Payloads
├── database/                    # Module 1: PostgreSQL + PostGIS Schemas & Seeds
├── backend/                     # Module 2: FastAPI, WebSockets, Auth & Weather Worker
└── frontend/                    # React + Vite + Tailwind + Leaflet PWA
    └── src/
        ├── shared/              # AuthContext, WebSocket Client, Map Core, Sliding Login
        ├── citizen/             # Module 3: Citizen Dashboard, Live Camera, Offline Outbox
        └── officials/           # Module 4: Admin Command Center & Rescue Lead Console
```

---

## 🚀 Local Setup Quickstart

### 1. Database (PostgreSQL + PostGIS)
```bash
cd database
psql -U postgres -f 01_init_postgis.sql
psql -U postgres -d resilio -f 02_seed_zones_shelters.sql
```

### 2. Backend (FastAPI)
```bash
cd backend
python -m venv venv
source venv/bin/activate  # Windows: venv\Scripts\activate
pip install -r requirements.txt
cp .env.example .env
uvicorn app.main:app --reload --port 8000
```

### 3. Frontend (React + Vite PWA)
```bash
cd frontend
npm install
cp .env.example .env
npm run dev
```