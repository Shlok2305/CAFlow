import { z } from "zod";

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
});

export const businessUpdate = businessProfile.partial().refine(
  value => Object.keys(value).length > 0, "Provide at least one business field"
);
export const businessIdSchema = z.uuid();
