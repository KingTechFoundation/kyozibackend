import { z } from "zod";
import { ALL_ROLES } from "../config/roles.js";

const pinSchema = z
  .string({
    required_error: "Employee PIN is required.",
    invalid_type_error: "Employee PIN must be a string of 5 digits.",
  })
  .trim()
  .regex(/^\d{5}$/, "Employee PIN must contain exactly 5 numeric digits.");

const branchIdSchema = z
  .string({
    required_error: "Branch selection is required.",
    invalid_type_error: "Branch ID must be a string.",
  })
  .trim()
  .min(2, "Please select a valid branch.")
  .max(64, "Invalid branch identifier.")
  .regex(/^[a-z0-9-]+$/, "Invalid branch identifier format.");

const roleSchema = z.enum(ALL_ROLES, {
  errorMap: () => ({
    message: `Role must be one of: ${ALL_ROLES.join(", ")}.`,
  }),
});

export const uuidParamSchema = z.object({
  id: z.string().uuid("Invalid employee ID format."),
});

export const loginBodySchema = z
  .object({
    pin: pinSchema,
    branchId: branchIdSchema,
  })
  .strict();

export const createEmployeeBodySchema = z
  .object({
    employeeCode: z
      .string()
      .trim()
      .min(2, "Employee code must be at least 2 characters.")
      .max(32, "Employee code must be 32 characters or fewer.")
      .regex(
        /^[A-Za-z0-9-]+$/,
        "Employee code can only contain letters, numbers, and hyphens."
      )
      .transform((value) => value.toUpperCase()),
    fullName: z
      .string()
      .trim()
      .min(2, "Full name must be at least 2 characters.")
      .max(120, "Full name must be 120 characters or fewer."),
    role: roleSchema,
    pin: pinSchema,
    branchIds: z
      .array(branchIdSchema)
      .min(1, "Assign at least one authorised branch.")
      .max(10, "Too many branch identifiers.")
      .transform((ids) => Array.from(new Set(ids))),
  })
  .strict();

export const resetPinBodySchema = z
  .object({
    newPin: pinSchema,
  })
  .strict();

export const updateStatusBodySchema = z
  .object({
    isActive: z.boolean({
      required_error: "isActive boolean is required.",
    }),
  })
  .strict();

export const auditLogsQuerySchema = z.object({
  limit: z.coerce.number().int().min(1).max(200).default(50),
  eventType: z
    .enum([
      "login_success",
      "login_failed",
      "login_branch_denied",
      "login_locked",
      "login_inactive",
      "login_rate_limited",
      "logout",
      "employee_created",
      "pin_reset",
      "account_unlocked",
      "employee_status_changed",
    ])
    .optional(),
  employeeId: z.string().uuid().optional(),
});
