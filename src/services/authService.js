import { env } from "../config/env.js";
import { supabase } from "../config/supabase.js";
import { AppError } from "../utils/errors.js";
import {
  computePinLookupHash,
  generateSessionToken,
  hashSessionToken,
  runDummyPinVerification,
  verifyPinHash,
} from "../utils/pinCrypto.js";

function mapBranchRow(row) {
  return {
    id: row.id,
    code: row.code,
    name: row.name,
    description: row.description,
  };
}

function formatSessionResponse({
  employee,
  branch,
  authorisedBranchIds,
  authenticatedAt,
  expiresAt,
}) {
  return {
    employee: {
      id: employee.id,
      employeeCode: employee.employee_code,
      displayName: employee.full_name,
      role: employee.role,
      authorisedBranchIds,
    },
    branch: mapBranchRow(branch),
    authenticatedAt,
    expiresAt,
  };
}

/**
 * Writes an authentication audit log entry.
 * Fire-and-forget safe: never blocks login failure responses on logging errors.
 * IMPORTANT: Never pass PINs or secrets inside metadata.
 */
export async function recordAuditLog({
  eventType,
  employeeId = null,
  actorId = null,
  branchId = null,
  ipAddress = null,
  userAgent = null,
  metadata = {},
}) {
  try {
    await supabase.from("auth_audit_logs").insert({
      event_type: eventType,
      employee_id: employeeId,
      actor_id: actorId,
      branch_id: branchId,
      ip_address: ipAddress,
      user_agent: userAgent,
      metadata,
    });
  } catch (error) {
    console.error("[audit] Failed to write auth audit log:", error?.message);
  }
}

/**
 * Returns all active branches sorted by name.
 */
export async function listActiveBranches() {
  const { data, error } = await supabase
    .from("branches")
    .select("id, code, name, description")
    .eq("is_active", true)
    .order("name", { ascending: true });

  if (error) {
    throw new AppError(
      503,
      "SERVER_UNAVAILABLE",
      "Unable to load branch directory right now."
    );
  }

  return (data ?? []).map(mapBranchRow);
}

/**
 * Increments failed attempts and applies progressive lockout once threshold is met.
 */
async function registerFailedEmployeeAttempt(employee) {
  const nextAttempts = (employee.failed_attempts ?? 0) + 1;
  const shouldLock = nextAttempts >= env.LOCKOUT_THRESHOLD;

  const updatePayload = {
    failed_attempts: shouldLock ? 0 : nextAttempts,
  };

  if (shouldLock) {
    const nextLockoutCount = (employee.lockout_count ?? 0) + 1;
    const lockMinutes = Math.min(
      env.LOCKOUT_MAX_MINUTES,
      env.LOCKOUT_BASE_MINUTES * 2 ** (nextLockoutCount - 1)
    );
    updatePayload.lockout_count = nextLockoutCount;
    updatePayload.locked_until = new Date(
      Date.now() + lockMinutes * 60 * 1000
    ).toISOString();
  }

  await supabase
    .from("employees")
    .update(updatePayload)
    .eq("id", employee.id);

  return { shouldLock, lockedUntil: updatePayload.locked_until ?? null };
}

/**
 * Revokes all active sessions belonging to an employee.
 */
export async function revokeAllEmployeeSessions(employeeId) {
  await supabase
    .from("auth_sessions")
    .update({ revoked_at: new Date().toISOString() })
    .eq("employee_id", employeeId)
    .is("revoked_at", null);
}

/**
 * Authenticates an employee using a 5-digit PIN and selected branch ID.
 * Returns { rawToken, session } so the controller can set the HttpOnly cookie.
 */
export async function authenticateWithPin({
  pin,
  branchId,
  ipAddress,
  userAgent,
}) {
  // 1. Verify selected branch exists and is active (fast PK lookup).
  const { data: branch, error: branchError } = await supabase
    .from("branches")
    .select("id, code, name, description, is_active")
    .eq("id", branchId)
    .maybeSingle();

  if (branchError) {
    throw new AppError(
      503,
      "SERVER_UNAVAILABLE",
      "The authentication service is currently unavailable. Please try again shortly."
    );
  }

  if (!branch || !branch.is_active) {
    throw new AppError(
      400,
      "VALIDATION_ERROR",
      "The selected branch is invalid or currently inactive."
    );
  }

  // 2. O(1) indexed blind-index lookup using server-side PIN_PEPPER.
  const pinLookupHash = computePinLookupHash(pin);
  const { data: employee, error: empError } = await supabase
    .from("employees")
    .select(
      "id, employee_code, full_name, role, pin_hash, is_active, failed_attempts, lockout_count, locked_until"
    )
    .eq("pin_lookup_hash", pinLookupHash)
    .maybeSingle();

  if (empError) {
    throw new AppError(
      503,
      "SERVER_UNAVAILABLE",
      "The authentication service is currently unavailable. Please try again shortly."
    );
  }

  if (!employee) {
    // Equalize timing against real scrypt verification.
    await runDummyPinVerification(pin);
    await recordAuditLog({
      eventType: "login_failed",
      branchId: branch.id,
      ipAddress,
      userAgent,
      metadata: { reason: "unknown_credentials" },
    });
    throw new AppError(
      401,
      "INVALID_CREDENTIALS",
      "The employee PIN entered could not be verified. Please try again."
    );
  }

  // 3. A deactivated account must hear that before any other sign-in result.
  if (!employee.is_active) {
    await recordAuditLog({
      eventType: "login_inactive",
      employeeId: employee.id,
      branchId: branch.id,
      ipAddress,
      userAgent,
    });
    throw new AppError(
      403,
      "ACCOUNT_INACTIVE",
      `${employee.full_name}, your account is deactivated. You cannot sign in until a Boss activates it.`
    );
  }

  // 4. Check active lockout before verifying PIN.
  if (employee.locked_until) {
    const lockedUntilMs = new Date(employee.locked_until).getTime();
    if (lockedUntilMs > Date.now()) {
      const retryAfterSeconds = Math.max(
        1,
        Math.ceil((lockedUntilMs - Date.now()) / 1000)
      );
      const remainingMinutes = Math.max(1, Math.ceil(retryAfterSeconds / 60));
      await recordAuditLog({
        eventType: "login_locked",
        employeeId: employee.id,
        branchId: branch.id,
        ipAddress,
        userAgent,
      });
      throw new AppError(
        423,
        "ACCOUNT_LOCKED",
        `${employee.full_name}, your account is locked for about ${remainingMinutes} minute(s) after repeated failed attempts. Ask your Supervisor or Boss to unlock it before you can sign in.`,
        { retryAfterSeconds }
      );
    }
  }

  // 5. Constant-time verification against per-employee salted scrypt hash.
  const pinValid = await verifyPinHash(pin, employee.pin_hash);
  if (!pinValid) {
    const lockResult = await registerFailedEmployeeAttempt(employee);
    await recordAuditLog({
      eventType: lockResult.shouldLock ? "login_locked" : "login_failed",
      employeeId: employee.id,
      branchId: branch.id,
      ipAddress,
      userAgent,
      metadata: { reason: "hash_mismatch" },
    });
    if (lockResult.shouldLock) {
      throw new AppError(
        423,
        "ACCOUNT_LOCKED",
        `${employee.full_name}, your account is now locked because of repeated failed PIN attempts. Ask your Supervisor or Boss to unlock it.`
      );
    }
    throw new AppError(
      401,
      "INVALID_CREDENTIALS",
      "The employee PIN entered could not be verified. Please try again."
    );
  }

  // 6. Verify branch authorisation from database (NEVER trust frontend selection).
  const { data: branchLinks, error: linksError } = await supabase
    .from("employee_branches")
    .select("branch_id")
    .eq("employee_id", employee.id);

  if (linksError) {
    throw new AppError(
      503,
      "SERVER_UNAVAILABLE",
      "Unable to verify branch authorisation right now."
    );
  }

  const authorisedBranchIds = (branchLinks ?? []).map((row) => row.branch_id);

  if (!authorisedBranchIds.includes(branch.id)) {
    const lockResult = await registerFailedEmployeeAttempt(employee);
    await recordAuditLog({
      eventType: lockResult.shouldLock ? "login_locked" : "login_branch_denied",
      employeeId: employee.id,
      branchId: branch.id,
      ipAddress,
      userAgent,
    });
    throw new AppError(
      403,
      "BRANCH_UNAUTHORIZED",
      "Your account is not authorised to sign in to the selected branch."
    );
  }

  // 7. Create server-side opaque session (store only SHA-256 hash in DB).
  const rawToken = generateSessionToken();
  const tokenHash = hashSessionToken(rawToken);
  const nowIso = new Date().toISOString();
  const expiresAtIso = new Date(
    Date.now() + env.SESSION_TTL_HOURS * 60 * 60 * 1000
  ).toISOString();

  const { error: sessionError } = await supabase.from("auth_sessions").insert({
    employee_id: employee.id,
    branch_id: branch.id,
    token_hash: tokenHash,
    ip_address: ipAddress,
    user_agent: userAgent,
    expires_at: expiresAtIso,
    last_seen_at: nowIso,
  });

  if (sessionError) {
    throw new AppError(
      503,
      "SERVER_UNAVAILABLE",
      "Unable to create a secure session. Please try again."
    );
  }

  // 8. Reset failure/lockout counters and update last_login_at.
  await supabase
    .from("employees")
    .update({
      failed_attempts: 0,
      lockout_count: 0,
      locked_until: null,
      last_login_at: nowIso,
    })
    .eq("id", employee.id);

  await recordAuditLog({
    eventType: "login_success",
    employeeId: employee.id,
    branchId: branch.id,
    ipAddress,
    userAgent,
    metadata: { role: employee.role },
  });

  return {
    rawToken,
    session: formatSessionResponse({
      employee,
      branch,
      authorisedBranchIds,
      authenticatedAt: nowIso,
      expiresAt: expiresAtIso,
    }),
  };
}

/**
 * Looks up an active, non-expired, non-revoked session by raw cookie token.
 */
export async function getActiveSessionByToken(rawToken) {
  const tokenHash = hashSessionToken(rawToken);

  const { data: sessionRow, error } = await supabase
    .from("auth_sessions")
    .select(
      `
        id,
        branch_id,
        expires_at,
        revoked_at,
        created_at,
        employees (
          id,
          employee_code,
          full_name,
          role,
          is_active,
          locked_until
        ),
        branches (
          id,
          code,
          name,
          description,
          is_active
        )
      `
    )
    .eq("token_hash", tokenHash)
    .is("revoked_at", null)
    .maybeSingle();

  if (error) {
    throw new AppError(
      503,
      "SERVER_UNAVAILABLE",
      "Unable to verify session right now."
    );
  }

  if (!sessionRow) return null;

  const expiresMs = new Date(sessionRow.expires_at).getTime();
  if (expiresMs <= Date.now()) {
    return null;
  }

  const employee = sessionRow.employees;
  const branch = sessionRow.branches;
  if (!employee || !employee.is_active || !branch || !branch.is_active) {
    return null;
  }

  if (
    employee.locked_until &&
    new Date(employee.locked_until).getTime() > Date.now()
  ) {
    return null;
  }

  const { data: branchLinks, error: linksError } = await supabase
    .from("employee_branches")
    .select("branch_id")
    .eq("employee_id", employee.id);

  if (linksError) {
    throw new AppError(
      503,
      "SERVER_UNAVAILABLE",
      "Unable to verify branch authorisation right now."
    );
  }

  const authorisedBranchIds = (branchLinks ?? []).map((row) => row.branch_id);
  if (!authorisedBranchIds.includes(branch.id)) {
    return null;
  }

  return formatSessionResponse({
    employee,
    branch,
    authorisedBranchIds,
    authenticatedAt: sessionRow.created_at,
    expiresAt: sessionRow.expires_at,
  });
}

/**
 * Revokes a session by raw cookie token and logs the logout event.
 */
export async function revokeSessionByToken(rawToken, { ipAddress, userAgent }) {
  if (!rawToken) return;

  const tokenHash = hashSessionToken(rawToken);
  const { data: revoked } = await supabase
    .from("auth_sessions")
    .update({ revoked_at: new Date().toISOString() })
    .eq("token_hash", tokenHash)
    .is("revoked_at", null)
    .select("employee_id, branch_id")
    .maybeSingle();

  if (revoked) {
    await recordAuditLog({
      eventType: "logout",
      employeeId: revoked.employee_id,
      branchId: revoked.branch_id,
      ipAddress,
      userAgent,
    });
  }
}
