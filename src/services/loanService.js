import crypto from "node:crypto";
import { ROLES } from "../config/roles.js";
import { supabase } from "../config/supabase.js";
import { AppError } from "../utils/errors.js";

function parseUgxInteger(raw) {
  if (typeof raw !== "string") return 0;
  const digits = raw.replace(/[^\d]/g, "");
  if (!digits) return 0;
  const parsed = Number.parseInt(digits, 10);
  return Number.isSafeInteger(parsed) && parsed >= 0 ? parsed : 0;
}

function generateReferenceCode() {
  const year = new Date().getFullYear();
  const suffix = crypto.randomBytes(3).toString("hex").toUpperCase();
  return `KYZ-${year}-${suffix}`;
}

function extractSummaryColumns({ page1, page4 }) {
  const principalAmount = parseUgxInteger(page4.principal || page1.amountTaken);
  const interestAmount = parseUgxInteger(page4.interest || page1.interest);
  const totalRepayable =
    parseUgxInteger(page4.totalRepayable || page1.amountAppliedFor) ||
    principalAmount + interestAmount;
  const dailyRepayment = parseUgxInteger(page1.dailyRepayment);

  const effectiveDate = page4.effectiveDate || page1.effectiveDate || null;
  const repaymentDate = page4.maturityDate || page1.repaymentDate || null;

  return {
    client_type: page1.clientType === "old" ? "old" : "new",
    client_name: page1.fullNames.trim(),
    client_contacts: page1.contacts.trim(),
    principal_amount: principalAmount,
    interest_amount: interestAmount,
    total_repayable: totalRepayable,
    daily_repayment: dailyRepayment,
    effective_date: effectiveDate,
    repayment_date: repaymentDate,
  };
}

function mapSummaryRow(row) {
  return {
    id: row.id,
    referenceCode: row.reference_code,
    branchId: row.branch_id,
    branchName: row.branches?.name ?? row.branch_id,
    branchCode: row.branches?.code ?? "",
    submittedById: row.submitted_by,
    submittedByName: row.submitter?.full_name ?? "Staff",
    status: row.status,
    clientType: row.client_type === "old" ? "old" : "new",
    clientName: row.client_name,
    clientContacts: row.client_contacts,
    principalAmount: row.principal_amount,
    interestAmount: row.interest_amount,
    totalRepayable: row.total_repayable,
    dailyRepayment: row.daily_repayment,
    effectiveDate: row.effective_date,
    repaymentDate: row.repayment_date,
    approvedAt: row.approved_at,
    rejectedAt: row.rejected_at,
    disbursedAmount: row.disbursed_amount ?? 0,
    disbursedByName: row.disburser?.full_name ?? null,
    disbursedAt: row.disbursed_at ?? null,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function mapFullRow(row) {
  return {
    ...mapSummaryRow(row),
    approvedByName: row.approver?.full_name ?? null,
    rejectedByName: row.rejector?.full_name ?? null,
    lastEditedByName: row.editor?.full_name ?? null,
    lastEditedAt: row.last_edited_at,
    approvalNote: row.approval_note ?? "",
    page1: row.page1_data,
    page2: row.page2_data,
    page3: row.page3_data,
    page4: row.page4_data,
    page5: row.page5_data,
  };
}

const SUMMARY_SELECT = `
  id,
  reference_code,
  branch_id,
  submitted_by,
  status,
  client_type,
  client_name,
  client_contacts,
  principal_amount,
  interest_amount,
  total_repayable,
  daily_repayment,
  effective_date,
  repayment_date,
  approved_at,
  rejected_at,
  disbursed_amount,
  disbursed_at,
  created_at,
  updated_at,
  branches ( name, code ),
  submitter:employees!loan_applications_submitted_by_fkey ( full_name ),
  disburser:employees!loan_applications_disbursed_by_fkey ( full_name )
`;

const FULL_SELECT = `
  ${SUMMARY_SELECT},
  last_edited_at,
  approval_note,
  page1_data,
  page2_data,
  page3_data,
  page4_data,
  page5_data,
  approver:employees!loan_applications_approved_by_fkey ( full_name ),
  rejector:employees!loan_applications_rejected_by_fkey ( full_name ),
  editor:employees!loan_applications_last_edited_by_fkey ( full_name )
`;

export async function submitLoanApplication({
  branchId,
  employeeId,
  page1,
  page2,
  page3,
  page4,
  page5,
}) {
  const summary = extractSummaryColumns({ page1, page4 });

  for (let attempt = 0; attempt < 3; attempt += 1) {
    const referenceCode = generateReferenceCode();
    const { data, error } = await supabase
      .from("loan_applications")
      .insert({
        reference_code: referenceCode,
        branch_id: branchId,
        submitted_by: employeeId,
        status: "pending_approval",
        ...summary,
        page1_data: page1,
        page2_data: page2,
        page3_data: page3,
        page4_data: page4,
        page5_data: page5,
      })
      .select(SUMMARY_SELECT)
      .single();

    if (!error && data) {
      return mapSummaryRow(data);
    }

    if (error?.code === "23505") {
      continue;
    }

    console.error("[loans] Submit error:", error?.message);
    throw new AppError(
      503,
      "SERVER_UNAVAILABLE",
      "Unable to save the loan application right now. Please try again."
    );
  }

  throw new AppError(
    503,
    "SERVER_UNAVAILABLE",
    "Could not generate a unique reference code. Please retry."
  );
}

export async function listLoanApplications({
  employee,
  status,
  branchId,
  limit,
}) {
  let query = supabase
    .from("loan_applications")
    .select(SUMMARY_SELECT)
    .order("created_at", { ascending: false })
    .limit(limit);

  if (status) {
    query = query.eq("status", status);
  }

  if (employee.role === ROLES.BOSS) {
    if (branchId) {
      query = query.eq("branch_id", branchId);
    }
  } else if (employee.role === ROLES.CASHIER) {
    query = query.eq("submitted_by", employee.id);
  } else {
    query = query.in("branch_id", employee.authorisedBranchIds);
    if (branchId && employee.authorisedBranchIds.includes(branchId)) {
      query = query.eq("branch_id", branchId);
    }
  }

  const { data, error } = await query;

  if (error) {
    console.error("[loans] List error:", error?.message);
    throw new AppError(
      503,
      "SERVER_UNAVAILABLE",
      "Unable to load loan applications right now."
    );
  }

  return (data ?? []).map(mapSummaryRow);
}

export async function getLoanApplicationById({ loanId, employee }) {
  const { data, error } = await supabase
    .from("loan_applications")
    .select(FULL_SELECT)
    .eq("id", loanId)
    .maybeSingle();

  if (error) {
    console.error("[loans] Get error:", error?.message);
    throw new AppError(
      503,
      "SERVER_UNAVAILABLE",
      "Unable to load loan application details."
    );
  }

  if (!data) {
    throw new AppError(404, "NOT_FOUND", "Loan application not found.");
  }

  if (employee.role !== ROLES.BOSS) {
    const canView =
      data.submitted_by === employee.id ||
      employee.authorisedBranchIds.includes(data.branch_id);
    if (!canView) {
      throw new AppError(
        403,
        "FORBIDDEN",
        "You do not have permission to view this loan application."
      );
    }
  }

  return mapFullRow(data);
}

export async function updateLoanApplication({
  loanId,
  editorId,
  page1,
  page2,
  page3,
  page4,
  page5,
}) {
  const summary = extractSummaryColumns({ page1, page4 });

  const { data, error } = await supabase
    .from("loan_applications")
    .update({
      ...summary,
      page1_data: page1,
      page2_data: page2,
      page3_data: page3,
      page4_data: page4,
      page5_data: page5,
      last_edited_by: editorId,
      last_edited_at: new Date().toISOString(),
    })
    .eq("id", loanId)
    .select(FULL_SELECT)
    .maybeSingle();

  if (error) {
    console.error("[loans] Update error:", error?.message);
    throw new AppError(
      503,
      "SERVER_UNAVAILABLE",
      "Unable to save changes to this loan application."
    );
  }

  if (!data) {
    throw new AppError(404, "NOT_FOUND", "Loan application not found.");
  }

  return mapFullRow(data);
}

export async function reviewLoanApplication({
  loanId,
  reviewerId,
  action,
  note,
}) {
  const nowIso = new Date().toISOString();
  const payload =
    action === "approve"
      ? {
          status: "approved",
          approved_by: reviewerId,
          approved_at: nowIso,
          rejected_by: null,
          rejected_at: null,
          approval_note: note || null,
        }
      : {
          status: "rejected",
          rejected_by: reviewerId,
          rejected_at: nowIso,
          approval_note: note || null,
        };

  const { data, error } = await supabase
    .from("loan_applications")
    .update(payload)
    .eq("id", loanId)
    .select(FULL_SELECT)
    .maybeSingle();

  if (error) {
    console.error("[loans] Review error:", error?.message);
    throw new AppError(
      503,
      "SERVER_UNAVAILABLE",
      "Unable to update loan application status."
    );
  }

  if (!data) {
    throw new AppError(404, "NOT_FOUND", "Loan application not found.");
  }

  return mapFullRow(data);
}

export async function disburseLoanApplication({
  loanId,
  cashier,
  amount,
}) {
  const { data: existing, error: fetchError } = await supabase
    .from("loan_applications")
    .select("id, status, branch_id, principal_amount")
    .eq("id", loanId)
    .maybeSingle();

  if (fetchError) {
    throw new AppError(
      503,
      "SERVER_UNAVAILABLE",
      "Unable to verify loan application for disbursement."
    );
  }

  if (!existing) {
    throw new AppError(404, "NOT_FOUND", "Loan application not found.");
  }

  if (
    cashier.role !== ROLES.BOSS &&
    !cashier.authorisedBranchIds.includes(existing.branch_id)
  ) {
    throw new AppError(
      403,
      "BRANCH_UNAUTHORIZED",
      "You are not authorised to disburse loans for this branch."
    );
  }

  if (existing.status === "disbursed") {
    throw new AppError(
      400,
      "VALIDATION_ERROR",
      "This loan has already been disbursed."
    );
  }

  if (existing.status !== "approved") {
    throw new AppError(
      400,
      "VALIDATION_ERROR",
      "Only Boss-approved loans can be disbursed."
    );
  }

  const disbursedAmount = amount ?? existing.principal_amount;
  const nowIso = new Date().toISOString();

  const { data: updated, error: updateError } = await supabase
    .from("loan_applications")
    .update({
      status: "disbursed",
      disbursed_amount: disbursedAmount,
      disbursed_by: cashier.id,
      disbursed_at: nowIso,
    })
    .eq("id", loanId)
    .select(FULL_SELECT)
    .single();

  if (updateError || !updated) {
    console.error("[loans] Disburse error:", updateError?.message);
    throw new AppError(
      503,
      "SERVER_UNAVAILABLE",
      "Unable to record loan disbursement right now."
    );
  }

  return mapFullRow(updated);
}

export async function deleteLoanApplication({ loanId }) {
  const { data: deleted, error } = await supabase
    .from("loan_applications")
    .delete()
    .eq("id", loanId)
    .select("id, reference_code, branch_id, submitted_by")
    .maybeSingle();

  if (error) {
    console.error("[loans] Delete error:", error?.message);
    throw new AppError(
      503,
      "SERVER_UNAVAILABLE",
      "Unable to delete this loan application right now."
    );
  }

  if (!deleted) {
    throw new AppError(404, "NOT_FOUND", "Loan application not found.");
  }

  return {
    id: deleted.id,
    referenceCode: deleted.reference_code,
    branchId: deleted.branch_id,
    submittedById: deleted.submitted_by,
  };
}
