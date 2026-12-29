import { hasRole } from "../config/roles.js";
import { AppError } from "../utils/errors.js";

/**
 * Enforces that the authenticated employee holds one of the allowed roles:
 *   cashier | supervisor | boss | field_officer
 * Always place AFTER requireAuth.
 */
export function requireRole(...allowedRoles) {
  return (req, _res, next) => {
    const role = req.auth?.employee?.role;
    if (!role) {
      return next(
        new AppError(401, "UNAUTHENTICATED", "Authentication required.")
      );
    }

    if (!hasRole(role, allowedRoles)) {
      return next(
        new AppError(
          403,
          "FORBIDDEN",
          "You do not have permission to perform this action."
        )
      );
    }

    return next();
  };
}

/**
 * Enforces that the authenticated employee is authorised for the target branch.
 * Reads branchId from req.params.branchId, req.body.branchId, or req.query.branchId.
 */
export function requireBranchAccess(getBranchId) {
  return (req, _res, next) => {
    const auth = req.auth;
    if (!auth) {
      return next(
        new AppError(401, "UNAUTHENTICATED", "Authentication required.")
      );
    }

    const targetBranchId = getBranchId
      ? getBranchId(req)
      : req.params?.branchId ?? req.body?.branchId ?? req.query?.branchId;

    if (!targetBranchId) {
      return next(
        new AppError(400, "VALIDATION_ERROR", "Branch identifier is required.")
      );
    }

    if (!auth.employee.authorisedBranchIds.includes(targetBranchId)) {
      return next(
        new AppError(
          403,
          "BRANCH_UNAUTHORIZED",
          "Your account is not authorised to access the selected branch."
        )
      );
    }

    return next();
  };
}
