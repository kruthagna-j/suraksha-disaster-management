/**
 * Zero-dependency ISO/IEC 18004 QR Code Generator (Byte mode, ECC Level L, Versions 1–8)
 * Renders crisp offline SVG QR codes with zero external network or npm requirements.
 */

const GF_EXP = new Uint8Array(512);
const GF_LOG = new Uint8Array(256);
(() => {
  let x = 1;
  for (let i = 0; i < 255; i++) {
    GF_EXP[i] = x;
    GF_LOG[x] = i;
    x <<= 1;
    if (x & 0x100) x ^= 0x11d;
  }
  for (let i = 255; i < 512; i++) GF_EXP[i] = GF_EXP[i - 255];
})();

function gfMul(a: number, b: number): number {
  if (a === 0 || b === 0) return 0;
  return GF_EXP[GF_LOG[a] + GF_LOG[b]];
}

function rsGeneratorPoly(degree: number): Uint8Array {
  let poly = new Uint8Array([1]);
  for (let i = 0; i < degree; i++) {
    const next = new Uint8Array(poly.length + 1);
    const factor = GF_EXP[i];
    for (let j = 0; j < poly.length; j++) {
      next[j] ^= poly[j];
      next[j + 1] ^= gfMul(poly[j], factor);
    }
    poly = next;
  }
  return poly;
}

function rsRemainder(data: Uint8Array, ecLen: number): Uint8Array {
  const gen = rsGeneratorPoly(ecLen);
  const res = new Uint8Array(data.length + ecLen);
  res.set(data);
  for (let i = 0; i < data.length; i++) {
    const coef = res[i];
    if (coef !== 0) {
      for (let j = 0; j < gen.length; j++) {
        res[i + j] ^= gfMul(gen[j], coef);
      }
    }
  }
  return res.slice(data.length);
}

interface VersionSpec {
  version: number;
  maxBytes: number;
  totalData: number;
  ecPerBlock: number;
  blocks: number;
  blockData: number;
  alignment: number[];
}

// Level L specifications (ISO/IEC 18004 Table 7 & 9)
const VERSIONS: VersionSpec[] = [
  { version: 1, maxBytes: 17, totalData: 19, ecPerBlock: 7, blocks: 1, blockData: 19, alignment: [] },
  { version: 2, maxBytes: 32, totalData: 34, ecPerBlock: 10, blocks: 1, blockData: 34, alignment: [6, 18] },
  { version: 3, maxBytes: 53, totalData: 55, ecPerBlock: 15, blocks: 1, blockData: 55, alignment: [6, 22] },
  { version: 4, maxBytes: 78, totalData: 80, ecPerBlock: 20, blocks: 1, blockData: 80, alignment: [6, 26] },
  { version: 5, maxBytes: 106, totalData: 108, ecPerBlock: 26, blocks: 1, blockData: 108, alignment: [6, 30] },
  { version: 6, maxBytes: 134, totalData: 136, ecPerBlock: 18, blocks: 2, blockData: 68, alignment: [6, 34] },
  { version: 7, maxBytes: 154, totalData: 156, ecPerBlock: 20, blocks: 2, blockData: 78, alignment: [6, 22, 38] },
  { version: 8, maxBytes: 192, totalData: 194, ecPerBlock: 24, blocks: 2, blockData: 97, alignment: [6, 24, 42] },
];

function computeFormatBits(mask: number): number {
  // EC Level L = 0b01
  const data = (0b01 << 3) | mask;
  let rem = data << 10;
  for (let i = 14; i >= 10; i--) {
    if ((rem >>> i) & 1) rem ^= 0x537 << (i - 10);
  }
  return ((data << 10) | rem) ^ 0x5412;
}

function computeVersionBits(version: number): number {
  let rem = version << 12;
  for (let i = 17; i >= 12; i--) {
    if ((rem >>> i) & 1) rem ^= 0x1f25 << (i - 12);
  }
  return (version << 12) | rem;
}

export function generateQrMatrix(text: string): boolean[][] {
  const bytes = new TextEncoder().encode(text);
  const spec = VERSIONS.find((v) => bytes.length <= v.maxBytes);
  if (!spec) {
    throw new Error(`QR payload too large (${bytes.length} bytes, max 192 bytes)`);
  }

  // 1. Encode Byte Mode bitstream
  const bits: number[] = [];
  const pushBits = (val: number, len: number) => {
    for (let i = len - 1; i >= 0; i--) bits.push((val >>> i) & 1);
  };
  pushBits(0b0100, 4); // Byte mode indicator
  pushBits(bytes.length, 8); // Character count (V1-V9 uses 8 bits)
  for (let i = 0; i < bytes.length; i++) pushBits(bytes[i], 8);

  const maxBits = spec.totalData * 8;
  const terminator = Math.min(4, maxBits - bits.length);
  pushBits(0, terminator);
  while (bits.length % 8 !== 0) bits.push(0);

  const codewords = new Uint8Array(spec.totalData);
  const byteCount = bits.length / 8;
  for (let i = 0; i < byteCount; i++) {
    let b = 0;
    for (let j = 0; j < 8; j++) b = (b << 1) | bits[i * 8 + j];
    codewords[i] = b;
  }
  const pads = [0xec, 0x11];
  for (let i = byteCount; i < spec.totalData; i++) {
    codewords[i] = pads[(i - byteCount) % 2];
  }

  // 2. Split into blocks, compute Reed-Solomon EC, interleave
  const dataBlocks: Uint8Array[] = [];
  const ecBlocks: Uint8Array[] = [];
  for (let b = 0; b < spec.blocks; b++) {
    const start = b * spec.blockData;
    const block = codewords.slice(start, start + spec.blockData);
    dataBlocks.push(block);
    ecBlocks.push(rsRemainder(block, spec.ecPerBlock));
  }

  const finalBytes: number[] = [];
  for (let i = 0; i < spec.blockData; i++) {
    for (let b = 0; b < spec.blocks; b++) finalBytes.push(dataBlocks[b][i]);
  }
  for (let i = 0; i < spec.ecPerBlock; i++) {
    for (let b = 0; b < spec.blocks; b++) finalBytes.push(ecBlocks[b][i]);
  }

  const size = 17 + spec.version * 4;
  const modules: boolean[][] = Array.from({ length: size }, () => Array(size).fill(false));
  const reserved: boolean[][] = Array.from({ length: size }, () => Array(size).fill(false));

  const setModule = (r: number, c: number, dark: boolean, isFunc = true) => {
    if (r < 0 || r >= size || c < 0 || c >= size) return;
    modules[r][c] = dark;
    if (isFunc) reserved[r][c] = true;
  };

  // Finder patterns + separators
  const drawFinder = (top: number, left: number) => {
    for (let r = -1; r <= 7; r++) {
      for (let c = -1; c <= 7; c++) {
        const rr = top + r;
        const cc = left + c;
        if (rr < 0 || rr >= size || cc < 0 || cc >= size) continue;
        const inOuter = r >= 0 && r <= 6 && c >= 0 && c <= 6;
        const isDark =
          inOuter &&
          (r === 0 || r === 6 || c === 0 || c === 6 || (r >= 2 && r <= 4 && c >= 2 && c <= 4));
        setModule(rr, cc, isDark, true);
      }
    }
  };
  drawFinder(0, 0);
  drawFinder(0, size - 7);
  drawFinder(size - 7, 0);

  // Timing patterns
  for (let i = 8; i < size - 8; i++) {
    setModule(6, i, i % 2 === 0, true);
    setModule(i, 6, i % 2 === 0, true);
  }

  // Alignment patterns
  const align = spec.alignment;
  for (let i = 0; i < align.length; i++) {
    for (let j = 0; j < align.length; j++) {
      const r0 = align[i];
      const c0 = align[j];
      // Skip finder corners
      if ((i === 0 && j === 0) || (i === 0 && j === align.length - 1) || (i === align.length - 1 && j === 0)) {
        continue;
      }
      for (let dr = -2; dr <= 2; dr++) {
        for (let dc = -2; dc <= 2; dc++) {
          const isDark = Math.max(Math.abs(dr), Math.abs(dc)) !== 1;
          setModule(r0 + dr, c0 + dc, isDark, true);
        }
      }
    }
  }

  // Reserve format info + dark module
  setModule(size - 8, 8, true, true);
  for (let i = 0; i < 9; i++) {
    if (!reserved[8][i]) setModule(8, i, false, true);
    if (!reserved[i][8]) setModule(i, 8, false, true);
  }
  for (let i = 0; i < 8; i++) {
    setModule(8, size - 1 - i, false, true);
    setModule(size - 1 - i, 8, false, true);
  }

  // Version info (V >= 7)
  if (spec.version >= 7) {
    const vBits = computeVersionBits(spec.version);
    for (let i = 0; i < 18; i++) {
      const bit = ((vBits >>> i) & 1) === 1;
      const r = Math.floor(i / 3);
      const c = size - 11 + (i % 3);
      setModule(r, c, bit, true);
      setModule(c, r, bit, true);
    }
  }

  // 3. Place data + EC bits (zigzag right-to-left)
  const streamBits: boolean[] = [];
  for (const byte of finalBytes) {
    for (let i = 7; i >= 0; i--) streamBits.push(((byte >>> i) & 1) === 1);
  }

  let bitIdx = 0;
  let upward = true;
  for (let col = size - 1; col >= 1; col -= 2) {
    if (col === 6) col--; // skip timing column
    for (let step = 0; step < size; step++) {
      const r = upward ? size - 1 - step : step;
      for (let dc = 0; dc < 2; dc++) {
        const c = col - dc;
        if (!reserved[r][c]) {
          modules[r][c] = bitIdx < streamBits.length ? streamBits[bitIdx++] : false;
        }
      }
    }
    upward = !upward;
  }

  // 4. Mask pattern 0 (checkerboard) or choose lowest penalty among 0..7
  const maskFns: Array<(r: number, c: number) => boolean> = [
    (r, c) => (r + c) % 2 === 0,
    (r) => r % 2 === 0,
    (_, c) => c % 3 === 0,
    (r, c) => (r + c) % 3 === 0,
    (r, c) => (Math.floor(r / 2) + Math.floor(c / 3)) % 2 === 0,
    (r, c) => ((r * c) % 2) + ((r * c) % 3) === 0,
    (r, c) => (((r * c) % 2) + ((r * c) % 3)) % 2 === 0,
    (r, c) => (((r + c) % 2) + ((r * c) % 3)) % 2 === 0,
  ];

  const writeFormat = (grid: boolean[][], mask: number) => {
    const fBits = computeFormatBits(mask);
    for (let i = 0; i <= 5; i++) grid[8][i] = ((fBits >>> (14 - i)) & 1) === 1;
    grid[8][7] = ((fBits >>> 8) & 1) === 1;
    grid[8][8] = ((fBits >>> 7) & 1) === 1;
    grid[7][8] = ((fBits >>> 6) & 1) === 1;
    for (let i = 0; i <= 5; i++) grid[i][8] = ((fBits >>> i) & 1) === 1;

    for (let i = 0; i <= 6; i++) grid[size - 1 - i][8] = ((fBits >>> (14 - i)) & 1) === 1;
    for (let i = 0; i <= 7; i++) grid[8][size - 8 + i] = ((fBits >>> (7 - i)) & 1) === 1;
  };

  let bestGrid: boolean[][] | null = null;
  let bestScore = Infinity;

  for (let m = 0; m < maskFns.length; m++) {
    const grid = modules.map((row, r) =>
      row.map((val, c) => (reserved[r][c] ? val : maskFns[m](r, c) ? !val : val))
    );
    writeFormat(grid, m);

    // Simple penalty evaluation (runs + dark balance)
    let score = 0;
    let darkCount = 0;
    for (let r = 0; r < size; r++) {
      let run = 1;
      for (let c = 0; c < size; c++) {
        if (grid[r][c]) darkCount++;
        if (c > 0 && grid[r][c] === grid[r][c - 1]) run++;
        else {
          if (run >= 5) score += 3 + (run - 5);
          run = 1;
        }
      }
      if (run >= 5) score += 3 + (run - 5);
    }
    for (let c = 0; c < size; c++) {
      let run = 1;
      for (let r = 1; r < size; r++) {
        if (grid[r][c] === grid[r - 1][c]) run++;
        else {
          if (run >= 5) score += 3 + (run - 5);
          run = 1;
        }
      }
      if (run >= 5) score += 3 + (run - 5);
    }
    const pct = (darkCount * 100) / (size * size);
    score += Math.floor(Math.abs(pct - 50) / 5) * 10;

    if (score < bestScore) {
      bestScore = score;
      bestGrid = grid;
    }
  }

  return bestGrid || modules;
}

export function qrToSvgPath(matrix: boolean[][]): { size: number; path: string } {
  const n = matrix.length;
  const parts: string[] = [];
  for (let r = 0; r < n; r++) {
    for (let c = 0; c < n; c++) {
      if (matrix[r][c]) parts.push(`M${c},${r}h1v1h-1z`);
    }
  }
  return { size: n, path: parts.join('') };
}
