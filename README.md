# Kyozzi Investment Ltd — Auth Backend API

Node.js + Express + Supabase authentication and RBAC backend for the **Kyozzi Investment Ltd Loan Management Portal**.

## Roles

- `cashier`
- `supervisor`
- `boss`
- `field_officer`

## Security Architecture

- **No plaintext PINs:** Each 5-digit PIN is indexed via server-keyed HMAC-SHA256 (`pin_lookup_hash` using `PIN_PEPPER`) for O(1) lookup, and stored as a random-salted **scrypt** hash (`pin_hash`) verified with `crypto.timingSafeEqual`.
- **No browser token storage:** Sessions use opaque random tokens stored only as SHA-256 hashes in Supabase (`auth_sessions`) and sent via `HttpOnly` cookie (`kyozzi_session`).
- **Rate limiting & progressive lockout:** Sliding-window per-IP rate limiting (`429`) plus per-employee lockout (`423`) with exponential backoff.
- **Branch authorisation:** Always enforced server-side via `employee_branches`.
- **Supabase RLS:** Enabled on every table with zero public/anon policies. Only `SUPABASE_SERVICE_ROLE_KEY` accesses auth tables from this server.
- **Audit trail:** `auth_audit_logs` records auth events without ever logging or storing PINs.

## Setup

### 1. Run SQL in Supabase
Open your Supabase project → **SQL Editor**, paste the entire contents of [`supabase/auth_schema.sql`](./supabase/auth_schema.sql), and run it.

### 2. Install dependencies & configure `.env`
```powershell
cd backend
npm install
copy .env.example .env
```
Fill in `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`, and generate a random 64-character hex `PIN_PEPPER`:
```powershell
node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"
```

### 3. Bootstrap the first `boss` account
```powershell
npm run bootstrap:boss
```
This assigns the boss account to all active branches (`branch-natete`, `branch-yesu-amala`).

### 4. Start the API
```powershell
npm run dev
```
Runs at `http://localhost:4000`.

### 5. Connect the frontend
In `frontend/.env.local`:
```env
NEXT_PUBLIC_API_BASE_URL=http://localhost:4000
NEXT_PUBLIC_USE_MOCK_AUTH=false
```

## Endpoints

| Method | Path | Access | Purpose |
| --- | --- | --- | --- |
| `GET` | `/api/health` | Public | Service health check |
| `GET` | `/api/branches` | Public | Active branch directory |
| `POST` | `/api/auth/login` | Public (rate-limited) | Verify `{ pin, branchId }` and set `HttpOnly` session cookie |
| `POST` | `/api/auth/logout` | Public | Revoke session & clear cookie |
| `GET` | `/api/auth/me` | Authenticated | Return active session |
| `POST` | `/api/auth/employees` | `boss` | Create employee with hashed PIN, role & branches |
| `PATCH` | `/api/auth/employees/:id/pin` | `boss`, `supervisor` | Reset employee PIN & revoke sessions (supervisors: non-manager staff in shared branch) |
| `PATCH` | `/api/auth/employees/:id/unlock` | `boss`, `supervisor` | Unlock account & reset failure counters |
| `PATCH` | `/api/auth/employees/:id/status` | `boss` | Activate/deactivate employee & revoke sessions |
| `GET` | `/api/auth/audit-logs` | `boss` | Read authentication audit log |
