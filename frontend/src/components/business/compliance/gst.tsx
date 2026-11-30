export const indianStates = {
  "01": "Jammu and Kashmir", "02": "Himachal Pradesh", "03": "Punjab", "04": "Chandigarh",
  "05": "Uttarakhand", "06": "Haryana", "07": "Delhi", "08": "Rajasthan", "09": "Uttar Pradesh",
  "10": "Bihar", "11": "Sikkim", "12": "Arunachal Pradesh", "13": "Nagaland", "14": "Manipur",
  "15": "Mizoram", "16": "Tripura", "17": "Meghalaya", "18": "Assam", "19": "West Bengal",
  "20": "Jharkhand", "21": "Odisha", "22": "Chhattisgarh", "23": "Madhya Pradesh", "24": "Gujarat",
  "26": "Dadra and Nagar Haveli and Daman and Diu", "27": "Maharashtra", "29": "Karnataka",
  "30": "Goa", "31": "Lakshadweep", "32": "Kerala", "33": "Tamil Nadu", "34": "Puducherry",
  "35": "Andaman and Nicobar Islands", "36": "Telangana", "37": "Andhra Pradesh", "38": "Ladakh",
} as Record<string, string>;

export function stateName(code: string | null | undefined) {
  return code ? indianStates[code] ?? code : "—";
}

export function StateOptions() {
  return <><option value="">Choose a state or union territory</option>
    {Object.entries(indianStates).sort(([left], [right]) => left.localeCompare(right))
      .map(([code, name]) => <option key={code} value={code}>{code} · {name}</option>)}
  </>;
}

export type GstProfile = {
  gstRegistrationStatus: "UNREGISTERED" | "REGISTERED" | null;
  gstNumber: string | null;
  gstLegalName: string | null;
  gstStateCode: string | null;
  gstScheme: "REGULAR" | "COMPOSITION" | "OTHER" | null;
  gstFilingFrequency: "MONTHLY" | "QUARTERLY" | "OTHER" | null;
};

export type TaxParts = { taxableValue: string; cgst: string; sgst: string; utgst: string; igst: string };
export type GstSnapshot = {
  scheme: "REGULAR"; supplierGstin: string; supplierStateCode: string; recipientGstin: string | null;
  placeOfSupplyStateCode: string; transactionType: "B2B" | "B2C";
  taxType: "CGST_SGST" | "CGST_UTGST" | "IGST"; legalBusinessName: string; totals: TaxParts;
};
