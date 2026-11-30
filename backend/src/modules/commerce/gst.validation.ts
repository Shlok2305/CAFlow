import { z } from "zod";

// The current domestic state/UT code set excludes retired codes 25 and 28,
// and special territory codes handled outside this ordinary-goods workflow.
const stateNames = {
  "01": "Jammu and Kashmir", "02": "Himachal Pradesh", "03": "Punjab", "04": "Chandigarh",
  "05": "Uttarakhand", "06": "Haryana", "07": "Delhi", "08": "Rajasthan", "09": "Uttar Pradesh",
  "10": "Bihar", "11": "Sikkim", "12": "Arunachal Pradesh", "13": "Nagaland", "14": "Manipur",
  "15": "Mizoram", "16": "Tripura", "17": "Meghalaya", "18": "Assam", "19": "West Bengal",
  "20": "Jharkhand", "21": "Odisha", "22": "Chhattisgarh", "23": "Madhya Pradesh", "24": "Gujarat",
  "26": "Dadra and Nagar Haveli and Daman and Diu", "27": "Maharashtra",
  "29": "Karnataka", "30": "Goa", "31": "Lakshadweep", "32": "Kerala", "33": "Tamil Nadu",
  "34": "Puducherry", "35": "Andaman and Nicobar Islands", "36": "Telangana",
  "37": "Andhra Pradesh", "38": "Ladakh",
} as const;
export const stateCode = z.string().trim().refine(value => Object.hasOwn(stateNames, value), "Select a supported GST state or territory");
export function gstStateName(code?: string | null) {
  return code && Object.hasOwn(stateNames, code) ? stateNames[code as keyof typeof stateNames] : null;
}
export const gstin = z.string().trim().toUpperCase()
  .regex(/^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][1-9A-Z]Z[A-Z0-9]$/, "Enter a GSTIN in the standard 15-character format")
  .refine(value => Object.hasOwn(stateNames, value.slice(0, 2)), "GSTIN must use a supported state or territory code");
export const hsnCode = z.string().trim().regex(/^\d{4}(?:\d{2}){0,2}$/, "HSN must contain 4, 6 or 8 digits");
export const gstRate = z.union([z.string().trim(), z.number()]).transform(String)
  .pipe(z.string().regex(/^\d{1,3}(?:\.\d{1,4})?$/, "Use a GST rate with up to four decimal places"))
  .refine(value => Number(value) <= 100, "GST rate must be between 0 and 100");

export const gstDocumentInput = z.strictObject({
  placeOfSupplyStateCode: stateCode,
  supplierGstin: gstin.optional(),
  recipientGstin: gstin.nullable().optional(),
});
export type GstDocumentInput = z.infer<typeof gstDocumentInput>;
