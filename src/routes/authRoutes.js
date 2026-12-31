import { Router } from "express";
import { MANAGER_ROLES, ROLES } from "../config/roles.js";
import {
  auditLogsController,
  createEmployeeController,
  listEmployeesController,
  loginController,
  logoutController,
  meController,
  resetPinController,
  unlockEmployeeController,
  updateStatusController,
} from "../controllers/authController.js";
import {
  adminActionRateLimiter,
  loginRateLimiter,
} from "../middleware/rateLimit.js";
import { requireAuth } from "../middleware/requireAuth.js";
import { requireRole } from "../middleware/requireRole.js";
import { validate } from "../middleware/validate.js";
import {
  auditLogsQuerySchema,
  createEmployeeBodySchema,
  loginBodySchema,
  resetPinBodySchema,
  updateStatusBodySchema,
  uuidParamSchema,
} from "../validators/authValidators.js";

const router = Router();

// Public authentication endpoints
router.post(
  "/login",
  loginRateLimiter,
  validate(loginBodySchema, "body"),
  loginController
);
router.post("/logout", logoutController);

// Session check (requires valid HttpOnly session cookie)
router.get("/me", requireAuth, meController);

// Role-based auth administration endpoints (no business/loan modules here)
router.get(
  "/employees",
  requireAuth,
  requireRole(...MANAGER_ROLES),
  adminActionRateLimiter,
  listEmployeesController
);

router.post(
  "/employees",
  requireAuth,
  requireRole(ROLES.BOSS),
  adminActionRateLimiter,
  validate(createEmployeeBodySchema, "body"),
  createEmployeeController
);

router.patch(
  "/employees/:id/pin",
  requireAuth,
  requireRole(...MANAGER_ROLES),
  adminActionRateLimiter,
  validate(uuidParamSchema, "params"),
  validate(resetPinBodySchema, "body"),
  resetPinController
);

router.patch(
  "/employees/:id/unlock",
  requireAuth,
  requireRole(...MANAGER_ROLES),
  adminActionRateLimiter,
  validate(uuidParamSchema, "params"),
  unlockEmployeeController
);

router.patch(
  "/employees/:id/status",
  requireAuth,
  requireRole(ROLES.BOSS),
  adminActionRateLimiter,
  validate(uuidParamSchema, "params"),
  validate(updateStatusBodySchema, "body"),
  updateStatusController
);

router.get(
  "/audit-logs",
  requireAuth,
  requireRole(ROLES.BOSS),
  adminActionRateLimiter,
  validate(auditLogsQuerySchema, "query"),
  auditLogsController
);

export default router;
