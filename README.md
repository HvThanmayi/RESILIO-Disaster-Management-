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
RESILIO-Disaster-Management-/
├── .gitignore                   # Secret, dependency & upload exclusions
├── docker-compose.yml           # PostgreSQL 16 + PostGIS local container
├── README.md                    # Project overview & quickstart
├── RULEBOOK.md                  # Security, RBAC & engineering guardrails
├── ARCHITECTURE_AND_PLAN.md     # System blueprint & schema contracts
├── shared/
│   └── api_contracts.md         # Locked REST & WebSocket payloads
├── database/                    # Module 1: PostgreSQL + PostGIS schemas & seeds
├── backend/                     # Module 2: FastAPI, WebSockets, Auth & Weather Worker
└── frontend/                    # React + Vite + Tailwind + Leaflet PWA
    └── src/
        ├── shared/              # AuthContext, WebSocket Client, Map Core, Sliding Login
        ├── citizen/             # Module 3: Citizen Dashboard, Live Camera, Offline Outbox
        └── officials/           # Module 4: Admin Command Center & Rescue Lead Console
```

---

## 🚀 Quickstart Guide

### 1. Database (Docker Compose or Native PostGIS)
Using Docker Compose:
```bash
docker compose up -d
```
Or using native PostgreSQL 16 + PostGIS:
```bash
cd database
psql -U postgres -d postgres -c "CREATE DATABASE resilio;"
psql -U postgres -d resilio -f 01_init_postgis.sql
psql -U postgres -d resilio -f 02_seed_zones_shelters.sql
psql -U postgres -d resilio -f 03_spatial_queries.sql
```

### 2. Backend (FastAPI + WebSockets)
```bash
cd backend
cp .env.example .env
python -m venv venv
# Windows: venv\Scripts\activate | Unix: source venv/bin/activate
pip install -r requirements.txt
uvicorn app.main:app --reload --port 8000
```
- Interactive API Docs: `http://localhost:8000/docs`
- Live WebSocket Hub: `ws://localhost:8000/ws/live`

### 3. Frontend (React + Vite PWA)
```bash
cd frontend
cp .env.example .env
npm install
npm run dev
```
- Open `http://localhost:5173` in your browser.

---

## 🔑 Pre-Seeded Test Credentials

- **Default Official Password:** `ResilioPass@2026`
- **Default Official MFA Code:** `000000`
- **Default Citizen OTP (Dev Mode):** `123456`

| Account | Role | ID / Contact | Notes |
| :--- | :--- | :--- | :--- |
| **Admin 1** | `ADMIN` | `ADM-1001` | Full command center, dispatch & RBAC revocation |
| **Admin 2** | `ADMIN` | `ADM-1002` | Command center operations |
| **Rescue Lead 1** | `RESCUE_LEAD` | `RES-2001` | Field console (`EN_ROUTE` $\rightarrow$ `ON_SCENE` $\rightarrow$ `RESCUED`) |
| **Rescue Lead 2** | `RESCUE_LEAD` | `RES-2002` | Field console operations |
| **Rescue Lead 3** | `RESCUE_LEAD` | `RES-2003` | Field console operations |
| **Citizen Demo** | `CITIZEN` | `+919876543210` | Citizen PWA with past distress signal history |
| **Guest SOS** | `GUEST_SOS` | *One-Tap Button* | Zero-login single active SOS & nearest shelters |
