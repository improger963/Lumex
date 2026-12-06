/**
 * Minimal CSV helpers shared by admin exports.
 *
 * Cells are quoted only when they contain a comma, quote or newline, and the
 * BOM prefix keeps Excel from mangling Armenian/Russian text.
 */

export function escapeCsvCell(value: string | number | null | undefined): string {
  const text = value === null || value === undefined ? '' : String(value);
  return /[",\n\r]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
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
