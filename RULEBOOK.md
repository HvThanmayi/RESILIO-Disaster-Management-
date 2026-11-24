# 🛡️ RESILIO — Engineering & AI Rulebook

> **MANDATORY NOTICE FOR TEAM MEMBERS & AI AGENTS:**  
> Read and enforce every rule in this document before writing code, running terminal commands, or modifying repository files.

---

## 1. Git & Branch Governance
1. **Commit Hygiene:** Use clear, scoped conventional commits:
   - `feat(db): initialize PostGIS schema, spatial indexes, and seed data`
   - `feat(api): build FastAPI core, RBAC JWT auth, WebSocket hub, and weather worker`
   - `feat(citizen): implement sliding portal, live camera SOS, and IndexedDB offline outbox`
   - `feat(officials): build Admin Command Center, RBAC revocation, and Rescue Lead console`
   - `fix(integration): align contracts and WebSocket event payloads`

---

## 2. Security, Privacy & RBAC Guardrails
1. **No Government IDs / Aadhaar Collection:** Citizen authentication is strictly limited to **Mobile Number or Email + Time-Bound OTP** (plus ephemeral `Guest SOS`). Never add fields, schemas, or parsers for Aadhaar, PAN, or government identity numbers.
2. **Role-Based Access Control (RBAC):**
   - Only three official/system tiers exist: `ADMIN`, `RESCUE_LEAD`, and `CITIZEN` (plus `GUEST_SOS` token). There is **no** intermediate Dispatcher role.
   - Backend endpoints validate JWT role claims and live database `status == 'ACTIVE'` on every protected request.
   - Revoking a `RESCUE_LEAD` account immediately invalidates their session and emits a live WebSocket `ACCESS_REVOKED` event that locks their UI instantly.
3. **Persistent Session Policy:** Authenticated sessions remain active across browser restarts via secure storage until the user explicitly clicks **Sign Out** or their access is revoked by an Admin.
4. **Anti-Spam Single-Ticket Enforcement:** One active SOS ticket per citizen account or browser token (`localStorage` / `IndexedDB`). Subsequent submissions update the existing active ticket until resolved (`I AM SAFE` or `RESCUED`).
5. **Live-Only Media Integrity:** Citizen SOS media capture must enforce live camera capture (`capture="environment"` / WebRTC). Local gallery file selection is strictly disabled.
6. **Secrets Management:** Never commit `.env` files, API keys (OpenWeatherMap, Twilio/SMTP, S3), or JWT secrets. Always update `.env.example` when adding new environment variables.

---

## 3. Cross-Module Architecture
1. **Directory Ownership:**
   - `/database` $\rightarrow$ PostgreSQL 16 + PostGIS initialization, spatial indexes, triggers, and seeds.
   - `/backend` $\rightarrow$ FastAPI application, async SQLAlchemy 2.0, GeoAlchemy2, JWT auth, WebSocket hub, and weather worker.
   - `/frontend/src/shared` $\rightarrow$ AuthContext, useLiveSocket, FloodMap, SlidingAuthPortal.
   - `/frontend/src/citizen` $\rightarrow$ Citizen Dashboard, Live Camera Modal, IndexedDB Offline Outbox.
   - `/frontend/src/officials` $\rightarrow$ Admin Command Center, Ticket Inspector Modal, RBAC Panel, Audit Trail, and Field Rescue Lead Console.
   - `/shared/api_contracts.md` $\rightarrow$ Locked REST and WebSocket contracts.
