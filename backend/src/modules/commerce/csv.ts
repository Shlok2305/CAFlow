import type { Response } from "express";

function cell(value: string, numeric = false) {
  if (numeric && /^-?\d+(?:\.\d+)?$/.test(value)) return value;
  const normalized = Array.from(value.normalize("NFKC"))
    .find(character => character.trim() && character.charCodeAt(0) > 31 && character.charCodeAt(0) !== 127);
  const dangerous = /^[\t\r\n]/.test(value) || normalized !== undefined && "=+@-".includes(normalized);
  return `"${dangerous ? "'" : ""}${value.replaceAll('"', '""')}"`;
}

export async function csvRow(res: Response, values: string[], numericFrom = values.length) {
  if (res.destroyed) return false;
  const line = values.map((value, index) => cell(value, index >= numericFrom)).join(",") + "\r\n";
  if (!res.write(line)) await new Promise<void>(resolve => {
    const done = () => { res.off("drain", done); res.off("close", done); resolve(); };
    res.once("drain", done); res.once("close", done);
  });
  return !res.destroyed;
}

export function csvHeaders(res: Response, name: string) {
  res.set("Content-Type", "text/csv; charset=utf-8");
  res.set("Content-Disposition", `attachment; filename="${name}"`);
  res.set("Cache-Control", "no-store");
  res.write("\uFEFF");
}
