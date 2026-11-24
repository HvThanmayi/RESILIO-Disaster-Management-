# 🛡️ RESILIO — Engineering & AI Rulebook

> **MANDATORY NOTICE FOR TEAM MEMBERS & AI AGENTS:**  
> Read and enforce every rule in this document before writing code, running terminal commands, or modifying repository files.

---

## 1. Git & Branch Governance (Zero-Tolerance Policy)
1. **Strict Branch Isolation:** Every team member MUST work exclusively on their designated feature branch. Never write code on `main` or `master`.
   - **Member 1 (Database & Spatial Lead):** `feature/db-postgis-schema`
   - **Member 2 (Backend API & WebSockets Lead):** `feature/backend-fastapi-core`
   - **Member 3 (Citizen PWA & Offline SOS Lead):** `feature/frontend-citizen-pwa`
   - **Member 4 (Command Center & RBAC UI Lead):** `feature/frontend-officials-ui`
2. **Pre-Work Branch Verification:** Before making any edits or running AI code generation, verify your active branch:
   ```bash
   git status
   git checkout -b <your-assigned-feature-branch>
   ```
3. **No Direct Pushes to `main`:** Pushing directly to `main` (`git push origin main`) is strictly prohibited.
4. **Owner-Reviewed Pull Requests Only:** To merge work into `main`, open a Pull Request (PR) from your `feature/*` branch into `main`. Merging is permitted **only after** the Repository Owner reviews the diff, verifies integration tests, and approves the merge.
5. **Commit Hygiene:** Use clear, scoped commit messages:
   - `feat(db): add PostGIS spatial indexes for flood_zones`
   - `feat(api): implement WebSocket SOS broadcast and JWT revocation`
   - `feat(citizen): add canvas image compression and IndexedDB outbox`
   - `feat(officials): build unified sliding login and Admin RBAC panel`

---

## 2. Security, Privacy & RBAC Guardrails
1. **No Government IDs / Aadhaar Collection:** Citizen authentication is strictly limited to **Mobile Number or Email + Time-Bound OTP** (plus ephemeral `Guest SOS`). Never add fields, schemas, or parsers for Aadhaar, PAN, or government identity numbers.
2. **Role-Based Access Control (RBAC):**
   - Only three official/system tiers exist: `ADMIN`, `RESCUE_LEAD`, and `CITIZEN` (plus `GUEST_SOS` token). There is **no** intermediate Dispatcher role.
   - Backend endpoints must validate JWT role claims on every request.
   - Revoking a `RESCUE_LEAD` account immediately invalidates their JWT and emits a live WebSocket `ACCESS_REVOKED` event that locks their UI.
3. **Persistent Session Policy:** Authenticated sessions remain active across browser restarts via secure storage until the user explicitly clicks **Sign Out** or their access is revoked by an Admin.
4. **Anti-Spam Single-Ticket Enforcement:** One active SOS ticket per citizen account or browser token (`localStorage` / `IndexedDB`). Subsequent submissions update the existing active ticket until resolved (`I AM SAFE` or `RESCUED`).
5. **Live-Only Media Integrity:** Citizen SOS media capture must enforce live camera capture (`capture="environment"` / WebRTC). Local gallery file selection is strictly disabled.
6. **Secrets Management:** Never commit `.env` files, API keys (OpenWeatherMap, Twilio/SMTP, S3), or JWT secrets. Always update `.env.example` when adding new environment variables.

---

## 3. Cross-Module Integration Rules (Preventing Merge Conflicts)
1. **Directory Ownership:** Team members must only modify files inside their module's directory unless coordinating a shared contract change via PR:
   - `/database` $\rightarrow$ Member 1
   - `/backend` $\rightarrow$ Member 2
   - `/frontend/src/citizen` $\rightarrow$ Member 3
   - `/frontend/src/officials` $\rightarrow$ Member 4
   - `/shared/contracts` $\rightarrow$ Shared API & WebSocket schemas (locked after Phase 1 sign-off).
2. **Contract-First Development:** Frontend modules must consume the exact JSON field names and WebSocket event types defined in `ARCHITECTURE_AND_PLAN.md` so backend integration requires zero refactoring.