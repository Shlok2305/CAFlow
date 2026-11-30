import { Prisma } from "../../generated/prisma/client.js";

export const PaymentDecimal = Prisma.Decimal.clone({ precision: 48 });

export function paymentAmounts(total: Prisma.Decimal | null, paid: Prisma.Decimal | null) {
  const paidAmount = new PaymentDecimal(paid?.toString() ?? "0");
  const outstanding = new PaymentDecimal(total?.toString() ?? "0").minus(paidAmount);
  return { paidAmount: paidAmount.toFixed(2), outstanding: outstanding.toFixed(2) };
}
