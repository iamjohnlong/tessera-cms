/**
 * CSV cells for files people open in spreadsheets. A cell starting with `=`, `+`, `-`, `@`, tab
 * or CR would run as a formula in Excel or Sheets (CSV injection), so it gets a leading `'`,
 * which spreadsheets show as text. Cells that already start with `'`s before such a character
 * get one more, so `unescapeCsvFormula` (translation CSV imports) restores every value exactly.
 */
const FORMULA = /^'*[=+\-@\t\r]/;

/** One CSV cell: formula-escaped, then quoted when it holds a quote, comma or line break. */
export function csvCell(value: string | number): string {
  const text = String(value);
  const safe = typeof value === "string" && FORMULA.test(text) ? `'${text}` : text;
  return /[",\r\n]/.test(safe) ? `"${safe.replaceAll('"', '""')}"` : safe;
}

/** Undoes `csvCell`'s formula escape on a parsed cell. */
export function unescapeCsvFormula(cell: string): string {
  return cell.startsWith("'") && FORMULA.test(cell) ? cell.slice(1) : cell;
}
