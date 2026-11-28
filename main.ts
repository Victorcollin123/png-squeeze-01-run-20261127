// PNG Squeeze v2 — squeeze screenshots into the smallest lossless PNG.
// One program answers all 8 instances (i001..i008) in a single run.
// Method: colour-type reduction (palette / grey / RGB / grey+alpha / RGBA),
// per-row filter search (fixed filters, min-sum, and per-row brute force by
// zlib size), then a zopfli-style optimal-parse DEFLATE with per-block
// Huffman tables (8 fixed row-interval blocks), keeping the smallest of
// the custom stream and Node's zlib level 9. Deterministic: all budgets
// are by work (bytes parsed), never by the clock; no clock, environment,
// or network reads.
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { deflateSync, inflateSync } from 'node:zlib';

// ---------- CRC32 (PNG chunk CRCs) ----------
const CRC_TABLE = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = (c & 1) ? (0xedb88320 ^ (c >>> 1)) : (c >>> 1);
    t[n] = c >>> 0;
  }
  return t;
})();
function crc32(bytes) {
  let c = 0xffffffff;
  for (let i = 0; i < bytes.length; i++) c = CRC_TABLE[(c ^ bytes[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}
function chunk(type, data) {
  const out = new Uint8Array(12 + data.length);
  const dv = new DataView(out.buffer);
  dv.setUint32(0, data.length);
  out.set(type, 4);
  out.set(data, 8);
  const crcBytes = new Uint8Array(4 + data.length);
  crcBytes.set(type, 0); crcBytes.set(data, 4);
  dv.setUint32(8 + data.length, crc32(crcBytes));
  return out;
}

// ---------- PNG decode (to RGBA) ----------
function decodePng(bytes) {
  let pos = 8;
  let width = 0, height = 0, colourType = 6;
  let plte = null, trns = null;
  const idat = [];
  while (pos < bytes.length) {
    const dv = new DataView(bytes.buffer, bytes.byteOffset + pos, 12);
    const len = dv.getUint32(0);
    const type = String.fromCharCode(bytes[pos + 4], bytes[pos + 5], bytes[pos + 6], bytes[pos + 7]);
    const data = bytes.subarray(pos + 8, pos + 8 + len);
    if (type === 'IHDR') {
      const d = new DataView(data.buffer, data.byteOffset, 13);
      width = d.getUint32(0); height = d.getUint32(4);
      colourType = data[9];
    } else if (type === 'PLTE') plte = data;
    else if (type === 'tRNS') trns = data;
    else if (type === 'IDAT') idat.push(data);
    else if (type === 'IEND') break;
    pos += 12 + len;
  }
  const raw = inflateSync(Buffer.concat(idat.map(x => Buffer.from(x))));
  const ch = colourType === 6 ? 4 : colourType === 2 ? 3 : colourType === 4 ? 2 : 1;
  const bpp = ch;
  const stride = width * bpp;
  const rgba = new Uint8Array(width * height * 4);
  let p = 0;
  const prev = new Uint8Array(stride);
  for (let y = 0; y < height; y++) {
    const filter = raw[p++];
    const row = raw.subarray(p, p + stride); p += stride;
    const out = new Uint8Array(stride);
    for (let i = 0; i < stride; i++) {
      const a = i >= bpp ? out[i - bpp] : 0;
      const b = prev[i];
      const c = i >= bpp ? prev[i - bpp] : 0;
      let v = row[i];
      if (filter === 1) v = (v + a) & 0xff;
      else if (filter === 2) v = (v + b) & 0xff;
      else if (filter === 3) v = (v + ((a + b) >> 1)) & 0xff;
      else if (filter === 4) {
        const pa = Math.abs(b - c), pb = Math.abs(a - c), pc = Math.abs(a + b - 2 * c);
        const pr = (pa <= pb && pa <= pc) ? a : (pb <= pc) ? b : c;
        v = (v + pr) & 0xff;
      }
      out[i] = v;
    }
    prev.set(out);
    const dst = y * width * 4;
    if (colourType === 6) { rgba.set(out, dst); }
    else if (colourType === 2) { for (let x = 0; x < width; x++) { rgba[dst + x * 4] = out[x * 3]; rgba[dst + x * 4 + 1] = out[x * 3 + 1]; rgba[dst + x * 4 + 2] = out[x * 3 + 2]; rgba[dst + x * 4 + 3] = 255; } }
    else if (colourType === 0) { for (let x = 0; x < width; x++) { const g = out[x]; rgba[dst + x * 4] = g; rgba[dst + x * 4 + 1] = g; rgba[dst + x * 4 + 2] = g; rgba[dst + x * 4 + 3] = 255; } }
    else if (colourType === 4) { for (let x = 0; x < width; x++) { const g = out[x * 2]; rgba[dst + x * 4] = g; rgba[dst + x * 4 + 1] = g; rgba[dst + x * 4 + 2] = g; rgba[dst + x * 4 + 3] = out[x * 2 + 1]; } }
    else if (colourType === 3) {
      for (let x = 0; x < width; x++) {
        const idx = out[x];
        rgba[dst + x * 4] = plte[idx * 3]; rgba[dst + x * 4 + 1] = plte[idx * 3 + 1]; rgba[dst + x * 4 + 2] = plte[idx * 3 + 2];
        rgba[dst + x * 4 + 3] = (trns && idx < trns.length) ? trns[idx] : 255;
      }
    }
  }
  return { width, height, colourType, rgba };
}

// ---------- Filtering ----------
function paeth(a, b, c) {
  const p = a + b - c;
  const pa = Math.abs(p - a), pb = Math.abs(p - b), pc = Math.abs(p - c);
  return (pa <= pb && pa <= pc) ? a : (pb <= pc) ? b : c;
}
function filterRow(row, prev, bpp, filter) {
  const out = new Uint8Array(row.length);
  for (let i = 0; i < row.length; i++) {
    const a = i >= bpp ? row[i - bpp] : 0;
    const b = prev ? prev[i] : 0;
    const c = (i >= bpp && prev) ? prev[i - bpp] : 0;
    let pred = 0;
    if (filter === 1) pred = a;
    else if (filter === 2) pred = b;
    else if (filter === 3) pred = (a + b) >> 1;
    else if (filter === 4) pred = paeth(a, b, c);
    out[i] = (row[i] - pred) & 0xff;
  }
  return out;
}
function signedSum(bytes) {
  let s = 0;
  for (let i = 0; i < bytes.length; i++) { const v = bytes[i]; s += v > 127 ? 256 - v : v; }
  return s;
}
const zlibL1 = (b) => deflateSync(b, { level: 1, memLevel: 8 });
function filtered(samples, w, h, bpp, filter) {
  const stride = w * bpp;
  const out = new Uint8Array(h * (stride + 1));
  const prev = new Uint8Array(stride);
  let o = 0;
  for (let y = 0; y < h; y++) {
    const row = samples.subarray(y * stride, (y + 1) * stride);
    let f = filter;
    if (filter === 'minsum' || filter === 'brute') {
      let bestF = 0, bestS = Infinity;
      for (let cand = 0; cand <= 4; cand++) {
        const fr = filterRow(row, y === 0 ? null : prev, bpp, cand);
        const s = filter === 'minsum' ? signedSum(fr) : zlibL1(fr).length;
        if (s < bestS) { bestS = s; bestF = cand; }
      }
      f = bestF;
    }
    out[o++] = f;
    const fr = filterRow(row, y === 0 ? null : prev, bpp, f);
    out.set(fr, o); o += stride;
    prev.set(row);
  }
  return out;
}

// ---------- Forms ----------
function analyse(rgba) {
  const n = rgba.length / 4;
  const counts = new Map();
  let isGrey = true, allOpaque = true;
  for (let i = 0; i < n; i++) {
    const r = rgba[i * 4], g = rgba[i * 4 + 1], b = rgba[i * 4 + 2], a = rgba[i * 4 + 3];
    if (r !== g || g !== b) isGrey = false;
    if (a < 255) allOpaque = false;
    const key = (r << 24) | (g << 16) | (b << 8) | a;
    counts.set(key, (counts.get(key) || 0) + 1);
  }
  return { n, counts, isGrey, allOpaque, unique: counts.size };
}
function formsOf(rgba) {
  const a = analyse(rgba);
  const forms = [];
  if (a.unique <= 256) {
    const entries = [...a.counts.entries()].sort((x, y) => y[1] - x[1]);
    const plte = new Uint8Array(entries.length * 3);
    const trns = new Uint8Array(entries.length);
    let hasTrns = false;
    const index = new Map();
    entries.forEach(([key], i) => {
      index.set(key, i);
      plte[i * 3] = (key >>> 24) & 0xff; plte[i * 3 + 1] = (key >>> 16) & 0xff; plte[i * 3 + 2] = (key >>> 8) & 0xff;
      const al = key & 0xff; trns[i] = al; if (al < 255) hasTrns = true;
    });
    const samples = new Uint8Array(a.n);
    for (let i = 0; i < a.n; i++) {
      const key = (rgba[i * 4] << 24) | (rgba[i * 4 + 1] << 16) | (rgba[i * 4 + 2] << 8) | rgba[i * 4 + 3];
      samples[i] = index.get(key);
    }
    let trnsLen = hasTrns ? entries.length : 0;
    while (trnsLen > 0 && trns[trnsLen - 1] === 255) trnsLen--;
    forms.push({ colourType: 3, bpp: 1, samples, plte, trns: trnsLen > 0 ? trns.subarray(0, trnsLen) : null });
  }
  if (a.isGrey) {
    const samples = new Uint8Array(a.n);
    for (let i = 0; i < a.n; i++) samples[i] = rgba[i * 4];
    forms.push({ colourType: 0, bpp: 1, samples, plte: null, trns: null });
  }
  if (a.allOpaque) {
    const samples = new Uint8Array(a.n * 3);
    for (let i = 0; i < a.n; i++) { samples[i * 3] = rgba[i * 4]; samples[i * 3 + 1] = rgba[i * 4 + 1]; samples[i * 3 + 2] = rgba[i * 4 + 2]; }
    forms.push({ colourType: 2, bpp: 3, samples, plte: null, trns: null });
  }
  if (a.isGrey) {
    const samples = new Uint8Array(a.n * 2);
    for (let i = 0; i < a.n; i++) { samples[i * 2] = rgba[i * 4]; samples[i * 2 + 1] = rgba[i * 4 + 3]; }
    forms.push({ colourType: 4, bpp: 2, samples, plte: null, trns: null });
  }
  forms.push({ colourType: 6, bpp: 4, samples: rgba, plte: null, trns: null });
  return forms;
}
function chunkBytes(form) {
  let n = 0;
  if (form.plte) n += 12 + form.plte.length;
  if (form.trns) n += 12 + form.trns.length;
  return n;
}
function pngOfForm(form, zlibBytes, w, h) {
  const sig = new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]);
  const ihdr = new Uint8Array(13);
  const dv = new DataView(ihdr.buffer);
  dv.setUint32(0, w); dv.setUint32(4, h);
  ihdr[8] = 8; ihdr[9] = form.colourType; ihdr[10] = 0; ihdr[11] = 0; ihdr[12] = 0;
  const parts = [sig, chunk(new Uint8Array([73, 72, 68, 82]), ihdr)];
  if (form.plte) parts.push(chunk(new Uint8Array([80, 76, 84, 69]), form.plte));
  if (form.trns) parts.push(chunk(new Uint8Array([116, 82, 78, 83]), form.trns));
  parts.push(chunk(new Uint8Array([73, 68, 65, 84]), zlibBytes));
  parts.push(chunk(new Uint8Array([73, 69, 78, 68]), new Uint8Array(0)));
  let total = 0; for (const p of parts) total += p.length;
  const out = new Uint8Array(total);
  let o = 0; for (const p of parts) { out.set(p, o); o += p.length; }
  return out;
}

// ---------- DEFLATE: optimal-parse encoder ----------
const MAX_MATCH = 258;
const WINDOW_SIZE = 32768;
const HASH_BITS = 15;
const HASH_SIZE = 1 << HASH_BITS;
const HASH_MASK = HASH_SIZE - 1;
const LEN_TABLE = [
  [3, 0], [4, 0], [5, 0], [6, 0], [7, 0], [8, 0], [9, 0], [10, 0],
  [11, 1], [13, 1], [15, 1], [17, 1], [19, 2], [23, 2], [27, 2], [31, 2],
  [35, 3], [43, 3], [51, 3], [59, 3], [67, 4], [83, 4], [99, 4], [115, 4],
  [131, 5], [163, 5], [195, 5], [227, 5], [258, 0],
];
const LEN_BASE = LEN_TABLE.map(x => x[0]);
const LEN_EXTRA = LEN_TABLE.map(x => x[1]);
const LEN_SYM = new Uint8Array(259);
const LEN_EXTRA_VAL = new Uint8Array(259);
for (let sym = 0; sym < 29; sym++) {
  const base = LEN_BASE[sym], extra = LEN_EXTRA[sym];
  const top = sym === 28 ? 258 : LEN_BASE[sym + 1] - 1;
  for (let len = base; len <= top; len++) { LEN_SYM[len] = sym; LEN_EXTRA_VAL[len] = len - base; }
}
const DIST_TABLE = [
  [1, 0], [2, 0], [3, 0], [4, 0], [5, 1], [7, 1], [9, 2], [13, 2],
  [17, 3], [25, 3], [33, 4], [49, 4], [65, 5], [97, 5], [129, 6], [193, 6],
  [257, 7], [385, 7], [513, 8], [769, 8], [1025, 9], [1537, 9], [2049, 10], [3073, 10],
  [4097, 11], [6145, 11], [8193, 12], [12289, 12], [16385, 13], [24577, 13],
];
const DIST_BASE = DIST_TABLE.map(x => x[0]);
const DIST_EXTRA = DIST_TABLE.map(x => x[1]);
const DIST_SYM = new Uint16Array(WINDOW_SIZE + 1);
const DIST_EXTRA_VAL = new Uint16Array(WINDOW_SIZE + 1);
for (let sym = 0; sym < 30; sym++) {
  const base = DIST_BASE[sym], extra = DIST_EXTRA[sym];
  const top = sym === 29 ? 32768 : DIST_BASE[sym + 1] - 1;
  for (let d = base; d <= top; d++) { DIST_SYM[d] = sym; DIST_EXTRA_VAL[d] = d - base; }
}
const FIXED_LITLEN = new Uint8Array(288);
for (let i = 0; i < 144; i++) FIXED_LITLEN[i] = 8;
for (let i = 144; i < 256; i++) FIXED_LITLEN[i] = 9;
for (let i = 256; i < 280; i++) FIXED_LITLEN[i] = 7;
for (let i = 280; i < 288; i++) FIXED_LITLEN[i] = 8;
const FIXED_DIST = new Uint8Array(30).fill(5);

class BitWriter {
  constructor(capacity) {
    this.buf = new Uint8Array(capacity);
    this.pos = 0;
    this.bitBuf = 0;
    this.bitCnt = 0;
  }
  writeBits(value, len) {
    this.bitBuf |= (value & ((len === 32) ? 0xffffffff : ((1 << len) - 1))) << this.bitCnt;
    this.bitCnt += len;
    while (this.bitCnt >= 8) {
      this.buf[this.pos++] = this.bitBuf & 0xff;
      this.bitBuf >>>= 8;
      this.bitCnt -= 8;
    }
  }
  align() {
    if (this.bitCnt > 0) {
      this.buf[this.pos++] = this.bitBuf & 0xff;
      this.bitBuf = 0; this.bitCnt = 0;
    }
  }
  bytes() { return this.buf.subarray(0, this.pos); }
  bitLength() { return this.pos * 8 + this.bitCnt; }
  appendBits(other) {
    for (let i = 0; i < other.pos; i++) this.writeBits(other.buf[i], 8);
    if (other.bitCnt > 0) this.writeBits(other.bitBuf, other.bitCnt);
  }
}
function buildCodes(lengths) {
  const n = lengths.length;
  const blCount = new Uint16Array(16);
  for (let i = 0; i < n; i++) blCount[lengths[i]]++;
  blCount[0] = 0;
  const nextCode = new Uint16Array(16);
  let code = 0;
  for (let bits = 1; bits <= 15; bits++) {
    code = (code + blCount[bits - 1]) << 1;
    nextCode[bits] = code;
  }
  const codes = new Uint16Array(n);
  for (let i = 0; i < n; i++) {
    const len = lengths[i];
    if (len !== 0) { codes[i] = nextCode[len]; nextCode[len]++; }
  }
  return codes;
}
function reverseBits(code, len) {
  let r = 0;
  for (let i = 0; i < len; i++) { r = (r << 1) | (code & 1); code >>>= 1; }
  return r;
}
function huffmanLengths(freq, maxBits = 15) {
  const n = freq.length;
  const lens = new Uint8Array(n);
  const symbols = [];
  for (let i = 0; i < n; i++) if (freq[i] > 0) symbols.push(i);
  if (symbols.length === 0) return lens;
  if (symbols.length === 1) { lens[symbols[0]] = 1; return lens; }
  const heap = [];
  const push = (node) => { heap.push(node); let i = heap.length - 1; while (i > 0) { const p = (i - 1) >> 1; if (heap[p].f <= heap[i].f) break; [heap[p], heap[i]] = [heap[i], heap[p]]; i = p; } };
  const pop = () => {
    const top = heap[0], last = heap.pop();
    if (heap.length > 0) {
      heap[0] = last; let i = 0;
      for (;;) {
        const l = i * 2 + 1, r = l + 1; let m = i;
        if (l < heap.length && heap[l].f < heap[m].f) m = l;
        if (r < heap.length && heap[r].f < heap[m].f) m = r;
        if (m === i) break; [heap[m], heap[i]] = [heap[i], heap[m]]; i = m;
      }
    }
    return top;
  };
  for (const s of symbols) push({ f: freq[s], sym: s, left: null, right: null });
  while (heap.length > 1) {
    const a = pop(), b = pop();
    push({ f: a.f + b.f, sym: -1, left: a, right: b });
  }
  const root = pop();
  let maxLen = 0;
  const walk = (node, depth) => {
    if (node.sym >= 0) { lens[node.sym] = depth; if (depth > maxLen) maxLen = depth; return; }
    walk(node.left, depth + 1); walk(node.right, depth + 1);
  };
  walk(root, 0);
  if (maxLen > maxBits) return null;
  return lens;
}
function sameRuns(d) {
  const n = d.length;
  const same = new Uint32Array(n + 1);
  same[n] = 0;
  for (let i = n - 1; i >= 0; i--) same[i] = (d[i] === d[i + 1]) ? same[i + 1] + 1 : 1;
  return same;
}
function hash3(d, pos) {
  return ((d[pos] << 10) ^ (d[pos + 1] << 5) ^ d[pos + 2]) & HASH_MASK;
}
function insertHash(d, pos, head, prev) {
  if (pos + 2 >= d.length) return;
  const h = hash3(d, pos);
  prev[pos] = head[h];
  head[h] = pos;
}
function longestMatch(d, pos, end, head, prev, maxChain, goodLen, same, sublenBuf) {
  const maxLen = Math.min(MAX_MATCH, end - pos);
  const sublen = sublenBuf;
  sublen.fill(32769);
  if (maxLen < 3) return { len: 0, dist: 0, sublen };
  const h = hash3(d, pos);
  let bestLen = 0, bestDist = 0;
  let cand = head[h];
  let chain = 0;
  const limit = Math.max(0, pos - WINDOW_SIZE);
  while (cand >= limit && cand !== -1 && chain < maxChain) {
    chain++;
    const dist = pos - cand;
    if (dist > WINDOW_SIZE) break;
    if (d[cand] === d[pos]) {
      let len = Math.min(same[cand], same[pos], maxLen);
      while (len < maxLen && d[cand + len] === d[pos + len]) len++;
      if (len > bestLen) { bestLen = len; bestDist = dist; }
      for (let k = len; k >= 3; k--) {
        if (sublen[k] <= dist) break;
        sublen[k] = dist;
      }
      if (len === maxLen) break;
      if (len >= goodLen) {
        if (goodLen < MAX_MATCH) break;
      }
    }
    cand = prev[cand];
  }
  return { len: bestLen, dist: bestDist, sublen };
}
function optimalParse(d, litCost, distCost, opts) {
  const { start, end, maxChain, goodLen, same } = opts;
  const n = d.length;
  const m = end - start;
  const head = opts.head;
  const prev = opts.prev;
  head.fill(-1);
  const sublenBuf = new Uint16Array(259);
  const lenCostByLen = new Float64Array(259);
  for (let k = 3; k <= 258; k++) {
    const sym = LEN_SYM[k];
    lenCostByLen[k] = litCost[257 + sym] + LEN_EXTRA[sym];
  }
  const distCostByDist = new Float64Array(WINDOW_SIZE + 1);
  for (let dd = 1; dd <= WINDOW_SIZE; dd++) {
    const sym = DIST_SYM[dd];
    distCostByDist[dd] = distCost[sym] + DIST_EXTRA[sym];
  }
  const cost = new Float64Array(m + 1).fill(Infinity);
  const choiceLen = new Int32Array(m + 1);
  const choiceDist = new Int32Array(m + 1);
  cost[0] = 0;
  let bestEnd = Infinity;
  const warmStart = Math.max(0, start - WINDOW_SIZE);
  for (let p = warmStart; p < start; p++) insertHash(d, p, head, prev);
  let i = 0;
  while (i < m) {
    const pos = start + i;
    const c = cost[i];
    if (c !== Infinity && c < bestEnd) {
      const { len, sublen } = longestMatch(d, pos, end, head, prev, maxChain, goodLen, same, sublenBuf);
      const lc = c + litCost[d[pos]];
      if (lc < cost[i + 1]) { cost[i + 1] = lc; choiceLen[i + 1] = 1; choiceDist[i + 1] = 0; }
      for (let k = 3; k <= len; k++) {
        const dist = sublen[k];
        if (dist > WINDOW_SIZE || dist < 1) continue;
        const tc = c + lenCostByLen[k] + distCostByDist[dist];
        if (tc < cost[i + k]) { cost[i + k] = tc; choiceLen[i + k] = k; choiceDist[i + k] = dist; }
      }
      if (cost[m] < bestEnd) bestEnd = cost[m];
      if (same[pos] >= 258 && pos > 0 && d[pos - 1] === d[pos] && pos + 258 <= end) {
        const tc = c + lenCostByLen[258] + distCostByDist[1];
        if (tc < cost[i + 258]) { cost[i + 258] = tc; choiceLen[i + 258] = 258; choiceDist[i + 258] = 1; }
        if (cost[m] < bestEnd) bestEnd = cost[m];
        for (let p = pos; p < pos + 258; p++) insertHash(d, p, head, prev);
        i += 258;
        continue;
      }
    }
    insertHash(d, pos, head, prev);
    i++;
  }
  const tokens = [];
  let j = m;
  while (j > 0) {
    const l = choiceLen[j] || 1;
    const dist = choiceDist[j] || 0;
    if (l === 1 && dist === 0) tokens.push({ lit: d[start + j - 1] });
    else tokens.push({ len: l, dist });
    j -= l;
  }
  tokens.reverse();
  return { tokens, cost: cost[m] };
}
function lengthsFromTokens(tokens) {
  const litFreq = new Uint32Array(288);
  const distFreq = new Uint32Array(30);
  for (const t of tokens) {
    if (t.lit !== undefined) litFreq[t.lit]++;
    else {
      litFreq[257 + LEN_SYM[t.len]]++;
      distFreq[DIST_SYM[t.dist]]++;
    }
  }
  litFreq[256] = 1;
  const litLens = huffmanLengths(litFreq);
  const distLens = huffmanLengths(distFreq);
  if (litLens === null || distLens === null) return null;
  return { litLens, distLens };
}
function writeToken(bw, t, litCodes, litLens, distCodes, distLens) {
  if (t.lit !== undefined) {
    bw.writeBits(reverseBits(litCodes[t.lit], litLens[t.lit]), litLens[t.lit]);
  } else {
    const lsym = LEN_SYM[t.len];
    const lcode = 257 + lsym;
    bw.writeBits(reverseBits(litCodes[lcode], litLens[lcode]), litLens[lcode]);
    const le = LEN_EXTRA[lsym];
    if (le > 0) bw.writeBits(LEN_EXTRA_VAL[t.len], le);
    const dsym = DIST_SYM[t.dist];
    bw.writeBits(reverseBits(distCodes[dsym], distLens[dsym]), distLens[dsym]);
    const de = DIST_EXTRA[dsym];
    if (de > 0) bw.writeBits(DIST_EXTRA_VAL[t.dist], de);
  }
}
function emitFixedBlock(bw, tokens, isLast) {
  bw.writeBits(isLast ? 1 : 0, 1);
  bw.writeBits(1, 2);
  const litCodes = buildCodes(FIXED_LITLEN);
  const distCodes = buildCodes(FIXED_DIST);
  for (const t of tokens) writeToken(bw, t, litCodes, FIXED_LITLEN, distCodes, FIXED_DIST);
  bw.writeBits(reverseBits(litCodes[256], FIXED_LITLEN[256]), FIXED_LITLEN[256]);
}
const CL_ORDER = [16, 17, 18, 0, 8, 7, 9, 6, 10, 5, 11, 4, 12, 3, 13, 2, 14, 1, 15];
function clCodeLengths(freq) {
  const opt = huffmanLengths(freq, 7);
  if (opt !== null) return opt;
  const symbols = [];
  for (let i = 0; i < freq.length; i++) if (freq[i] > 0) symbols.push(i);
  if (symbols.length === 0) return new Uint8Array(freq.length);
  if (symbols.length === 1) { const l = new Uint8Array(freq.length); l[symbols[0]] = 1; return l; }
  symbols.sort((a, b) => freq[b] - freq[a]);
  const k = symbols.length;
  const L = Math.floor(Math.log2(k));
  const nLong = 2 * (k - (1 << L));
  const lens = new Uint8Array(freq.length);
  for (let i = 0; i < k; i++) lens[symbols[i]] = (i < k - nLong) ? L : L + 1;
  return lens;
}
function rleEncode(seq) {
  const freq = new Uint32Array(19);
  const pairs = [];
  let idx = 0;
  while (idx < seq.length) {
    const v = seq[idx];
    let run = 1;
    while (idx + run < seq.length && seq[idx + run] === v) run++;
    if (v === 0) {
      let rest = run;
      while (rest >= 11) { const take = Math.min(rest, 138); pairs.push([18, take - 11]); freq[18]++; rest -= take; }
      if (rest >= 3) { pairs.push([17, rest - 3]); freq[17]++; rest = 0; }
      while (rest > 0) { pairs.push([0, 0]); freq[0]++; rest--; }
    } else {
      pairs.push([v, 0]); freq[v]++;
      let rest = run - 1;
      while (rest >= 3) { const take = Math.min(rest, 6); pairs.push([16, take - 3]); freq[16]++; rest -= take; }
      while (rest > 0) { pairs.push([v, 0]); freq[v]++; rest--; }
    }
    idx += run;
  }
  return { pairs, freq };
}
function emitDynamicBlock(bw, tokens, litLens, distLens, isLast) {
  bw.writeBits(isLast ? 1 : 0, 1);
  bw.writeBits(2, 2);
  let hlit = 288; while (hlit > 257 && litLens[hlit - 1] === 0) hlit--;
  let hdist = 30; while (hdist > 1 && distLens[hdist - 1] === 0) hdist--;
  bw.writeBits(hlit - 257, 5);
  bw.writeBits(hdist - 1, 5);
  const seq = [];
  for (let i = 0; i < hlit; i++) seq.push(litLens[i]);
  for (let i = 0; i < hdist; i++) seq.push(distLens[i]);
  const { pairs, freq } = rleEncode(seq);
  const clLens = clCodeLengths(freq);
  if (clLens === null) return false;
  let hclen = 19;
  while (hclen > 4 && clLens[CL_ORDER[hclen - 1]] === 0) hclen--;
  bw.writeBits(hclen - 4, 4);
  for (let i = 0; i < hclen; i++) bw.writeBits(clLens[CL_ORDER[i]], 3);
  const clCodes = buildCodes(clLens);
  for (const [sym, extra] of pairs) {
    bw.writeBits(reverseBits(clCodes[sym], clLens[sym]), clLens[sym]);
    if (sym === 16) bw.writeBits(extra, 2);
    else if (sym === 17) bw.writeBits(extra, 3);
    else if (sym === 18) bw.writeBits(extra, 7);
  }
  const litCodes = buildCodes(litLens);
  const distCodes = buildCodes(distLens);
  for (const t of tokens) writeToken(bw, t, litCodes, litLens, distCodes, distLens);
  bw.writeBits(reverseBits(litCodes[256], litLens[256]), litLens[256]);
  return true;
}

// ---------- Pipeline ----------
function adler32(bytes) {
  let a = 1, b = 0;
  for (let i = 0; i < bytes.length;) { const e = Math.min(bytes.length, i + 5552); for (; i < e; i++) { a += bytes[i]; b += a; } a %= 65521; b %= 65521; }
  return ((b << 16) | a) >>> 0;
}
function wrapZlib(body, data) {
  const out = new Uint8Array(2 + body.length + 4);
  out[0] = 0x78; out[1] = 0xda; out.set(body, 2);
  new DataView(out.buffer).setUint32(2 + body.length, adler32(data));
  return out;
}
// Compress one filtered stream. Returns the zlib bytes (smallest of zlib level 9
// and the per-block optimal-parse DEFLATE). state.dpBudget is a shared byte
// budget for the optimal-parse work across the whole set.
function compressStream(data, rowStride, state) {
  const n = data.length;
  const zlibBest = deflateSync(data, { level: 9, memLevel: 8 });
  let best = zlibBest;
  if (state.dpBudget >= n) {
    state.dpBudget -= n;
    const same = sameRuns(data);
    const head = new Int32Array(HASH_SIZE).fill(-1);
    const prev = new Int32Array(n).fill(-1);
    const nBlocks = 8;
    const rows = Math.round(n / rowStride);
    const rowsPerBlock = Math.max(1, Math.floor(rows / nBlocks));
    const bounds = [0];
    for (let b = 1; b < nBlocks; b++) {
      const r = Math.min(rows, b * rowsPerBlock);
      bounds.push(r * rowStride);
    }
    bounds.push(n);
    const ub = [...new Set(bounds)].sort((a, b) => a - b);
    const bw = new BitWriter(n + 65536);
    for (let i = 1; i < ub.length; i++) {
      const start = ub[i - 1], end = ub[i];
      const isLast = i === ub.length - 1;
      const { tokens } = optimalParse(data, FIXED_LITLEN, FIXED_DIST, { start, end, maxChain: 128, goodLen: 64, same, head, prev });
      const ll = lengthsFromTokens(tokens);
      const dyn = new BitWriter((end - start) + 65536);
      let dynOk = false;
      if (ll !== null) dynOk = emitDynamicBlock(dyn, tokens, ll.litLens, ll.distLens, isLast);
      const fix = new BitWriter((end - start) + 65536);
      emitFixedBlock(fix, tokens, isLast);
      const dB = dynOk ? dyn.bitLength() : Infinity;
      const fB = fix.bitLength();
      if (dB <= fB) bw.appendBits(dyn); else bw.appendBits(fix);
    }
    bw.align();
    const out = wrapZlib(bw.bytes(), data);
    // Safety: only use the custom stream if it inflates back exactly.
    let ok = false;
    try {
      const dec = inflateSync(out);
      ok = dec.length === data.length && dec.equals(data);
    } catch (e) { ok = false; }
    if (ok && out.length < best.length) best = out;
  }
  return best;
}
function processImage(id, state) {
  const img = decodePng(new Uint8Array(readFileSync(`/input/${id}/image.png`)));
  const { width, height, rgba } = img;
  const forms = formsOf(rgba);
  const cands = [];
  for (const form of forms) {
    for (const filter of [0, 1, 2, 3, 4, 'minsum', 'brute']) {
      const data = filtered(form.samples, width, height, form.bpp, filter);
      const z1 = deflateSync(data, { level: 1, memLevel: 8 }).length;
      cands.push({ form, data, z1 });
    }
  }
  cands.sort((a, b) => a.z1 - b.z1);
  let bestForm = null, bestData = null, bestScore = Infinity;
  for (const c of cands.slice(0, 6)) {
    const z9 = deflateSync(c.data, { level: 9, memLevel: 8 }).length;
    if (z9 < bestScore) { bestScore = z9; bestForm = c.form; bestData = c.data; }
  }
  const rowStride = width * bestForm.bpp + 1;
  const z = compressStream(bestData, rowStride, state);
  const png = pngOfForm(bestForm, z, width, height);
  mkdirSync(`/output/${id}`, { recursive: true });
  writeFileSync(`/output/${id}/image.png`, png);
}

// Small (flat/grey) instances first so the shared optimal-parse budget covers
// them, then the larger (rich/alpha) ones. The set always holds two of each
// theme in the fixed order flat, rich, alpha, grey, so this order is stable.
const ORDER = ['i001', 'i008', 'i004', 'i005', 'i002', 'i007', 'i003', 'i006'];
const state = { dpBudget: 18 * 1024 * 1024 };
for (const id of ORDER) processImage(id, state);
