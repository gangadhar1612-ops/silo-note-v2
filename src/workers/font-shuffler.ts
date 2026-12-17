/**
 * Binary SFNT (TrueType) cmap parser and CSPRNG glyph shuffler.
 * Produces ephemeral font buffers where ASCII alphanumerics (0-9, A-Z, a-z)
 * are bijectively permuted with zero fixed points (Sattolo's algorithm),
 * while preserving exact tabular monospace advance widths and stripping GSUB/DSIG.
 */

interface SfntTable {
  tag: string;
  data: Uint8Array;
}

const ALPHANUM_CODEPOINTS: number[] = (() => {
  const cps: number[] = [];
  for (let c = 0x30; c <= 0x39; c++) cps.push(c); // 0-9
  for (let c = 0x41; c <= 0x5a; c++) cps.push(c); // A-Z
  for (let c = 0x61; c <= 0x7a; c++) cps.push(c); // a-z
  return cps;
})();

function readUint16(view: DataView, offset: number): number {
  return view.getUint16(offset, false);
}

function readUint32(view: DataView, offset: number): number {
  return view.getUint32(offset, false);
}

function readInt16(view: DataView, offset: number): number {
  return view.getInt16(offset, false);
}

function randomInt(maxExclusive: number): number {
  const buf = new Uint32Array(1);
  const limit = Math.floor(0x100000000 / maxExclusive) * maxExclusive;
  while (true) {
    crypto.getRandomValues(buf);
    if (buf[0] < limit) {
      return buf[0] % maxExclusive;
    }
  }
}

/**
 * Sattolo's algorithm: produces a uniformly random single-cycle permutation
 * (guaranteed derangement: no element maps to itself).
 */
function sattoloShuffle<T>(arr: T[]): T[] {
  const out = arr.slice();
  for (let i = out.length - 1; i > 0; i--) {
    const j = randomInt(i); // strictly < i => zero fixed points
    const tmp = out[i];
    out[i] = out[j];
    out[j] = tmp;
  }
  return out;
}

function parseCmapMapping(cmapBytes: Uint8Array): Map<number, number> {
  const view = new DataView(cmapBytes.buffer, cmapBytes.byteOffset, cmapBytes.byteLength);
  const numSubtables = readUint16(view, 2);

  let format12Offset = -1;
  let format4Offset = -1;

  for (let i = 0; i < numSubtables; i++) {
    const recOff = 4 + i * 8;
    const platformId = readUint16(view, recOff);
    const encodingId = readUint16(view, recOff + 2);
    const subOffset = readUint32(view, recOff + 4);
    const format = readUint16(view, subOffset);

    if (format === 12 && (platformId === 3 || platformId === 0)) {
      format12Offset = subOffset;
    } else if (format === 4 && ((platformId === 3 && encodingId === 1) || (platformId === 0 && encodingId === 3))) {
      if (format4Offset === -1) format4Offset = subOffset;
    }
  }

  const map = new Map<number, number>();

  if (format12Offset !== -1) {
    const numGroups = readUint32(view, format12Offset + 12);
    for (let i = 0; i < numGroups; i++) {
      const grpOff = format12Offset + 16 + i * 12;
      const startCode = readUint32(view, grpOff);
      const endCode = readUint32(view, grpOff + 4);
      const startGlyph = readUint32(view, grpOff + 8);
      for (let cp = startCode; cp <= endCode; cp++) {
        map.set(cp, startGlyph + (cp - startCode));
      }
    }
    return map;
  }

  if (format4Offset !== -1) {
    const segCountX2 = readUint16(view, format4Offset + 6);
    const segCount = segCountX2 >> 1;
    const endCodesOff = format4Offset + 14;
    const startCodesOff = endCodesOff + segCountX2 + 2;
    const idDeltaOff = startCodesOff + segCountX2;
    const idRangeOffsetOff = idDeltaOff + segCountX2;

    for (let s = 0; s < segCount; s++) {
      const endCode = readUint16(view, endCodesOff + s * 2);
      const startCode = readUint16(view, startCodesOff + s * 2);
      if (startCode === 0xffff && endCode === 0xffff) continue;
      const idDelta = readInt16(view, idDeltaOff + s * 2);
      const idRangeOffset = readUint16(view, idRangeOffsetOff + s * 2);

      for (let cp = startCode; cp <= endCode; cp++) {
        let gid = 0;
        if (idRangeOffset === 0) {
          gid = (cp + idDelta) & 0xffff;
        } else {
          const offsetPtr = idRangeOffsetOff + s * 2 + idRangeOffset + (cp - startCode) * 2;
          gid = readUint16(view, offsetPtr);
          if (gid !== 0) {
            gid = (gid + idDelta) & 0xffff;
          }
        }
        if (gid !== 0) {
          map.set(cp, gid);
        }
      }
    }
  }

  return map;
}

function buildFormat4Subtable(bmpEntries: Array<[number, number]>): Uint8Array {
  // Group contiguous runs where cp === prevCp + 1 AND gid === prevGid + 1
  const segments: Array<{ start: number; end: number; delta: number }> = [];
  for (const [cp, gid] of bmpEntries) {
    if (cp >= 0xffff || gid === 0) continue;
    const delta = (gid - cp) & 0xffff;
    const last = segments[segments.length - 1];
    if (last && cp === last.end + 1 && delta === last.delta) {
      last.end = cp;
    } else {
      segments.push({ start: cp, end: cp, delta });
    }
  }
  // Mandatory sentinel segment
  segments.push({ start: 0xffff, end: 0xffff, delta: 1 });

  const segCount = segments.length;
  const segCountX2 = segCount * 2;
  let searchRange = 2;
  let entrySelector = 0;
  while (searchRange * 2 <= segCountX2) {
    searchRange *= 2;
    entrySelector++;
  }
  const rangeShift = segCountX2 - searchRange;

  const length = 14 + segCount * 8 + 2; // no glyphIdArray needed since all idRangeOffset=0
  const buf = new Uint8Array(length);
  const view = new DataView(buf.buffer);

  view.setUint16(0, 4, false); // format 4
  view.setUint16(2, length, false);
  view.setUint16(4, 0, false); // language
  view.setUint16(6, segCountX2, false);
  view.setUint16(8, searchRange, false);
  view.setUint16(10, entrySelector, false);
  view.setUint16(12, rangeShift, false);

  const endCodesOff = 14;
  const startCodesOff = endCodesOff + segCountX2 + 2; // +2 reservedPad
  const idDeltaOff = startCodesOff + segCountX2;
  const idRangeOffsetOff = idDeltaOff + segCountX2;

  view.setUint16(endCodesOff + segCountX2, 0, false); // reservedPad = 0

  for (let i = 0; i < segCount; i++) {
    const seg = segments[i];
    view.setUint16(endCodesOff + i * 2, seg.end, false);
    view.setUint16(startCodesOff + i * 2, seg.start, false);
    view.setUint16(idDeltaOff + i * 2, seg.delta, false);
    view.setUint16(idRangeOffsetOff + i * 2, 0, false);
  }

  return buf;
}

function buildFormat12Subtable(allEntries: Array<[number, number]>): Uint8Array {
  const groups: Array<{ start: number; end: number; startGlyph: number }> = [];
  for (const [cp, gid] of allEntries) {
    if (gid === 0) continue;
    const last = groups[groups.length - 1];
    if (last && cp === last.end + 1 && gid === last.startGlyph + (cp - last.start)) {
      last.end = cp;
    } else {
      groups.push({ start: cp, end: cp, startGlyph: gid });
    }
  }

  const length = 16 + groups.length * 12;
  const buf = new Uint8Array(length);
  const view = new DataView(buf.buffer);
  view.setUint16(0, 12, false); // format
  view.setUint16(2, 0, false); // reserved
  view.setUint32(4, length, false);
  view.setUint32(8, 0, false); // language
  view.setUint32(12, groups.length, false);

  for (let i = 0; i < groups.length; i++) {
    const off = 16 + i * 12;
    view.setUint32(off, groups[i].start, false);
    view.setUint32(off + 4, groups[i].end, false);
    view.setUint32(off + 8, groups[i].startGlyph, false);
  }

  return buf;
}

function buildCmapTable(mapping: Map<number, number>): Uint8Array {
  const sorted = Array.from(mapping.entries()).sort((a, b) => a[0] - b[0]);
  const bmp = sorted.filter(([cp]) => cp <= 0xfffe);
  const fmt4 = buildFormat4Subtable(bmp);
  const fmt12 = buildFormat12Subtable(sorted);

  // 4 encoding records:
  // (0,3) -> fmt4, (0,4) -> fmt12, (3,1) -> fmt4, (3,10) -> fmt12
  const headerSize = 4 + 4 * 8;
  const fmt4Off = headerSize;
  const fmt12Off = fmt4Off + fmt4.length;
  const totalLen = fmt12Off + fmt12.length;

  const out = new Uint8Array(totalLen);
  const view = new DataView(out.buffer);
  view.setUint16(0, 0, false); // version
  view.setUint16(2, 4, false); // numTables

  const records: Array<[number, number, number]> = [
    [0, 3, fmt4Off],
    [0, 4, fmt12Off],
    [3, 1, fmt4Off],
    [3, 10, fmt12Off],
  ];

  for (let i = 0; i < records.length; i++) {
    const off = 4 + i * 8;
    view.setUint16(off, records[i][0], false);
    view.setUint16(off + 2, records[i][1], false);
    view.setUint32(off + 4, records[i][2], false);
  }

  out.set(fmt4, fmt4Off);
  out.set(fmt12, fmt12Off);
  return out;
}

function computeTableChecksum(bytes: Uint8Array): number {
  const paddedLen = (bytes.length + 3) & ~3;
  let sum = 0;
  for (let i = 0; i < paddedLen; i += 4) {
    const b0 = bytes[i] ?? 0;
    const b1 = bytes[i + 1] ?? 0;
    const b2 = bytes[i + 2] ?? 0;
    const b3 = bytes[i + 3] ?? 0;
    const word = ((b0 << 24) | (b1 << 16) | (b2 << 8) | b3) >>> 0;
    sum = (sum + word) >>> 0;
  }
  return sum;
}

function assembleSfnt(tables: SfntTable[]): ArrayBuffer {
  // Sort tables alphabetically by tag (OpenType spec requirement)
  const sorted = tables.slice().sort((a, b) => (a.tag < b.tag ? -1 : a.tag > b.tag ? 1 : 0));
  const numTables = sorted.length;

  let maxPow2 = 1;
  let entrySelector = 0;
  while (maxPow2 * 2 <= numTables) {
    maxPow2 *= 2;
    entrySelector++;
  }
  const searchRange = maxPow2 * 16;
  const rangeShift = numTables * 16 - searchRange;

  const headerSize = 12 + numTables * 16;
  let totalSize = headerSize;
  const offsets: number[] = [];

  for (const t of sorted) {
    offsets.push(totalSize);
    totalSize += (t.data.length + 3) & ~3;
  }

  const out = new Uint8Array(totalSize);
  const view = new DataView(out.buffer);
  view.setUint32(0, 0x00010000, false); // TrueType sfntVersion
  view.setUint16(4, numTables, false);
  view.setUint16(6, searchRange, false);
  view.setUint16(8, entrySelector, false);
  view.setUint16(10, rangeShift, false);

  let headOffset = -1;

  for (let i = 0; i < numTables; i++) {
    const t = sorted[i];
    const dataCopy = new Uint8Array(t.data);
    if (t.tag === 'head') {
      headOffset = offsets[i];
      // Zero checkSumAdjustment before computing table and font checksums
      const headView = new DataView(dataCopy.buffer);
      headView.setUint32(8, 0, false);
    }

    out.set(dataCopy, offsets[i]);

    const recOff = 12 + i * 16;
    for (let c = 0; c < 4; c++) {
      out[recOff + c] = t.tag.charCodeAt(c);
    }
    view.setUint32(recOff + 4, computeTableChecksum(dataCopy), false);
    view.setUint32(recOff + 8, offsets[i], false);
    view.setUint32(recOff + 12, t.data.length, false);
  }

  if (headOffset !== -1) {
    const wholeChecksum = computeTableChecksum(out);
    const checkSumAdjustment = (0xb1b0afba - wholeChecksum) >>> 0;
    view.setUint32(headOffset + 8, checkSumAdjustment, false);
  }

  return out.buffer;
}

/**
 * Generates an obfuscated SFNT TrueType buffer from a base TTF buffer.
 * Every ASCII alphanumeric (0-9, A-Z, a-z) is mapped to a different alphanumeric
 * glyph via Sattolo's CSPRNG permutation, preserving exact monospace advance widths.
 */
export function shuffleFontCmap(baseFontBuffer: ArrayBuffer): ArrayBuffer {
  const srcBytes = new Uint8Array(baseFontBuffer);
  const srcView = new DataView(baseFontBuffer);
  const numTables = readUint16(srcView, 4);

  const tables: SfntTable[] = [];
  let cmapBytes: Uint8Array | null = null;

  for (let i = 0; i < numTables; i++) {
    const recOff = 12 + i * 16;
    const tag = String.fromCharCode(
      srcBytes[recOff],
      srcBytes[recOff + 1],
      srcBytes[recOff + 2],
      srcBytes[recOff + 3],
    );
    const offset = readUint32(srcView, recOff + 8);
    const length = readUint32(srcView, recOff + 12);

    // Strip DSIG (invalidated by cmap edit) and GSUB (prevents ligatures like fi/fl/-> from leaking letters)
    if (tag === 'DSIG' || tag === 'GSUB') continue;

    const slice = srcBytes.subarray(offset, offset + length);
    if (tag === 'cmap') {
      cmapBytes = slice;
    } else {
      tables.push({ tag, data: slice });
    }
  }

  if (!cmapBytes) {
    throw new Error('Base font does not contain a cmap table');
  }

  const mapping = parseCmapMapping(cmapBytes);
  const originalGlyphs = ALPHANUM_CODEPOINTS.map((cp) => mapping.get(cp) ?? 0);
  const validIndices = originalGlyphs
    .map((gid, idx) => (gid !== 0 ? idx : -1))
    .filter((idx) => idx !== -1);

  const glyphPool = validIndices.map((idx) => originalGlyphs[idx]);
  const shuffledPool = sattoloShuffle(glyphPool);

  validIndices.forEach((origIdx, poolPos) => {
    mapping.set(ALPHANUM_CODEPOINTS[origIdx], shuffledPool[poolPos]);
  });

  const newCmap = buildCmapTable(mapping);
  tables.push({ tag: 'cmap', data: newCmap });

  return assembleSfnt(tables);
}
