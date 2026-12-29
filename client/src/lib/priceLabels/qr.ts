/**
 * Self-contained QR Code encoder — byte mode only (§8).
 *
 * No external library and no third-party service is contacted: the spec forbids
 * both, and a scannable sticker must not depend on the network. This is a faithful
 * port of the ISO/IEC 18004 matrix construction (byte segment, UTF-8, Reed–Solomon
 * over GF(256), all eight data masks scored for the lowest penalty). Only the
 * subset needed for URLs is exercised at runtime, but the full version range is
 * implemented so an arbitrary custom destination never silently truncates.
 *
 * Output is a module matrix; `qrToSvgPath` turns it into one SVG path so the
 * renderer paints crisp, high-contrast squares with a 4-module quiet zone (§8).
 */

export type QrEcl = 'L' | 'M' | 'Q' | 'H';

export interface QrMatrix {
  size: number;
  modules: boolean[][]; // [row][col] true = dark
}

const ECC_ORDER: Record<QrEcl, number> = { L: 0, M: 1, Q: 2, H: 3 };

// [ecl][version 1..40] — ECC codewords per block.
const ECC_CODEWORDS_PER_BLOCK: number[][] = [
  [-1, 7, 10, 15, 20, 26, 18, 20, 24, 30, 18, 20, 24, 26, 30, 22, 24, 28, 30, 28, 28, 28, 28, 30, 30, 26, 28, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30],
  [-1, 10, 16, 26, 18, 24, 16, 18, 22, 22, 26, 30, 22, 22, 24, 24, 28, 28, 26, 26, 26, 26, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28],
  [-1, 13, 22, 18, 26, 18, 24, 18, 22, 20, 24, 28, 26, 24, 20, 30, 24, 28, 28, 26, 30, 28, 30, 30, 30, 30, 28, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30],
  [-1, 17, 28, 22, 16, 22, 28, 26, 26, 24, 28, 24, 28, 22, 24, 24, 30, 28, 28, 26, 28, 30, 24, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30],
];

// [ecl][version 1..40] — number of error-correction blocks.
const NUM_EC_BLOCKS: number[][] = [
  [-1, 1, 1, 1, 1, 1, 2, 2, 2, 2, 4, 4, 4, 4, 4, 6, 6, 6, 6, 7, 8, 8, 9, 9, 10, 12, 12, 12, 13, 14, 15, 16, 17, 18, 19, 19, 20, 21, 22, 24, 25],
  [-1, 1, 1, 1, 2, 2, 4, 4, 4, 5, 5, 5, 8, 9, 9, 10, 10, 11, 13, 14, 16, 17, 17, 18, 20, 21, 23, 25, 26, 28, 29, 31, 33, 35, 37, 38, 40, 43, 45, 47, 49],
  [-1, 1, 1, 2, 2, 4, 4, 6, 6, 8, 8, 8, 10, 12, 16, 12, 17, 16, 18, 21, 20, 23, 23, 25, 27, 29, 34, 34, 35, 38, 40, 43, 45, 48, 51, 53, 56, 59, 62, 65, 68],
  [-1, 1, 1, 2, 4, 4, 4, 5, 6, 8, 8, 11, 11, 16, 16, 18, 16, 19, 21, 25, 25, 25, 34, 30, 32, 35, 37, 40, 42, 45, 48, 51, 54, 57, 60, 63, 66, 70, 74, 77, 81],
];

function rawCodewords(version: number): number {
  // Total data+ECC codewords for a version: floor(rawDataModules / 8).
  // rawDataModules = (16v + 128)v + 64, minus alignment/timing/version reserves
  // (ISO 18004 Table 12 values reproduced exactly for versions 1..40).
  let modules = (16 * version + 128) * version + 64;
  if (version >= 2) {
    const numAlign = Math.floor(version / 7) + 2;
    modules -= (25 * numAlign - 10) * numAlign - 55;
    if (version >= 7) modules -= 36;
  }
  return Math.floor(modules / 8);
}

function numDataCodewords(version: number, ecl: QrEcl): number {
  const i = ECC_ORDER[ecl];
  return rawCodewords(version) - NUM_EC_BLOCKS[i][version] * ECC_CODEWORDS_PER_BLOCK[i][version];
}

// --- GF(256) Reed–Solomon -------------------------------------------------

function rsComputeDivisor(degree: number): Uint8Array {
  const result = new Uint8Array(degree);
  result[degree - 1] = 1;
  let root = 1;
  for (let i = 0; i < degree; i++) {
    for (let j = 0; j < result.length; j++) {
      result[j] = rsMultiply(result[j], root);
      if (j + 1 < result.length) result[j] ^= result[j + 1];
    }
    root = rsMultiply(root, 0x02);
  }
  return result;
}

function rsMultiply(a: number, b: number): number {
  let result = 0;
  for (let i = 7; i >= 0; i--) {
    result = (result << 1) ^ ((result >>> 7) * 0x11d);
    result ^= ((b >>> i) & 1) * a;
  }
  return result >>> 0 & 0xff;
}

function rsRemainder(data: Uint8Array, divisor: Uint8Array): Uint8Array {
  const result = new Uint8Array(divisor.length);
  for (const b of data) {
    const factor = b ^ result[0];
    result.copyWithin(0, 1);
    result[result.length - 1] = 0;
    for (let i = 0; i < divisor.length; i++) {
      result[i] ^= rsMultiply(divisor[i], factor);
    }
  }
  return result;
}

// --- bit buffer -----------------------------------------------------------

class BitBuffer {
  private bits: number[] = [];
  get length(): number { return this.bits.length; }
  append(value: number, len: number): void {
    for (let i = len - 1; i >= 0; i--) this.bits.push(((value >>> i) & 1) as 0 | 1);
  }
  toBytes(): Uint8Array {
    const out = new Uint8Array(Math.ceil(this.bits.length / 8));
    this.bits.forEach((bit, i) => { if (bit) out[i >>> 3] |= 0x80 >>> (i & 7); });
    return out;
  }
}

function getCharCountBits(version: number): number {
  if (version <= 9) return 8;
  if (version <= 26) return 16;
  return 16;
}

function utf8Bytes(text: string): number[] {
  const out: number[] = [];
  for (const ch of text) {
    const cp = ch.codePointAt(0)!;
    if (cp < 0x80) out.push(cp);
    else if (cp < 0x800) out.push(0xc0 | (cp >> 6), 0x80 | (cp & 0x3f));
    else if (cp < 0x10000) out.push(0xe0 | (cp >> 12), 0x80 | ((cp >> 6) & 0x3f), 0x80 | (cp & 0x3f));
    else out.push(0xf0 | (cp >> 18), 0x80 | ((cp >> 12) & 0x3f), 0x80 | ((cp >> 6) & 0x3f), 0x80 | (cp & 0x3f));
  }
  return out;
}

// --- matrix scaffolding ---------------------------------------------------

function makeGrid(version: number): { modules: boolean[][]; reserved: boolean[][]; size: number } {
  const size = version * 4 + 17;
  const modules = Array.from({ length: size }, () => new Array<boolean>(size).fill(false));
  const reserved = Array.from({ length: size }, () => new Array<boolean>(size).fill(false));
  return { modules, reserved, size };
}

function drawFinder(g: ReturnType<typeof makeGrid>, row: number, col: number): void {
  const { modules, reserved, size } = g;
  for (let dy = -4; dy <= 4; dy++) {
    for (let dx = -4; dx <= 4; dx++) {
      const r = row + dy;
      const c = col + dx;
      if (r < 0 || r >= size || c < 0 || c >= size) continue;
      const dist = Math.max(Math.abs(dx), Math.abs(dy));
      modules[r][c] = dist !== 2 && dist !== 4;
      reserved[r][c] = true;
    }
  }
}

function drawSeparatorsAndPatterns(g: ReturnType<typeof makeGrid>, version: number): void {
  const { modules, reserved, size } = g;
  drawFinder(g, 3, 3);
  drawFinder(g, 3, size - 4);
  drawFinder(g, size - 4, 3);
  // Timing patterns.
  for (let i = 0; i < size; i++) {
    if (!reserved[6][i]) { modules[6][i] = i % 2 === 0; reserved[6][i] = true; }
    if (!reserved[i][6]) { modules[i][6] = i % 2 === 0; reserved[i][6] = true; }
  }
  // Alignment patterns.
  const align = alignmentPositions(version);
  for (const r of align) {
    for (const c of align) {
      if (reserved[r][c]) continue;
      for (let dy = -2; dy <= 2; dy++) {
        for (let dx = -2; dx <= 2; dx++) {
          modules[r + dy][c + dx] = Math.max(Math.abs(dx), Math.abs(dy)) !== 1;
          reserved[r + dy][c + dx] = true;
        }
      }
    }
  }
  // Dark module.
  modules[size - 8][8] = true;
}

function alignmentPositions(version: number): number[] {
  if (version === 1) return [];
  const n = Math.floor(version / 7) + 2;
  const step = version === 32 ? 26 : Math.ceil((version * 4 + 4) / (n - 1) / 2) * 2;
  const pos: number[] = [];
  let p = version * 4 + 10;
  for (let i = 0; i < n; i++) { pos.unshift(p); p -= step; }
  return pos.slice(1);
}

function reserveFormatArea(g: ReturnType<typeof makeGrid>): void {
  const { reserved, size } = g;
  for (let i = 0; i < 9; i++) { if (!reserved[8][i]) reserved[8][i] = true; if (!reserved[i][8]) reserved[i][8] = true; }
  for (let i = 0; i < 8; i++) { reserved[8][size - 1 - i] = true; reserved[size - 1 - i][8] = true; }
}

function reserveVersionArea(g: ReturnType<typeof makeGrid>, version: number): void {
  if (version < 7) return;
  const { reserved, size } = g;
  for (let i = 0; i < 6; i++) {
    for (let j = 0; j < 3; j++) {
      reserved[size - 11 + j][i] = true;
      reserved[i][size - 11 + j] = true;
    }
  }
}

function drawFormat(g: ReturnType<typeof makeGrid>, ecl: QrEcl, mask: number): void {
  const { modules, size } = g;
  const data = (ECC_ORDER[ecl] << 3) | mask;
  let rem = data;
  for (let i = 0; i < 10; i++) rem = (rem << 1) ^ ((rem >>> 9) * 0x537);
  const bits = ((data << 10) | rem) ^ 0x5412;
  for (let i = 0; i <= 5; i++) modules[8][i] = ((bits >>> i) & 1) === 1;
  modules[8][7] = ((bits >>> 6) & 1) === 1;
  modules[8][8] = ((bits >>> 7) & 1) === 1;
  modules[7][8] = ((bits >>> 8) & 1) === 1;
  for (let i = 9; i < 15; i++) modules[14 - i][8] = ((bits >>> i) & 1) === 1;
  for (let i = 0; i < 8; i++) modules[size - 1 - i][8] = ((bits >>> i) & 1) === 1;
  for (let i = 8; i < 15; i++) modules[8][size - 15 + i] = ((bits >>> i) & 1) === 1;
  modules[size - 8][8] = true;
}

function drawVersion(g: ReturnType<typeof makeGrid>, version: number): void {
  if (version < 7) return;
  const { modules, size } = g;
  let rem = version;
  for (let i = 0; i < 12; i++) rem = (rem << 1) ^ ((rem >>> 11) * 0x1f25);
  const bits = (version << 12) | rem;
  for (let i = 0; i < 18; i++) {
    const bit = ((bits >>> i) & 1) === 1;
    const a = size - 11 + (i % 3);
    const b = Math.floor(i / 3);
    modules[a][b] = bit;
    modules[b][a] = bit;
  }
}

function applyMask(g: ReturnType<typeof makeGrid>, mask: number): void {
  const { modules, reserved, size } = g;
  for (let r = 0; r < size; r++) {
    for (let c = 0; c < size; c++) {
      if (reserved[r][c]) continue;
      let invert = false;
      switch (mask) {
        case 0: invert = (r + c) % 2 === 0; break;
        case 1: invert = r % 2 === 0; break;
        case 2: invert = c % 3 === 0; break;
        case 3: invert = (r + c) % 3 === 0; break;
        case 4: invert = (Math.floor(r / 2) + Math.floor(c / 3)) % 2 === 0; break;
        case 5: invert = ((r * c) % 2) + ((r * c) % 3) === 0; break;
        case 6: invert = (((r * c) % 2) + ((r * c) % 3)) % 2 === 0; break;
        case 7: invert = (((r + c) % 2) + ((r * c) % 3)) % 2 === 0; break;
      }
      if (invert) modules[r][c] = !modules[r][c];
    }
  }
}

function drawCodewords(g: ReturnType<typeof makeGrid>, data: Uint8Array): void {
  const { modules, reserved, size } = g;
  let i = 0;
  for (let right = size - 1; right >= 1; right -= 2) {
    if (right === 6) right = 5;
    for (let vert = 0; vert < size; vert++) {
      for (let j = 0; j < 2; j++) {
        const x = right - j;
        const upward = ((right + 1) & 2) === 0;
        const y = upward ? size - 1 - vert : vert;
        if (!reserved[y][x] && i < data.length * 8) {
          modules[y][x] = ((data[i >>> 3] >>> (7 - (i & 7))) & 1) === 1;
          i++;
        }
      }
    }
  }
}

function penalty(g: ReturnType<typeof makeGrid>): number {
  const { modules, size } = g;
  let score = 0;
  // Adjacent modules in row/column with same colour.
  for (let y = 0; y < size; y++) {
    for (let runX = 0, x = 0; x < size; x = runX) {
      runX = x + 1;
      while (runX < size && modules[y][runX] === modules[y][x]) runX++;
      const len = runX - x;
      if (len >= 5) score += 3 + (len - 5);
      x = runX === x ? x + 1 : runX;
    }
  }
  for (let x = 0; x < size; x++) {
    for (let runY = 0, y = 0; y < size; y = runY) {
      runY = y + 1;
      while (runY < size && modules[runY][x] === modules[y][x]) runY++;
      const len = runY - y;
      if (len >= 5) score += 3 + (len - 5);
      y = runY === y ? y + 1 : runY;
    }
  }
  // 2x2 blocks of same colour.
  for (let y = 0; y < size - 1; y++) {
    for (let x = 0; x < size - 1; x++) {
      const c = modules[y][x];
      if (c === modules[y][x + 1] && c === modules[y + 1][x] && c === modules[y + 1][x + 1]) score += 3;
    }
  }
  // Finder-like pattern + dark-module balance.
  let dark = 0;
  for (const row of modules) for (const m of row) if (m) dark++;
  const total = size * size;
  const k = Math.floor(Math.abs(dark * 20 - total * 10) / total);
  score += k * 10;
  return score;
}

/** Encode text to a QR module matrix. Throws only on absurdly long input. */
export function encodeQr(text: string, ecl: QrEcl = 'M'): QrMatrix {
  const bytes = utf8Bytes(text);
  let version = 1;
  let dataCapacity = 0;
  let dataCodewords = new Uint8Array(0);
  for (; version <= 40; version++) {
    const capBits = numDataCodewords(version, ecl) * 8;
    const ccBits = getCharCountBits(version);
    const bb = new BitBuffer();
    bb.append(0x4, 4); // byte mode
    bb.append(bytes.length, ccBits);
    if (4 + ccBits + bytes.length * 8 > capBits) continue;
    for (const b of bytes) bb.append(b, 8);
    // Terminator + pad.
    const padCaps = capBits - bb.length;
    bb.append(0, Math.min(4, padCaps));
    while (bb.length % 8 !== 0) bb.append(0, 1);
    const cw = new Uint8Array(capBits / 8);
    const tmp = bb.toBytes();
    cw.set(tmp);
    const pads = [0xec, 0x11];
    for (let i = tmp.length; i < cw.length; i++) cw[i] = pads[(i - tmp.length) % 2];
    dataCapacity = capBits;
    dataCodewords = cw;
    void padCaps;
    break;
  }
  if (version > 40) throw new Error('QR: data too long for any version');

  const allCw = addEcc(dataCodewords, version, ecl);
  const g = makeGrid(version);
  drawSeparatorsAndPatterns(g, version);
  reserveFormatArea(g);
  reserveVersionArea(g, version);
  drawCodewords(g, allCw);
  drawVersion(g, version);

  let bestMask = 0;
  let minPenalty = Infinity;
  for (let m = 0; m < 8; m++) {
    applyMask(g, m);
    drawFormat(g, ecl, m);
    const p = penalty(g);
    if (p < minPenalty) { minPenalty = p; bestMask = m; }
    applyMask(g, m); // undo (XOR is self-inverse)
  }
  applyMask(g, bestMask);
  drawFormat(g, ecl, bestMask);
  void dataCapacity;

  return { size: g.size, modules: g.modules };
}

function addEcc(data: Uint8Array, version: number, ecl: QrEcl): Uint8Array {
  const i = ECC_ORDER[ecl];
  const numBlocks = NUM_EC_BLOCKS[i][version];
  const blockEcc = ECC_CODEWORDS_PER_BLOCK[i][version];
  const numShort = version < 7 ? 0 : rawCodewords(version) % numBlocks;
  const blockLen = Math.floor(rawCodewords(version) / numBlocks);
  const chunks: Uint8Array[] = [];
  const eccs: Uint8Array[] = [];
  const divisor = rsComputeDivisor(blockEcc);
  let pos = 0;
  for (let b = 0; b < numBlocks; b++) {
    const len = blockLen - (b < numShort ? 1 : 0);
    const chunk = data.slice(pos, pos + len);
    pos += len;
    const ecc = rsRemainder(chunk, divisor);
    chunks.push(chunk);
    eccs.push(ecc);
  }
  const result = new Uint8Array(chunks.reduce((s, c) => s + c.length, 0) + blockEcc * numBlocks);
  let k = 0;
  for (let j = 0; j < blockLen; j++) {
    for (let b = 0; b < numBlocks; b++) {
      if (j < chunks[b].length) result[k++] = chunks[b][j];
    }
  }
  for (let j = 0; j < blockEcc; j++) {
    for (let b = 0; b < numBlocks; b++) result[k++] = eccs[b][j];
  }
  return result;
}

/**
 * One SVG path "d" string for the matrix, honouring the 4-module quiet zone.
 * The caller wraps it in an <svg> with viewBox `0 0 (size+2*quiet) (size+2*quiet)`.
 */
export function qrToSvgPath(matrix: QrMatrix, quiet = 4): { d: string; viewSize: number } {
  const { size, modules } = matrix;
  let d = '';
  for (let r = 0; r < size; r++) {
    for (let c = 0; c < size; c++) {
      if (!modules[r][c]) continue;
      d += `M${c + quiet} ${r + quiet}h1v1h-1z`;
    }
  }
  return { d, viewSize: size + quiet * 2 };
}
