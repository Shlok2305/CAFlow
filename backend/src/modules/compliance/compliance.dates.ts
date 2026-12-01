import { z } from "zod";

export const calendarDate = z.iso.date().refine(value => !value.startsWith("0000-"), "Enter a valid calendar date");
export const taxPeriod = z.string().regex(/^(?!0000)\d{4}-(?:0[1-9]|1[0-2]|Q[1-4])$/, "Use YYYY-MM or YYYY-Q1 through YYYY-Q4");
const indiaCalendar = new Intl.DateTimeFormat("en-CA", {
  timeZone: "Asia/Kolkata", year: "numeric", month: "2-digit", day: "2-digit",
});
export const toDate = (value: string) => new Date(value + "T00:00:00.000Z");
export const isoDate = (date: Date) => date.toISOString().slice(0, 10);
export const indiaToday = () => indiaCalendar.format();

export const reportQuery = z.strictObject({
  from: calendarDate.optional(),
  to: calendarDate.optional(),
  taxPeriod: taxPeriod.optional(),
}).refine(({ from, to, taxPeriod }) => taxPeriod ? !from && !to : !!from === !!to && (!from || !to || from <= to),
  "Specify either a tax period or a valid start and end date").refine(({ from, to }) =>
  !from || !to || (Date.parse(to) - Date.parse(from)) / 86400000 <= 366,
  "Select a period of at most 367 calendar days");

export function reportPeriod({ from, to, taxPeriod }: z.infer<typeof reportQuery>) {
  if (from && to) return { from, to, taxPeriod: null };
  const period = taxPeriod ?? indiaToday().slice(0, 7);
  const [year, monthOrQuarter] = period.split("-");
  const quarter = monthOrQuarter.startsWith("Q");
  const month = quarter ? (Number(monthOrQuarter.slice(1)) - 1) * 3 + 1 : Number(monthOrQuarter);
  const start = `${year}-${String(month).padStart(2, "0")}-01`;
  const end = toDate(start);
  end.setUTCMonth(end.getUTCMonth() + (quarter ? 3 : 1), 0);
  return { from: start, to: isoDate(end), taxPeriod: period };
}
