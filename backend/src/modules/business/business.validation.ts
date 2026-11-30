import { z } from "zod";
import { gstin, stateCode } from "../commerce/gst.validation.js";

const optionalText = (max: number) => z.string().trim().min(1).max(max).nullable();
export const businessProfile = z.strictObject({
  name: z.string().trim().min(2).max(120),
  businessType: z.enum(["RETAIL", "CLOTHING"]),
  email: z.email().max(255).nullable().optional(),
  phone: optionalText(24).refine(value => value === null || /^\+?[\d ()-]{7,24}$/.test(value) &&
    value.replace(/\D/g, "").length >= 7 && value.replace(/\D/g, "").length <= 15,
  "Enter a phone number with 7 to 15 digits").optional(),
  address: optionalText(500).optional(),
  gstNumber: z.string().trim().toUpperCase().regex(
    /^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][A-Z0-9]Z[A-Z0-9]$/,
    "Enter a GST number in the standard 15-character format"
  ).nullable().optional(),
  gstRegistrationStatus: z.enum(["REGISTERED", "UNREGISTERED"]).nullable().optional(),
  gstLegalName: optionalText(180).optional(),
  gstStateCode: stateCode.nullable().optional(),
  gstScheme: z.enum(["REGULAR", "COMPOSITION", "OTHER"]).nullable().optional(),
  gstFilingFrequency: z.enum(["MONTHLY", "QUARTERLY", "OTHER"]).nullable().optional(),
});

export const gstProfileKeys = [
  "gstRegistrationStatus", "gstNumber", "gstLegalName", "gstStateCode", "gstScheme", "gstFilingFrequency",
] as const;

const gstProfile = businessProfile.pick({
  gstRegistrationStatus: true, gstNumber: true, gstLegalName: true, gstStateCode: true,
  gstScheme: true, gstFilingFrequency: true,
}).superRefine((profile, ctx) => {
  if (profile.gstRegistrationStatus === "UNREGISTERED" && (profile.gstNumber || profile.gstScheme || profile.gstFilingFrequency)) {
    ctx.addIssue({ code: "custom", path: ["gstRegistrationStatus"], message: "Clear GSTIN, scheme and filing frequency for an unregistered business" });
  }
  if (profile.gstRegistrationStatus === "REGISTERED") {
    for (const field of ["gstNumber", "gstLegalName", "gstStateCode", "gstScheme"] as const) {
      if (!profile[field]) ctx.addIssue({ code: "custom", path: [field], message: "Required for a registered business" });
    }
    if (profile.gstNumber && !gstin.safeParse(profile.gstNumber).success) {
      ctx.addIssue({ code: "custom", path: ["gstNumber"], message: "Enter a GSTIN using a supported state code" });
    }
  }
  if (profile.gstNumber && profile.gstStateCode && profile.gstNumber.slice(0, 2) !== profile.gstStateCode) {
    ctx.addIssue({ code: "custom", path: ["gstStateCode"], message: "GSTIN and registration state must match" });
  }
});

export function validateGstProfile(profile: object) {
  gstProfile.parse(Object.fromEntries(gstProfileKeys
    .filter(field => field in profile).map(field => [field, (profile as Record<string, unknown>)[field]])));
}

export const businessUpdate = businessProfile.partial().refine(
  value => Object.keys(value).length > 0, "Provide at least one business field"
);
export const businessIdSchema = z.uuid();
