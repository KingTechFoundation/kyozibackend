import { Router } from "express";
import { ALL_ROLES, ROLES } from "../config/roles.js";
import {
  approveLoanController,
  getLoanController,
  listLoansController,
  rejectLoanController,
  submitLoanController,
  updateLoanController,
} from "../controllers/loanController.js";
import { requireAuth } from "../middleware/requireAuth.js";
import { requireRole } from "../middleware/requireRole.js";
import { validate } from "../middleware/validate.js";
import {
  listLoansQuerySchema,
  loanIdParamSchema,
  reviewLoanBodySchema,
  submitLoanBodySchema,
} from "../validators/loanValidators.js";

const router = Router();

// All loan routes require an active server-verified session
router.use(requireAuth);

// Submit a new 5-page loan application (Cashier or Boss)
router.post(
  "/",
  requireRole(ROLES.CASHIER, ROLES.BOSS),
  validate(submitLoanBodySchema, "body"),
  submitLoanController
);

// Fast summary list (Boss sees all branches; Cashier sees own; others see branch)
router.get(
  "/",
  requireRole(...ALL_ROLES),
  validate(listLoansQuerySchema, "query"),
  listLoansController
);

// Full 5-page loan document + signatures
router.get(
  "/:id",
  requireRole(...ALL_ROLES),
  validate(loanIdParamSchema, "params"),
  getLoanController
);

// Boss-only edit of any page fields/signatures
router.patch(
  "/:id",
  requireRole(ROLES.BOSS),
  validate(loanIdParamSchema, "params"),
  validate(submitLoanBodySchema, "body"),
  updateLoanController
);

// Boss-only approval / rejection
router.patch(
  "/:id/approve",
  requireRole(ROLES.BOSS),
  validate(loanIdParamSchema, "params"),
  validate(reviewLoanBodySchema, "body"),
  approveLoanController
);

router.patch(
  "/:id/reject",
  requireRole(ROLES.BOSS),
  validate(loanIdParamSchema, "params"),
  validate(reviewLoanBodySchema, "body"),
  rejectLoanController
);

export default router;
