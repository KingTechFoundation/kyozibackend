/**
 * One-time CLI script to safely bootstrap the first "boss" employee account
 * in Supabase without exposing any public signup endpoint or hardcoding PINs.
 *
 * Usage (PowerShell):
 *   cd backend
 *   $env:BOSS_CODE="KYZ-001"
 *   $env:BOSS_NAME="Managing Director"
 *   $env:BOSS_PIN="12345"   # choose your real 5-digit PIN; clear afterwards
 *   npm run bootstrap:boss
 *   Remove-Item Env:BOSS_PIN
 *
 * Or run interactively:
 *   npm run bootstrap:boss
 */
import readline from "node:readline/promises";
import { stdin as input, stdout as output } from "node:process";
import { z } from "zod";
import { ROLES } from "../src/config/roles.js";
import { supabase } from "../src/config/supabase.js";
import { computePinLookupHash, hashPin } from "../src/utils/pinCrypto.js";

const bossSchema = z.object({
  employeeCode: z
    .string()
    .trim()
    .min(2)
    .max(32)
    .regex(/^[A-Za-z0-9-]+$/)
    .transform((v) => v.toUpperCase()),
  fullName: z.string().trim().min(2).max(120),
  pin: z.string().trim().regex(/^\d{5}$/, "PIN must be exactly 5 digits."),
});

async function main() {
  const rl = readline.createInterface({ input, output });
  try {
    const employeeCode =
      process.env.BOSS_CODE ??
      (await rl.question("Employee code (e.g. KYZ-001): "));
    const fullName =
      process.env.BOSS_NAME ?? (await rl.question("Full name: "));
    const pin =
      process.env.BOSS_PIN ?? (await rl.question("Initial 5-digit PIN: "));

    const parsed = bossSchema.safeParse({ employeeCode, fullName, pin });
    if (!parsed.success) {
      console.error(
        "Validation failed:",
        parsed.error.issues.map((i) => i.message).join(" ")
      );
      process.exitCode = 1;
      return;
    }

    const { data: branches, error: branchErr } = await supabase
      .from("branches")
      .select("id")
      .eq("is_active", true);

    if (branchErr || !branches || branches.length === 0) {
      console.error(
        "No active branches found. Run supabase/auth_schema.sql in Supabase first."
      );
      process.exitCode = 1;
      return;
    }

    const pinLookupHash = computePinLookupHash(parsed.data.pin);
    const pinHash = await hashPin(parsed.data.pin);

    const { data: created, error } = await supabase
      .from("employees")
      .insert({
        employee_code: parsed.data.employeeCode,
        full_name: parsed.data.fullName,
        role: ROLES.BOSS,
        pin_lookup_hash: pinLookupHash,
        pin_hash: pinHash,
      })
      .select("id, employee_code, full_name, role")
      .single();

    if (error) {
      console.error("Failed to create boss account:", error.message);
      process.exitCode = 1;
      return;
    }

    const links = branches.map((b) => ({
      employee_id: created.id,
      branch_id: b.id,
    }));

    const { error: linkError } = await supabase
      .from("employee_branches")
      .insert(links);

    if (linkError) {
      await supabase.from("employees").delete().eq("id", created.id);
      console.error("Failed to assign branches:", linkError.message);
      process.exitCode = 1;
      return;
    }

    console.log("Boss account created successfully:", {
      id: created.id,
      employeeCode: created.employee_code,
      fullName: created.full_name,
      role: created.role,
      authorisedBranchIds: branches.map((b) => b.id),
    });
  } finally {
    rl.close();
  }
}

main();
