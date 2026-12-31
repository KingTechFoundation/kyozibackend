import {
  clearSessionCookie,
  readSessionToken,
  setSessionCookie,
} from "../utils/cookies.js";
import { getRequestMeta } from "../utils/requestMeta.js";
import {
  authenticateWithPin,
  listActiveBranches,
  revokeSessionByToken,
} from "../services/authService.js";
import {
  createEmployee,
  listAuthAuditLogs,
  listEmployeesForActor,
  resetEmployeePin,
  unlockEmployee,
  updateEmployeeStatus,
} from "../services/employeeAdminService.js";

export async function loginController(req, res, next) {
  try {
    const { pin, branchId } = req.body;
    const { ipAddress, userAgent } = getRequestMeta(req);

    const { rawToken, session } = await authenticateWithPin({
      pin,
      branchId,
      ipAddress,
      userAgent,
    });

    setSessionCookie(res, rawToken, session.expiresAt);
    return res.status(200).json({ session });
  } catch (error) {
    return next(error);
  }
}

export async function logoutController(req, res, next) {
  try {
    const rawToken = readSessionToken(req);
    const { ipAddress, userAgent } = getRequestMeta(req);

    await revokeSessionByToken(rawToken, { ipAddress, userAgent });
    clearSessionCookie(res);
    return res.status(200).json({ ok: true });
  } catch (error) {
    return next(error);
  }
}

export function meController(req, res) {
  return res.status(200).json({ session: req.auth });
}

export async function branchesController(_req, res, next) {
  try {
    const branches = await listActiveBranches();
    return res.status(200).json({ branches });
  } catch (error) {
    return next(error);
  }
}

export async function listEmployeesController(req, res, next) {
  try {
    const employees = await listEmployeesForActor(req.auth.employee);
    return res.status(200).json({ employees });
  } catch (error) {
    return next(error);
  }
}

export async function createEmployeeController(req, res, next) {
  try {
    const { ipAddress, userAgent } = getRequestMeta(req);
    const employee = await createEmployee({
      ...req.body,
      actorId: req.auth.employee.id,
      ipAddress,
      userAgent,
    });
    return res.status(201).json({ employee });
  } catch (error) {
    return next(error);
  }
}

export async function resetPinController(req, res, next) {
  try {
    const { ipAddress, userAgent } = getRequestMeta(req);
    const result = await resetEmployeePin({
      actor: req.auth.employee,
      targetEmployeeId: req.params.id,
      newPin: req.body.newPin,
      ipAddress,
      userAgent,
    });
    return res.status(200).json(result);
  } catch (error) {
    return next(error);
  }
}

export async function unlockEmployeeController(req, res, next) {
  try {
    const { ipAddress, userAgent } = getRequestMeta(req);
    const result = await unlockEmployee({
      actor: req.auth.employee,
      targetEmployeeId: req.params.id,
      ipAddress,
      userAgent,
    });
    return res.status(200).json(result);
  } catch (error) {
    return next(error);
  }
}

export async function updateStatusController(req, res, next) {
  try {
    const { ipAddress, userAgent } = getRequestMeta(req);
    const result = await updateEmployeeStatus({
      actorId: req.auth.employee.id,
      targetEmployeeId: req.params.id,
      isActive: req.body.isActive,
      ipAddress,
      userAgent,
    });
    return res.status(200).json(result);
  } catch (error) {
    return next(error);
  }
}

export async function auditLogsController(req, res, next) {
  try {
    const logs = await listAuthAuditLogs(req.query);
    return res.status(200).json({ logs });
  } catch (error) {
    return next(error);
  }
}
