import { ROLES } from "../config/roles.js";
import { supabase } from "../config/supabase.js";
import { AppError } from "../utils/errors.js";
import { computePinLookupHash, hashPin } from "../utils/pinCrypto.js";
import { recordAuditLog, revokeAllEmployeeSessions } from "./authService.js";

/**
 * Verifies all requested branch IDs exist and are active.
 */
async function ensureActiveBranchesExist(branchIds) {
  const { data, error } = await supabase
    .from("branches")
    .select("id")
    .in("id", branchIds)
    .eq("is_active", true);

  if (error) {
    throw new AppError(
      503,
      "SERVER_UNAVAILABLE",
      "Unable to verify branch assignments right now."
    );
  }

  const found = new Set((data ?? []).map((row) => row.id));
  const missing = branchIds.filter((id) => !found.has(id));
  if (missing.length > 0) {
    throw new AppError(
      400,
      "VALIDATION_ERROR",
      `One or more branch identifiers are invalid or inactive: ${missing.join(", ")}`
    );
  }
}

/**
 * Creates a new employee with a hashed 5-digit PIN, role, and branch assignments.
 * Boss-only action.
 */
export async function createEmployee({
  employeeCode,
  fullName,
  role,
  pin,
  branchIds,
  actorId,
  ipAddress,
  userAgent,
}) {
  await ensureActiveBranchesExist(branchIds);

  const pinLookupHash = computePinLookupHash(pin);
  const pinHash = await hashPin(pin);

  const { data: created, error } = await supabase
    .from("employees")
    .insert({
      employee_code: employeeCode,
      full_name: fullName,
      role,
      pin_lookup_hash: pinLookupHash,
      pin_hash: pinHash,
      created_by: actorId,
    })
    .select("id, employee_code, full_name, role, is_active, created_at")
    .single();

  if (error) {
    if (error.code === "23505") {
      if (error.message?.includes("pin_lookup_hash")) {
        throw new AppError(
          409,
          "PIN_ALREADY_IN_USE",
          "That five-digit PIN is already assigned to another employee. Please choose a unique PIN."
        );
      }
      throw new AppError(
        409,
        "EMPLOYEE_CODE_EXISTS",
        "An employee with that employee code already exists."
      );
    }
    throw new AppError(
      503,
      "SERVER_UNAVAILABLE",
      "Unable to create employee account right now."
    );
  }

  const branchRows = branchIds.map((branchId) => ({
    employee_id: created.id,
    branch_id: branchId,
    assigned_by: actorId,
  }));

  const { error: linkError } = await supabase
    .from("employee_branches")
    .insert(branchRows);

  if (linkError) {
    // Roll back employee row to avoid leaving an employee without branch access.
    await supabase.from("employees").delete().eq("id", created.id);
    throw new AppError(
      503,
      "SERVER_UNAVAILABLE",
      "Unable to assign employee branches right now."
    );
  }

  await recordAuditLog({
    eventType: "employee_created",
    employeeId: created.id,
    actorId,
    ipAddress,
    userAgent,
    metadata: {
      employeeCode: created.employee_code,
      role: created.role,
      branchIds,
    },
  });

  return {
    id: created.id,
    employeeCode: created.employee_code,
    displayName: created.full_name,
    role: created.role,
    isActive: created.is_active,
    authorisedBranchIds: branchIds,
    createdAt: created.created_at,
  };
}

/**
 * Ensures supervisors can only manage non-boss employees in their own branches.
 */
async function assertCanManageEmployee(actor, targetEmployeeId) {
  const { data: target, error } = await supabase
    .from("employees")
    .select("id, employee_code, full_name, role, is_active")
    .eq("id", targetEmployeeId)
    .maybeSingle();

  if (error) {
    throw new AppError(
      503,
      "SERVER_UNAVAILABLE",
      "Unable to look up employee record."
    );
  }

  if (!target) {
    throw new AppError(404, "NOT_FOUND", "Employee account not found.");
  }

  if (actor.role === ROLES.BOSS) {
    return target;
  }

  if (actor.role === ROLES.SUPERVISOR) {
    if (target.role === ROLES.BOSS || target.role === ROLES.SUPERVISOR) {
      throw new AppError(
        403,
        "FORBIDDEN",
        "Supervisors can only manage Cashier and Field Officer accounts."
      );
    }

    const { data: targetBranches, error: branchErr } = await supabase
      .from("employee_branches")
      .select("branch_id")
      .eq("employee_id", target.id);

    if (branchErr) {
      throw new AppError(
        503,
        "SERVER_UNAVAILABLE",
        "Unable to verify employee branch assignment."
      );
    }

    const sharesBranch = (targetBranches ?? []).some((row) =>
      actor.authorisedBranchIds.includes(row.branch_id)
    );

    if (!sharesBranch) {
      throw new AppError(
        403,
        "BRANCH_UNAUTHORIZED",
        "You can only manage employees assigned to your authorised branches."
      );
    }

    return target;
  }

  throw new AppError(
    403,
    "FORBIDDEN",
    "You do not have permission to manage employee accounts."
  );
}

/**
 * Resets an employee's 5-digit PIN, clears lockout state, and revokes all active sessions.
 */
export async function resetEmployeePin({
  actor,
  targetEmployeeId,
  newPin,
  ipAddress,
  userAgent,
}) {
  const target = await assertCanManageEmployee(actor, targetEmployeeId);

  const pinLookupHash = computePinLookupHash(newPin);
  const pinHash = await hashPin(newPin);

  const { error } = await supabase
    .from("employees")
    .update({
      pin_lookup_hash: pinLookupHash,
      pin_hash: pinHash,
      failed_attempts: 0,
      lockout_count: 0,
      locked_until: null,
      pin_updated_at: new Date().toISOString(),
    })
    .eq("id", target.id);

  if (error) {
    if (error.code === "23505") {
      throw new AppError(
        409,
        "PIN_ALREADY_IN_USE",
        "That five-digit PIN is already assigned to another employee."
      );
    }
    throw new AppError(
      503,
      "SERVER_UNAVAILABLE",
      "Unable to reset employee PIN right now."
    );
  }

  await revokeAllEmployeeSessions(target.id);

  await recordAuditLog({
    eventType: "pin_reset",
    employeeId: target.id,
    actorId: actor.id,
    ipAddress,
    userAgent,
    metadata: { employeeCode: target.employee_code },
  });

  return { ok: true, employeeId: target.id };
}

/**
 * Unlocks a locked employee account and resets failed attempt counters.
 */
export async function unlockEmployee({
  actor,
  targetEmployeeId,
  ipAddress,
  userAgent,
}) {
  const target = await assertCanManageEmployee(actor, targetEmployeeId);

  const { error } = await supabase
    .from("employees")
    .update({
      failed_attempts: 0,
      lockout_count: 0,
      locked_until: null,
    })
    .eq("id", target.id);

  if (error) {
    throw new AppError(
      503,
      "SERVER_UNAVAILABLE",
      "Unable to unlock employee account right now."
    );
  }

  await recordAuditLog({
    eventType: "account_unlocked",
    employeeId: target.id,
    actorId: actor.id,
    ipAddress,
    userAgent,
    metadata: { employeeCode: target.employee_code },
  });

  return { ok: true, employeeId: target.id };
}

/**
 * Activates or deactivates an employee account. Boss-only action.
 * Deactivation immediately revokes all active sessions.
 */
export async function updateEmployeeStatus({
  actorId,
  targetEmployeeId,
  isActive,
  ipAddress,
  userAgent,
}) {
  if (actorId === targetEmployeeId && !isActive) {
    throw new AppError(
      400,
      "VALIDATION_ERROR",
      "You cannot deactivate your own active boss account."
    );
  }

  const { data: updated, error } = await supabase
    .from("employees")
    .update({ is_active: isActive })
    .eq("id", targetEmployeeId)
    .select("id, employee_code, is_active")
    .maybeSingle();

  if (error) {
    throw new AppError(
      503,
      "SERVER_UNAVAILABLE",
      "Unable to update employee status right now."
    );
  }

  if (!updated) {
    throw new AppError(404, "NOT_FOUND", "Employee account not found.");
  }

  if (!isActive) {
    await revokeAllEmployeeSessions(updated.id);
  }

  await recordAuditLog({
    eventType: "employee_status_changed",
    employeeId: updated.id,
    actorId,
    ipAddress,
    userAgent,
    metadata: { employeeCode: updated.employee_code, isActive },
  });

  return {
    ok: true,
    employeeId: updated.id,
    isActive: updated.is_active,
  };
}

/**
 * Lists employees with their full UUID, code, role, status, lock state, and branches.
 * Boss sees all employees; Supervisors see Cashiers & Field Officers in their branches.
 */
export async function listEmployeesForActor(actor) {
  const { data, error } = await supabase
    .from("employees")
    .select(
      `
      id,
      employee_code,
      full_name,
      role,
      is_active,
      failed_attempts,
      locked_until,
      last_login_at,
      created_at,
      employee_branches ( branch_id )
    `
    )
    .order("created_at", { ascending: false });

  if (error) {
    throw new AppError(
      503,
      "SERVER_UNAVAILABLE",
      "Unable to load staff directory right now."
    );
  }

  const nowMs = Date.now();

  return (data ?? [])
    .map((row) => {
      const branchIds = (row.employee_branches ?? []).map(
        (b) => b.branch_id
      );
      const isLocked =
        Boolean(row.locked_until) &&
        new Date(row.locked_until).getTime() > nowMs;

      return {
        id: row.id,
        employeeCode: row.employee_code,
        displayName: row.full_name,
        role: row.role,
        isActive: row.is_active,
        isLocked,
        lockedUntil: isLocked ? row.locked_until : null,
        failedAttempts: row.failed_attempts ?? 0,
        lastLoginAt: row.last_login_at,
        authorisedBranchIds: branchIds,
      };
    })
    .filter((emp) => {
      if (actor.role === ROLES.BOSS) return true;
      if (actor.role === ROLES.SUPERVISOR) {
        const isManagedRole =
          emp.role === ROLES.CASHIER || emp.role === ROLES.FIELD_OFFICER;
        const sharesBranch = emp.authorisedBranchIds.some((bId) =>
          actor.authorisedBranchIds.includes(bId)
        );
        return isManagedRole && sharesBranch;
      }
      return false;
    });
}

/**
 * Lists recent authentication audit log entries (boss-only).
 */
export async function listAuthAuditLogs({ limit, eventType, employeeId }) {
  let query = supabase
    .from("auth_audit_logs")
    .select(
      "id, event_type, employee_id, actor_id, branch_id, ip_address, metadata, created_at"
    )
    .order("created_at", { ascending: false })
    .limit(limit);

  if (eventType) {
    query = query.eq("event_type", eventType);
  }

  if (employeeId) {
    query = query.eq("employee_id", employeeId);
  }

  const { data, error } = await query;

  if (error) {
    throw new AppError(
      503,
      "SERVER_UNAVAILABLE",
      "Unable to load authentication audit logs."
    );
  }

  return (data ?? []).map((row) => ({
    id: row.id,
    eventType: row.event_type,
    employeeId: row.employee_id,
    actorId: row.actor_id,
    branchId: row.branch_id,
    ipAddress: row.ip_address,
    metadata: row.metadata,
    createdAt: row.created_at,
  }));
}
