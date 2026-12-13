/**
 * Minimal CSV helpers shared by admin exports.
 *
 * Cells are quoted only when they contain a comma, quote or newline, and the
 * BOM prefix keeps Excel from mangling Armenian/Russian text.
 */

/**
 * A cell starting with `=`, `+`, `-`, `@`, a tab or a CR is evaluated as a
 * formula by Excel/Sheets. Customer and CMS text reaches the order, product and
 * audit exports, so `=HYPERLINK(...)` in a customer name would otherwise run
 * when an admin opens the file (CWE-1236). Those cells get a leading apostrophe
 * (the text marker); real numbers are never touched, so `-5` stays numeric.
 */
function neutralizeFormula(text: string): string {
  return /^[=+\-@\t\r]/.test(text) ? `'${text}` : text;
}

export function escapeCsvCell(value: string | number | null | undefined): string {
  const text = value === null || value === undefined ? '' : String(value);
  const safe = typeof value === 'number' ? text : neutralizeFormula(text);
  return /[",\n\r]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
}

export function buildCsvText(headers: string[], rows: Array<Array<string | number | null | undefined>>): string {
  return `\uFEFF${[headers.map(escapeCsvCell).join(','), ...rows.map((row) => row.map(escapeCsvCell).join(','))].join('\n')}`;
}

export function downloadCsvFile(filename: string, headers: string[], rows: Array<Array<string | number | null | undefined>>): void {
  const blob = new Blob([buildCsvText(headers, rows)], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename;
  document.body.appendChild(anchor);
  anchor.click();
  document.body.removeChild(anchor);
  URL.revokeObjectURL(url);
}
