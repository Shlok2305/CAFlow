import type { Prisma } from "../../generated/prisma/client.js";
import { AppError } from "../../middleware/errorHandler.js";
import type { DocumentKind } from "./documents.service.js";
import { gstin, type GstDocumentInput } from "./gst.validation.js";

const utgstStates = new Set(["04", "26", "31", "35", "38"]);
export const gstProfileSelect = {
  gstRegistrationStatus: true, gstNumber: true, gstLegalName: true, gstStateCode: true, gstScheme: true,
} satisfies Prisma.BusinessSelect;
type GstProfile = Prisma.BusinessGetPayload<{ select: typeof gstProfileSelect }>;

export function allowsManualSalesTax(profile: GstProfile) {
  return profile.gstRegistrationStatus === null || (
    profile.gstRegistrationStatus === "REGISTERED" && profile.gstScheme === "REGULAR"
  );
}

export function validateGstPosting(profile: GstProfile, kind: DocumentKind, snapshot: Prisma.JsonValue) {
  if (!snapshot || typeof snapshot !== "object" || Array.isArray(snapshot)) {
    throw new AppError("This draft requires GST review before posting", 409);
  }
  const savedGstin = kind === "purchase" ? snapshot.recipientGstin : snapshot.supplierGstin;
  const savedState = kind === "purchase" ? snapshot.placeOfSupplyStateCode : snapshot.supplierStateCode;
  if (profile.gstRegistrationStatus !== "REGISTERED" || profile.gstScheme !== "REGULAR" ||
    profile.gstNumber !== savedGstin || profile.gstStateCode !== savedState) {
    throw new AppError("The GST registration has changed. Review and update this draft before posting.", 409);
  }
}

function validateStateDate(code: string, date: string) {
  if (date < "2017-07-01" || (code === "26" && date < "2020-08-01") ||
    ((code === "01" || code === "38") && date < "2019-10-31")) {
    throw new AppError("This date and GST territory combination requires accountant review", 400);
  }
}

export async function prepareGstContext(
  tx: Prisma.TransactionClient, businessId: string, profile: GstProfile, kind: DocumentKind,
  date: string, partyId: string | null, input?: GstDocumentInput | null,
) {
  if (!input) return null;
  const businessGstin = gstin.safeParse(profile.gstNumber);
  if (profile.gstRegistrationStatus !== "REGISTERED" || profile.gstScheme !== "REGULAR" ||
    !businessGstin.success || businessGstin.data.slice(0, 2) !== profile.gstStateCode || !profile.gstLegalName) {
    throw new AppError("GST calculation requires a complete registered regular GST profile", 400);
  }

  const purchase = kind === "purchase";
  const contactLookup = { where: { id: partyId ?? "", businessId, active: true }, select: { gstNumber: true } };
  const party = partyId && (purchase ? await tx.supplier.findFirst(contactLookup) : await tx.customer.findFirst(contactLookup));
  if (partyId && !party) throw new AppError("Active contact not found", 404);
  const storedGstin = party ? party.gstNumber : null;
  if (purchase && !input.supplierGstin) throw new AppError("Enter the supplier GSTIN for a GST purchase", 400);
  const supplierGstin = purchase ? input.supplierGstin! : businessGstin.data;
  const recipientGstin = purchase ? businessGstin.data : input.recipientGstin ?? storedGstin;
  if ((input.supplierGstin && input.supplierGstin !== supplierGstin) ||
    (input.recipientGstin && input.recipientGstin !== recipientGstin) ||
    (storedGstin && storedGstin !== (purchase ? supplierGstin : recipientGstin))) {
    throw new AppError("Document GSTIN does not match the selected business or contact", 400);
  }

  const supplierStateCode = supplierGstin.slice(0, 2);
  const { placeOfSupplyStateCode } = input;
  if (recipientGstin && (!gstin.safeParse(recipientGstin).success || recipientGstin.slice(0, 2) !== placeOfSupplyStateCode)) {
    throw new AppError("Recipient GSTIN must match the place of supply in this workflow", 400);
  }
  validateStateDate(supplierStateCode, date);
  validateStateDate(placeOfSupplyStateCode, date);

  return {
    scheme: "REGULAR" as const, supplierGstin, supplierStateCode, recipientGstin, placeOfSupplyStateCode,
    transactionType: recipientGstin ? "B2B" as const : "B2C" as const,
    taxType: supplierStateCode !== placeOfSupplyStateCode ? "IGST" as const
      : utgstStates.has(supplierStateCode) ? "CGST_UTGST" as const : "CGST_SGST" as const,
    legalBusinessName: profile.gstLegalName,
  };
}

export type GstContext = NonNullable<Awaited<ReturnType<typeof prepareGstContext>>>;
