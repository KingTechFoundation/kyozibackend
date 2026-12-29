import {
  deleteLoanApplication,
  disburseLoanApplication,
  getLoanApplicationById,
  listLoanApplications,
  reviewLoanApplication,
  submitLoanApplication,
  updateLoanApplication,
} from "../services/loanService.js";
import { broadcastLoanEvent } from "../realtime/wsHub.js";

function toBroadcastSummary(app) {
  return {
    id: app.id,
    referenceCode: app.referenceCode,
    branchId: app.branchId,
    branchName: app.branchName,
    branchCode: app.branchCode,
    submittedById: app.submittedById,
    submittedByName: app.submittedByName,
    status: app.status,
    clientType: app.clientType,
    clientName: app.clientName,
    clientContacts: app.clientContacts,
    principalAmount: app.principalAmount,
    interestAmount: app.interestAmount,
    totalRepayable: app.totalRepayable,
    dailyRepayment: app.dailyRepayment,
    effectiveDate: app.effectiveDate,
    repaymentDate: app.repaymentDate,
    approvedAt: app.approvedAt,
    rejectedAt: app.rejectedAt,
    disbursedAmount: app.disbursedAmount,
    disbursedByName: app.disbursedByName,
    disbursedAt: app.disbursedAt,
    createdAt: app.createdAt,
    updatedAt: app.updatedAt,
  };
}

export async function submitLoanController(req, res, next) {
  try {
    const application = await submitLoanApplication({
      branchId: req.auth.branch.id,
      employeeId: req.auth.employee.id,
      ...req.body,
    });
    broadcastLoanEvent("loan:submitted", toBroadcastSummary(application));
    return res.status(201).json({ application });
  } catch (error) {
    return next(error);
  }
}

export async function listLoansController(req, res, next) {
  try {
    const applications = await listLoanApplications({
      employee: req.auth.employee,
      ...req.query,
    });
    return res.status(200).json({ applications });
  } catch (error) {
    return next(error);
  }
}

export async function getLoanController(req, res, next) {
  try {
    const application = await getLoanApplicationById({
      loanId: req.params.id,
      employee: req.auth.employee,
    });
    return res.status(200).json({ application });
  } catch (error) {
    return next(error);
  }
}

export async function updateLoanController(req, res, next) {
  try {
    const application = await updateLoanApplication({
      loanId: req.params.id,
      editorId: req.auth.employee.id,
      ...req.body,
    });
    broadcastLoanEvent("loan:updated", toBroadcastSummary(application));
    return res.status(200).json({ application });
  } catch (error) {
    return next(error);
  }
}

export async function approveLoanController(req, res, next) {
  try {
    const application = await reviewLoanApplication({
      loanId: req.params.id,
      reviewerId: req.auth.employee.id,
      action: "approve",
      note: req.body.note,
    });
    broadcastLoanEvent("loan:reviewed", toBroadcastSummary(application));
    return res.status(200).json({ application });
  } catch (error) {
    return next(error);
  }
}

export async function rejectLoanController(req, res, next) {
  try {
    const application = await reviewLoanApplication({
      loanId: req.params.id,
      reviewerId: req.auth.employee.id,
      action: "reject",
      note: req.body.note,
    });
    broadcastLoanEvent("loan:reviewed", toBroadcastSummary(application));
    return res.status(200).json({ application });
  } catch (error) {
    return next(error);
  }
}

export async function disburseLoanController(req, res, next) {
  try {
    const application = await disburseLoanApplication({
      loanId: req.params.id,
      cashier: req.auth.employee,
      amount: req.body.amount,
    });
    broadcastLoanEvent("loan:disbursed", toBroadcastSummary(application));
    return res.status(200).json({ application });
  } catch (error) {
    return next(error);
  }
}

export async function deleteLoanController(req, res, next) {
  try {
    const deleted = await deleteLoanApplication({ loanId: req.params.id });
    broadcastLoanEvent("loan:deleted", deleted);
    return res.status(200).json({ ok: true, deletedId: deleted.id });
  } catch (error) {
    return next(error);
  }
}
