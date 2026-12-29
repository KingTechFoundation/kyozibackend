import { Router } from "express";
import { ALL_ROLES, ROLES } from "../config/roles.js";
import {
  approveLoanController,
  deleteLoanController,
  disburseLoanController,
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
  disburseLoanBodySchema,
  listLoansQuerySchema,
  loanIdParamSchema,
  reviewLoanBodySchema,
  submitLoanBodySchema,
} from "../validators/loanValidators.js";

const router = Router();

router.use(requireAuth);

router.post(
  "/",
  requireRole(ROLES.CASHIER, ROLES.BOSS),
  validate(submitLoanBodySchema, "body"),
  submitLoanController
);

router.get(
  "/",
  requireRole(...ALL_ROLES),
  validate(listLoansQuerySchema, "query"),
  listLoansController
);

router.get(
  "/:id",
  requireRole(...ALL_ROLES),
  validate(loanIdParamSchema, "params"),
  getLoanController
);

router.patch(
  "/:id",
  requireRole(ROLES.BOSS),
  validate(loanIdParamSchema, "params"),
  validate(submitLoanBodySchema, "body"),
  updateLoanController
);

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

router.patch(
  "/:id/disburse",
  requireRole(ROLES.CASHIER, ROLES.BOSS),
  validate(loanIdParamSchema, "params"),
  validate(disburseLoanBodySchema, "body"),
  disburseLoanController
);

router.delete(
  "/:id",
  requireRole(ROLES.BOSS),
  validate(loanIdParamSchema, "params"),
  deleteLoanController
);

export default router;
