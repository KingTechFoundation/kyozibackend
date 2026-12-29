import { z } from "zod";

const MAX_IMAGE_DATA_URL_LENGTH = 2_500_000;

const optionalText = (max = 500) =>
  z.string().max(max).optional().default("");

const imageDataUrlSchema = z
  .string()
  .max(MAX_IMAGE_DATA_URL_LENGTH, "Signature or image file is too large.")
  .refine(
    (value) =>
      value === "" ||
      /^data:image\/(png|jpeg|jpg|webp);base64,[A-Za-z0-9+/=]+$/.test(value),
    "Invalid image data format."
  )
  .optional()
  .default("");

const isoDateOptional = z
  .string()
  .refine(
    (value) => value === "" || /^\d{4}-\d{2}-\d{2}$/.test(value),
    "Date must use YYYY-MM-DD format."
  )
  .optional()
  .default("");

export const loanIdParamSchema = z.object({
  id: z.string().uuid("Invalid loan application ID."),
});

const guarantorSchema = z.object({
  name: optionalText(160),
  phone: optionalText(40),
  signatureDataUrl: imageDataUrlSchema,
  date: isoDateOptional,
});

const staffBlockSchema = z.object({
  name: optionalText(160),
  signatureDataUrl: imageDataUrlSchema,
  date: isoDateOptional,
});

export const page1DataSchema = z.object({
  clientType: z.enum(["new", "old"]).default("new"),
  fullNames: z.string().trim().min(2, "Client full names are required.").max(160),
  contacts: z.string().trim().min(5, "Client contact phone is required.").max(40),
  chairpersonName: optionalText(160),
  chairpersonContacts: optionalText(40),
  placeOfResidence: optionalText(160),
  residenceStreet: optionalText(160),
  residenceNearby: optionalText(160),
  physicalAddress: optionalText(300),
  businessType: optionalText(160),
  businessLocation: optionalText(160),
  businessNearby: optionalText(160),
  nextOfKinName: optionalText(160),
  nextOfKinRelationship: optionalText(80),
  nextOfKinTel: optionalText(40),
  amountTaken: optionalText(40),
  amountInWords: optionalText(300),
  interest: optionalText(40),
  amountAppliedFor: optionalText(40),
  dailyRepayment: optionalText(40),
  penaltyAcknowledged: z.boolean().default(false),
  effectiveDate: isoDateOptional,
  repaymentDate: isoDateOptional,
  signatureDataUrl: imageDataUrlSchema,
});

export const page2DataSchema = z.object({
  declarantName: optionalText(160),
  residentOf: optionalText(160),
  zone: optionalText(120),
  telNo: optionalText(40),
  workingAt: optionalText(160),
  borrowerNameKnown: optionalText(160),
  recommendedLoanAmount: optionalText(40),
  guarantors: z
    .array(guarantorSchema)
    .length(3, "Guarantors list must contain 3 entries."),
  consentWitnessName: optionalText(160),
  consentWitnessSignatureDataUrl: imageDataUrlSchema,
  acceptanceConfirmed: z.boolean().default(false),
  borrowerName: optionalText(160),
  borrowerSignatureDataUrl: imageDataUrlSchema,
  thumbPrintDataUrl: imageDataUrlSchema,
  acceptanceDate: isoDateOptional,
});

export const page3DataSchema = z.object({
  agreementDate: isoDateOptional,
  ownerName: optionalText(160),
  residentOf: optionalText(160),
  zone: optionalText(120),
  telNo: optionalText(40),
  workingAt: optionalText(160),
  securityItem: optionalText(1000),
  loanAmount: optionalText(40),
  securityConsentConfirmed: z.boolean().default(false),
  borrowerName: optionalText(160),
  borrowerSignatureDataUrl: imageDataUrlSchema,
  borrowerTel: optionalText(40),
  witnessName: optionalText(160),
  witnessSignatureDataUrl: imageDataUrlSchema,
  witnessTel: optionalText(40),
});

export const page4DataSchema = z.object({
  agreementDate: isoDateOptional,
  borrowerName: optionalText(160),
  borrowerAddress: optionalText(300),
  durationMonths: optionalText(20),
  effectiveDate: isoDateOptional,
  maturityDate: isoDateOptional,
  principal: optionalText(40),
  interest: optionalText(40),
  totalRepayable: optionalText(40),
  agreementConfirmed: z.boolean().default(false),
});

export const page5DataSchema = z.object({
  fieldOfficer1: staffBlockSchema,
  fieldOfficer2: staffBlockSchema,
  disbursementAmount: optionalText(40),
  clientName: optionalText(160),
  principalAmount: optionalText(40),
  interestAmount: optionalText(40),
  visitConfirmed: z.boolean().default(false),
  cashier: staffBlockSchema,
  supervisor: staffBlockSchema,
});

export const submitLoanBodySchema = z.object({
  page1: page1DataSchema,
  page2: page2DataSchema,
  page3: page3DataSchema,
  page4: page4DataSchema,
  page5: page5DataSchema,
});

export const listLoansQuerySchema = z.object({
  status: z
    .enum(["pending_approval", "approved", "rejected", "disbursed"])
    .optional(),
  branchId: z
    .string()
    .trim()
    .regex(/^[a-z0-9-]+$/)
    .optional(),
  limit: z.coerce.number().int().min(1).max(200).default(150),
});

export const reviewLoanBodySchema = z.object({
  note: z.string().trim().max(500).optional().default(""),
});

export const disburseLoanBodySchema = z.object({
  amount: z.coerce.number().int().min(1).optional(),
});
