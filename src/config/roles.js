export const ROLES = Object.freeze({
  CASHIER: "cashier",
  SUPERVISOR: "supervisor",
  BOSS: "boss",
  FIELD_OFFICER: "field_officer",
});

export const ALL_ROLES = Object.freeze([
  ROLES.CASHIER,
  ROLES.SUPERVISOR,
  ROLES.BOSS,
  ROLES.FIELD_OFFICER,
]);

export const ROLE_LABELS = Object.freeze({
  [ROLES.CASHIER]: "Cashier",
  [ROLES.SUPERVISOR]: "Supervisor",
  [ROLES.BOSS]: "Boss",
  [ROLES.FIELD_OFFICER]: "Field Officer",
});

/**
 * Roles allowed to perform administrative actions on other employees.
 * - boss: full employee & auth management across all branches
 * - supervisor: limited to unlocking/resetting PINs for non-boss staff
 *               within their own authorised branches
 */
export const MANAGER_ROLES = Object.freeze([ROLES.BOSS, ROLES.SUPERVISOR]);

export function hasRole(role, allowedRoles) {
  return allowedRoles.includes(role);
}
