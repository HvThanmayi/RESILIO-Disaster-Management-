// RESILIO Contract & Integration Verification Suite
import fs from 'fs';
import path from 'path';

console.log('====================================================');
console.log('🧪 RUNNING RESILIO INTEGRATION & CONTRACT AUDIT');
console.log('====================================================');

let passedTests = 0;
let totalTests = 0;

function assert(condition, message) {
  totalTests++;
  if (condition) {
    console.log(`  ✅ PASS: ${message}`);
    passedTests++;
  } else {
    console.error(`  ❌ FAIL: ${message}`);
  }
}

// 1. Secrets & Env Verification
const backendEnvEx = fs.readFileSync('backend/.env.example', 'utf-8');
const frontendEnvEx = fs.readFileSync('frontend/.env.example', 'utf-8');
const gitignore = fs.readFileSync('.gitignore', 'utf-8');

assert(!fs.existsSync('.env') && !fs.existsSync('backend/.env') && !fs.existsSync('frontend/.env'), 'No active .env secret files committed in git tree');
assert(gitignore.includes('.env') && gitignore.includes('node_modules'), '.gitignore covers secrets and node_modules');
assert(backendEnvEx.includes('DATABASE_URL') && backendEnvEx.includes('JWT_SECRET') && backendEnvEx.includes('OPENWEATHER_API_KEY'), 'backend/.env.example contains all required backend keys');
assert(frontendEnvEx.includes('VITE_API_URL') && frontendEnvEx.includes('VITE_WS_URL'), 'frontend/.env.example contains matching VITE_API_URL and VITE_WS_URL');

// 2. Database ENUM & Security Rules
const initSql = fs.readFileSync('database/01_init_postgis.sql', 'utf-8');
const seedSql = fs.readFileSync('database/02_seed_zones_shelters.sql', 'utf-8');
const modelsPy = fs.readFileSync('backend/app/models.py', 'utf-8');

const requiredEnums = [
  'ADMIN', 'RESCUE_LEAD', 'CITIZEN',
  'ACTIVE', 'REVOKED',
  'SAFE', 'WATCH', 'WARNING', 'EVACUATE',
  'OPEN', 'FULL',
  'LIVE_GPS', 'CACHED_GPS',
  'DISPATCHED', 'EN_ROUTE', 'ON_SCENE', 'RESOLVED'
];

requiredEnums.forEach(val => {
  assert(initSql.includes(val) && modelsPy.includes(val), `Enum value '${val}' exists in both PostGIS DDL and SQLAlchemy models`);
});

// Forbidden Identity / Role Audit in Schema Columns & Properties
// Ensure no column or model attribute is named after government IDs or dispatcher
const forbiddenTerms = [/\baadhaar\b/i, /\bpan\b/i, /\bpan_number\b/i, /\bdispatcher\b/i];

// Check DDL column definitions (stripping SQL comments)
const sqlWithoutComments = initSql.replace(/--.*$/gm, '');
const modelsWithoutComments = modelsPy.replace(/#.*$/gm, '');

let forbiddenFound = false;
forbiddenTerms.forEach(term => {
  // Check if used as a column or field name
  if (/(\bcolumn\b|\bvarchar\b|\btext\b|\bstring\b).*aadhaar/i.test(sqlWithoutComments) ||
      /(\bcolumn\b|\bvarchar\b|\btext\b|\bstring\b).*pan/i.test(sqlWithoutComments) ||
      /\bdispatcher\b/i.test(sqlWithoutComments) ||
      /\bdispatcher\b/i.test(modelsWithoutComments) ||
      /aadhaar\s*=/i.test(modelsWithoutComments) ||
      /pan\s*=/i.test(modelsWithoutComments)) {
    forbiddenFound = true;
  }
});
assert(!forbiddenFound, 'Zero government IDs and zero intermediate Dispatcher roles in schemas');

// 3. Single-Active SOS Index in DB
assert(initSql.includes('CREATE UNIQUE INDEX') && initSql.includes('WHERE status != \'RESOLVED\''), 'Database partial unique index enforces single-active-ticket anti-spam');

// 4. Immutability trigger in DB
assert(initSql.includes('trg_fn_prevent_audit_log_mutation') && initSql.includes('BEFORE UPDATE OR DELETE ON audit_logs'), 'Immutability trigger protects audit_logs against mutation or deletion');

// 5. REST & WebSocket API Contract Matching
const routesPy = fs.readFileSync('backend/app/routers/sos.py', 'utf-8') + 
                 fs.readFileSync('backend/app/routers/auth.py', 'utf-8') + 
                 fs.readFileSync('backend/app/routers/map_admin.py', 'utf-8');

const expectedRoutes = [
  '/citizen/send-otp',
  '/citizen/verify-otp',
  '/official/login',
  '/safe',
  '/assign',
  '/status',
  '/history',
  '/map/state',
  '/shelters/nearest',
  '/admin/users/{target_user_id}/revoke',
  '/admin/audit-logs',
  '/admin/zones/{zone_id}/override'
];

expectedRoutes.forEach(r => {
  assert(routesPy.includes(r), `FastAPI router declares route pattern '${r}'`);
});

// WebSocket Events Check
const wsPy = fs.readFileSync('backend/app/ws_manager.py', 'utf-8');
const wsClient = fs.readFileSync('frontend/src/shared/useLiveSocket.js', 'utf-8');

const wsEvents = [
  'SOS_CREATED',
  'SOS_UPDATED',
  'SOS_RESOLVED',
  'WEATHER_ALERT_UPDATED',
  'ACCESS_REVOKED'
];

wsEvents.forEach(evt => {
  assert(wsPy.includes(evt) && (wsClient.includes(evt) || fs.readFileSync('frontend/src/officials/AdminDashboard.jsx', 'utf-8').includes(evt)), `WebSocket event '${evt}' aligned across backend hub and frontend subscribers`);
});

// 6. CORS check
const mainPy = fs.readFileSync('backend/app/main.py', 'utf-8');
assert(mainPy.includes('CORSMiddleware') && mainPy.includes('allow_origins=settings.ALLOWED_ORIGINS'), 'FastAPI CORS middleware actively configured');

// 7. Seed Credentials Verification
assert(seedSql.includes('ADM-1001') && seedSql.includes('ADM-1002'), 'Seed SQL contains ADM-1001 and ADM-1002 Admin accounts');
assert(seedSql.includes('RES-2001') && seedSql.includes('RES-2002') && seedSql.includes('RES-2003'), 'Seed SQL contains RES-2001, RES-2002, RES-2003 Rescue Lead accounts');
assert(seedSql.includes('ResilioPass@2026'), 'Seed SQL documents default official password');

console.log('====================================================');
console.log(`🏁 AUDIT COMPLETE: ${passedTests}/${totalTests} CHECKS PASSED`);
console.log('====================================================');
if (passedTests !== totalTests) {
  process.exit(1);
}
