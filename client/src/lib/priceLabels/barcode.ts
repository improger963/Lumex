/**
 * Self-contained linear barcode encoders (§8) — EAN-13 and Code 128 (subset B).
 *
 * Both are pure, offline math. Nothing is invented: an EAN-13 is only rendered when
 * the product actually carries a valid 13-digit code whose check digit reconciles
 * (`ean13Digits` returns null otherwise, and the caller hides the element). Code 128
 * encodes an arbitrary printable string (an operator can point it at the SKU). The
 * output is a run-length bar pattern (widths in modules, starting with a dark bar);
 * the renderer paints that into crisp SVG rects so contrast and module widths stay
 * exact at any physical size.
 */

export interface BarPattern {
  /** Alternating widths beginning with a dark bar; index even = bar, odd = space. */
  widths: number[];
  /** Human-readable text to print under the bars, or null. */
  text: string | null;
}

// --- EAN-13 ---------------------------------------------------------------

const EAN_L = ['0001101', '0011001', '0010011', '0111101', '0100011', '0110001', '0101111', '0111011', '0110111', '0001011'];
const EAN_G = ['0100111', '0110011', '0011011', '0100001', '0011101', '0111001', '0000101', '0010001', '0001001', '0010111'];
const EAN_R = ['1110010', '1100110', '1101100', '1000010', '1011100', '1001110', '1010000', '1000100', '1001000', '1110100'];
// First-digit parity selection for the six left-hand digits: A=L pattern, B=G pattern.
const EAN_PARITY = ['AAAAAA', 'AABABB', 'AABBAB', 'AABBBA', 'ABAABB', 'ABBAAB', 'ABBBAA', 'ABABAB', 'ABABBA', 'ABBABA'];

export function ean13CheckDigit(first12: string): number | null {
  if (!/^\d{12}$/.test(first12)) return null;
  let sum = 0;
  for (let i = 0; i < 12; i++) sum += Number(first12[i]) * (i % 2 === 0 ? 1 : 3);
  return (10 - (sum % 10)) % 10;
}

/** Validate a candidate EAN-13 (accepts 12 or 13 digits); return the full 13 or null. */
export function normalizeEan13(value: string | null | undefined): string | null {
  const digits = (value ?? '').replace(/\D/g, '');
  if (digits.length === 13) {
    return ean13CheckDigit(digits.slice(0, 12)) === Number(digits[12]) ? digits : null;
  }
  if (digits.length === 12) {
    return digits + String(ean13CheckDigit(digits));
  }
  return null;
}

function bitsToWidths(bits: string): number[] {
  const widths: number[] = [];
  let runChar = '0';
  let run = 0;
  for (const ch of bits) {
    if (ch === runChar) run++;
    else { widths.push(run); runChar = ch; run = 1; }
  }
  widths.push(run);
  // The bit string starts with '1' (a dark bar) for guard '101'; normalise so index
  // 0 is a bar. If the first char were '0' we would prepend a zero-width space.
  return bits[0] === '1' ? widths : [0, ...widths];
}

export function encodeEan13(code13: string): BarPattern | null {
  const full = normalizeEan13(code13);
  if (full === null) return null;
  const parity = EAN_PARITY[Number(full[0])];
  let bits = '101';
  for (let i = 1; i <= 6; i++) bits += parity[i - 1] === 'A' ? EAN_L[Number(full[i])] : EAN_G[Number(full[i])];
  bits += '01010';
  for (let i = 7; i <= 12; i++) bits += EAN_R[Number(full[i])];
  bits += '101';
  return { widths: bitsToWidths(bits), text: full };
}

// --- Code 128 (subset B) --------------------------------------------------

const CODE128_WIDTHS: string[] = [
  '212222', '222122', '222221', '121223', '121322', '131222', '122213', '122312', '132212', '221213',
  '221312', '231212', '112232', '122132', '122231', '113222', '123122', '123221', '223211', '221132',
  '221231', '213212', '223112', '312131', '311222', '321122', '321221', '312212', '322112', '322211',
  '212123', '212321', '232121', '111323', '131123', '131321', '112313', '132113', '132311', '211313',
  '231113', '231311', '112133', '112331', '132131', '113123', '113321', '133121', '313121', '211331',
  '231131', '213113', '213311', '213131', '311123', '311321', '331121', '312113', '312311', '332111',
  '314111', '221411', '431111', '111224', '111422', '121124', '121421', '141122', '141221', '112214',
  '112412', '122114', '122411', '142112', '142211', '241211', '221114', '413111', '241112', '134111',
  '111242', '121142', '121241', '114212', '124112', '124211', '411212', '421112', '421211', '212141',
  '214121', '412121', '111143', '111341', '131141', '114113', '114311', '411113', '411311', '113141',
  '114131', '311141', '411131', '211412', '211214', '211232', '2331112',
];

const CODE128_START_B = 104;
const CODE128_STOP = 106;

/** Map a printable character to its Code 128 subset-B value (null if out of range). */
function code128Value(ch: string): number | null {
  const cp = ch.charCodeAt(0);
  return cp >= 32 && cp <= 126 ? cp - 32 : null;
}

export function encodeCode128(value: string): BarPattern | null {
  if (value === '') return null;
  const values: number[] = [];
  for (const ch of value) {
    const v = code128Value(ch);
    if (v === null) return null; // unsupported char → caller falls back / hides
    values.push(v);
  }
  let checksum = CODE128_START_B;
  values.forEach((v, i) => { checksum += (i + 1) * v; });
  checksum %= 103;

  const codes = [CODE128_START_B, ...values, checksum, CODE128_STOP];
  // Each Code 128 symbol is bar-first with 6 widths (3 bars + 3 spaces), so a plain
  // concatenation keeps a globally bar-first alternation across every symbol boundary;
  // the 7-width stop is last and terminates on a bar. Index even = bar.
  const widths: number[] = [];
  for (const code of codes) widths.push(...CODE128_WIDTHS[code].split('').map(Number));

  return { widths, text: value };
}

// --- shared renderer ------------------------------------------------------

export interface BarGeometry {
  /** Total width in modules. */
  total: number;
  /** Bars as [startModule, width] pairs (already merged where adjacent). */
  bars: Array<[number, number]>;
}

/**
 * Convert a run-length width list (bar-first) into explicit bar columns so the SVG
 * renderer never has to track parity while drawing.
 */
export function barsFromWidths(widths: number[]): BarGeometry {
  let cursor = 0;
  const bars: Array<[number, number]> = [];
  for (let i = 0; i < widths.length; i++) {
    if (i % 2 === 0 && widths[i] > 0) bars.push([cursor, widths[i]]);
    cursor += widths[i];
  }
  return { total: cursor, bars };
}
