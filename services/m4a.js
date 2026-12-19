// ============================================================
// services/m4a.js — pure-JS MP4/M4A metadata writer (no native deps)
//
// Embeds title / artist / album / cover art into an .m4a file by writing an
// iTunes-style `moov/udta/meta/ilst` atom. Works for both:
//   - regular MP4 (moov offsets in stco/co64 are shifted when needed)
//   - fragmented MP4 (what YouTube DASH audio usually is)
// Throws on anything unexpected so callers can keep the untagged file.
// ============================================================

const B64 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
const B64_LOOKUP = (() => {
  const t = new Uint8Array(256).fill(255);
  for (let i = 0; i < B64.length; i++) t[B64.charCodeAt(i)] = i;
  return t;
})();

export function base64ToBytes(b64) {
  const clean = b64.replace(/[^A-Za-z0-9+/]/g, '');
  const outLen = Math.floor((clean.length * 3) / 4);
  const out = new Uint8Array(outLen);
  let o = 0;
  for (let i = 0; i < clean.length; i += 4) {
    const a = B64_LOOKUP[clean.charCodeAt(i)];
    const b = B64_LOOKUP[clean.charCodeAt(i + 1)];
    const c = i + 2 < clean.length ? B64_LOOKUP[clean.charCodeAt(i + 2)] : 0;
    const d = i + 3 < clean.length ? B64_LOOKUP[clean.charCodeAt(i + 3)] : 0;
    if (o < outLen) out[o++] = (a << 2) | (b >> 4);
    if (o < outLen) out[o++] = ((b & 15) << 4) | (c >> 2);
    if (o < outLen) out[o++] = ((c & 3) << 6) | d;
  }
  return out;
}

export function bytesToBase64(bytes) {
  const parts = [];
  const CHUNK = 3 * 16384;
  for (let start = 0; start < bytes.length; start += CHUNK) {
    const end = Math.min(start + CHUNK, bytes.length);
    let s = '';
    let i = start;
    for (; i + 2 < end; i += 3) {
      const n = (bytes[i] << 16) | (bytes[i + 1] << 8) | bytes[i + 2];
      s += B64[(n >> 18) & 63] + B64[(n >> 12) & 63] + B64[(n >> 6) & 63] + B64[n & 63];
    }
    if (i < end) {
      const rem = end - i;
      const n = (bytes[i] << 16) | ((rem > 1 ? bytes[i + 1] : 0) << 8);
      s += B64[(n >> 18) & 63] + B64[(n >> 12) & 63];
      s += rem > 1 ? B64[(n >> 6) & 63] : '=';
      s += '=';
    }
    parts.push(s);
  }
  return parts.join('');
}

// ---------- tiny byte helpers ----------

const enc = (str) => {
  // UTF-8 encode without relying on TextEncoder (not guaranteed everywhere).
  const out = [];
  for (let i = 0; i < str.length; i++) {
    let c = str.charCodeAt(i);
    if (c >= 0xd800 && c < 0xdc00 && i + 1 < str.length) {
      const lo = str.charCodeAt(i + 1);
      if (lo >= 0xdc00 && lo < 0xe000) {
        c = 0x10000 + ((c - 0xd800) << 10) + (lo - 0xdc00);
        i++;
      }
    }
    if (c < 0x80) out.push(c);
    else if (c < 0x800) out.push(0xc0 | (c >> 6), 0x80 | (c & 63));
    else if (c < 0x10000) out.push(0xe0 | (c >> 12), 0x80 | ((c >> 6) & 63), 0x80 | (c & 63));
    else
      out.push(
        0xf0 | (c >> 18),
        0x80 | ((c >> 12) & 63),
        0x80 | ((c >> 6) & 63),
        0x80 | (c & 63)
      );
  }
  return Uint8Array.from(out);
};

const u32 = (n) => Uint8Array.of((n >>> 24) & 255, (n >>> 16) & 255, (n >>> 8) & 255, n & 255);
const fourcc = (s) => Uint8Array.from([...s].map((ch) => ch.charCodeAt(0) & 255));

function concat(...arrays) {
  const total = arrays.reduce((n, a) => n + a.length, 0);
  const out = new Uint8Array(total);
  let o = 0;
  for (const a of arrays) {
    out.set(a, o);
    o += a.length;
  }
  return out;
}

function box(type, ...payload) {
  const body = concat(...payload);
  return concat(u32(body.length + 8), fourcc(type), body);
}

function readU32(bytes, pos) {
  return ((bytes[pos] << 24) | (bytes[pos + 1] << 16) | (bytes[pos + 2] << 8) | bytes[pos + 3]) >>> 0;
}

function typeAt(bytes, pos) {
  return String.fromCharCode(bytes[pos], bytes[pos + 1], bytes[pos + 2], bytes[pos + 3]);
}

/** Parse the child boxes found in bytes[start, end). */
function parseBoxes(bytes, start, end) {
  const boxes = [];
  let pos = start;
  while (pos + 8 <= end) {
    let size = readU32(bytes, pos);
    const type = typeAt(bytes, pos + 4);
    let header = 8;
    if (size === 1) {
      if (pos + 16 > end) throw new Error('Truncated 64-bit box');
      const hi = readU32(bytes, pos + 8);
      const lo = readU32(bytes, pos + 12);
      if (hi !== 0) throw new Error('Box too large');
      size = lo;
      header = 16;
    } else if (size === 0) {
      size = end - pos; // extends to end of file
    }
    if (size < header || pos + size > end) throw new Error(`Invalid box "${type}" size`);
    boxes.push({ type, start: pos, size, header, end: pos + size });
    pos += size;
  }
  return boxes;
}

// ---------- ilst construction ----------

function dataBox(flags, payload) {
  return box('data', u32(flags), u32(0), payload);
}

const textItem = (type, value) => box(type, dataBox(1, enc(value)));

function sniffImage(bytes) {
  if (bytes.length > 3 && bytes[0] === 0xff && bytes[1] === 0xd8) return 13; // JPEG
  if (bytes.length > 8 && bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e) return 14; // PNG
  return null;
}

function buildMeta({ title, artist, album, albumArtist, coverBytes }) {
  const items = [];
  if (title) items.push(textItem('\u00a9nam', title));
  if (artist) items.push(textItem('\u00a9ART', artist));
  if (album) items.push(textItem('\u00a9alb', album));
  if (albumArtist) items.push(textItem('aART', albumArtist));
  if (coverBytes?.length) {
    const flag = sniffImage(coverBytes);
    if (flag) items.push(box('covr', dataBox(flag, coverBytes)));
  }
  if (!items.length) return null;

  const hdlr = box(
    'hdlr',
    u32(0), // version + flags
    u32(0), // pre_defined
    fourcc('mdir'),
    fourcc('appl'),
    u32(0),
    u32(0),
    Uint8Array.of(0) // empty name
  );
  return box('meta', u32(0), hdlr, box('ilst', ...items));
}

// ---------- offset fix-ups ----------

const CONTAINERS = new Set(['moov', 'trak', 'mdia', 'minf', 'stbl']);

/** Add `delta` to every stco / co64 chunk offset inside the (already rebuilt) moov bytes. */
function shiftChunkOffsets(bytes, start, end, delta) {
  for (const b of parseBoxes(bytes, start, end)) {
    if (CONTAINERS.has(b.type)) {
      shiftChunkOffsets(bytes, b.start + b.header, b.end, delta);
    } else if (b.type === 'stco') {
      const count = readU32(bytes, b.start + b.header + 4);
      let p = b.start + b.header + 8;
      for (let i = 0; i < count; i++, p += 4) {
        const v = readU32(bytes, p) + delta;
        bytes.set(u32(v), p);
      }
    } else if (b.type === 'co64') {
      const count = readU32(bytes, b.start + b.header + 4);
      let p = b.start + b.header + 8;
      for (let i = 0; i < count; i++, p += 8) {
        const hi = readU32(bytes, p);
        const lo = readU32(bytes, p + 4) + delta;
        if (lo > 0xffffffff) throw new Error('co64 overflow');
        bytes.set(u32(hi), p);
        bytes.set(u32(lo), p + 4);
      }
    }
  }
}

/** Fragmented files must use moof-relative offsets, otherwise moving moov breaks them. */
function assertFragmentsMoofRelative(bytes, topBoxes) {
  for (const moof of topBoxes.filter((b) => b.type === 'moof')) {
    for (const traf of parseBoxes(bytes, moof.start + moof.header, moof.end)) {
      if (traf.type !== 'traf') continue;
      for (const child of parseBoxes(bytes, traf.start + traf.header, traf.end)) {
        if (child.type !== 'tfhd') continue;
        const flags = readU32(bytes, child.start + child.header) & 0xffffff;
        if (flags & 0x1) throw new Error('Fragment uses absolute base_data_offset');
      }
    }
  }
}

// ---------- fragmented MP4 -> regular MP4 ("defragment") ----------
//
// YouTube's DASH audio is a *fragmented* MP4 (ftyp, moov, sidx, moof+mdat, moof+mdat, ...) with
// major brand "dash". Many Android scanners/players only read tags from regular M4A files, so we
// rewrite it into the classic layout every tool produces: ftyp, moov (full sample tables), mdat.
// The audio samples are copied byte-for-byte; only the container is rebuilt.

const TABLE_BOXES = new Set(['stts', 'stsc', 'stsz', 'stz2', 'stco', 'co64', 'stss', 'sdtp']);

function readU64(bytes, pos) {
  const hi = readU32(bytes, pos);
  if (hi > 0x1fffff) throw new Error('Value too large');
  return hi * 4294967296 + readU32(bytes, pos + 4);
}

function writeU32(bytes, pos, value) {
  bytes.set(u32(value >>> 0), pos);
}

function writeU64(bytes, pos, value) {
  writeU32(bytes, pos, Math.floor(value / 4294967296));
  writeU32(bytes, pos + 4, value % 4294967296);
}

function findChild(bytes, parent, type) {
  return parseBoxes(bytes, parent.start + parent.header, parent.end).find((c) => c.type === type);
}

/** [timescale, duration] offsets (relative to the box payload) for mvhd / mdhd. */
function timeFieldOffsets(version) {
  return version === 1 ? { scale: 20, dur: 24, wide: true } : { scale: 12, dur: 16, wide: false };
}

function patchDuration(copy, headerSize, offsets, duration) {
  const p = headerSize;
  if (offsets.wide) writeU64(copy, p + offsets.dur, duration);
  else writeU32(copy, p + offsets.dur, duration);
}

function readTimescale(bytes, b) {
  const p = b.start + b.header;
  return readU32(bytes, p + timeFieldOffsets(bytes[p]).scale);
}

function sampleTable(type, entriesBytes) {
  return box(type, u32(0), entriesBytes);
}

function collectFragments(bytes, top, trex) {
  const chunks = []; // { sizes: number[], durations: number[], data: Uint8Array }
  for (let i = 0; i < top.length; i++) {
    const moof = top[i];
    if (moof.type !== 'moof') continue;

    const trafs = parseBoxes(bytes, moof.start + moof.header, moof.end).filter((c) => c.type === 'traf');
    if (trafs.length !== 1) throw new Error('Expected one traf per fragment');
    const trafChildren = parseBoxes(bytes, trafs[0].start + trafs[0].header, trafs[0].end);

    const tfhd = trafChildren.find((c) => c.type === 'tfhd');
    if (!tfhd) throw new Error('Missing tfhd');
    let p = tfhd.start + tfhd.header;
    const tfFlags = readU32(bytes, p) & 0xffffff;
    if (tfFlags & 0x1) throw new Error('Fragment uses absolute base_data_offset');
    p += 8; // flags + track id
    if (tfFlags & 0x2) p += 4;
    let defaultDuration = trex.duration;
    let defaultSize = trex.size;
    if (tfFlags & 0x8) {
      defaultDuration = readU32(bytes, p);
      p += 4;
    }
    if (tfFlags & 0x10) {
      defaultSize = readU32(bytes, p);
      p += 4;
    }

    const nextMdat = top[i + 1]?.type === 'mdat' ? top[i + 1] : null;
    let cursor = nextMdat ? nextMdat.start + nextMdat.header : moof.end + 8;

    for (const trun of trafChildren.filter((c) => c.type === 'trun')) {
      let q = trun.start + trun.header;
      const flags = readU32(bytes, q) & 0xffffff;
      const count = readU32(bytes, q + 4);
      q += 8;
      let dataStart = cursor;
      if (flags & 0x1) {
        dataStart = moof.start + (readU32(bytes, q) | 0);
        q += 4;
      }
      if (flags & 0x4) q += 4;

      const sizes = new Array(count);
      const durations = new Array(count);
      let total = 0;
      for (let n = 0; n < count; n++) {
        if (flags & 0x100) {
          durations[n] = readU32(bytes, q);
          q += 4;
        } else durations[n] = defaultDuration;
        if (flags & 0x200) {
          sizes[n] = readU32(bytes, q);
          q += 4;
        } else sizes[n] = defaultSize;
        if (flags & 0x400) q += 4;
        if (flags & 0x800) q += 4;
        total += sizes[n];
      }
      if (dataStart < 0 || dataStart + total > bytes.length) throw new Error('Sample data out of range');
      chunks.push({ sizes, durations, data: bytes.subarray(dataStart, dataStart + total) });
      cursor = dataStart + total;
    }
  }
  if (!chunks.length) throw new Error('No samples found');
  return chunks;
}

/**
 * Convert a fragmented MP4 (single audio track) into a regular MP4. Returns the input
 * unchanged when the file is not fragmented. Throws if the layout is not understood.
 */
export function flattenFragmentedMp4(bytes) {
  const top = parseBoxes(bytes, 0, bytes.length);
  if (!top.some((b) => b.type === 'moof')) return bytes;

  const moov = top.find((b) => b.type === 'moov');
  if (!top.some((b) => b.type === 'ftyp') || !moov) throw new Error('Not an MP4/M4A file');

  const moovChildren = parseBoxes(bytes, moov.start + moov.header, moov.end);
  const traks = moovChildren.filter((c) => c.type === 'trak');
  if (traks.length !== 1) throw new Error('Expected a single audio track');
  const mvhd = moovChildren.find((c) => c.type === 'mvhd');
  const mdhd = findChild(bytes, findChild(bytes, traks[0], 'mdia'), 'mdhd');
  if (!mvhd || !mdhd) throw new Error('Missing mvhd/mdhd');

  // Defaults from mvex/trex
  const trex = { duration: 0, size: 0 };
  const mvex = moovChildren.find((c) => c.type === 'mvex');
  if (mvex) {
    const t = findChild(bytes, mvex, 'trex');
    if (t) {
      const p = t.start + t.header;
      trex.duration = readU32(bytes, p + 12);
      trex.size = readU32(bytes, p + 16);
    }
  }

  const chunks = collectFragments(bytes, top, trex);

  // ----- sample tables -----
  const allSizes = [];
  const allDurations = [];
  for (const c of chunks) {
    allSizes.push(...c.sizes);
    allDurations.push(...c.durations);
  }
  const sampleCount = allSizes.length;
  const totalDuration = allDurations.reduce((a, b) => a + b, 0);

  const sttsRuns = [];
  for (const d of allDurations) {
    const last = sttsRuns[sttsRuns.length - 1];
    if (last && last[1] === d) last[0]++;
    else sttsRuns.push([1, d]);
  }
  const stscRuns = [];
  chunks.forEach((c, idx) => {
    const last = stscRuns[stscRuns.length - 1];
    if (!last || last[1] !== c.sizes.length) stscRuns.push([idx + 1, c.sizes.length, 1]);
  });

  const words = (arr) => {
    const out = new Uint8Array(arr.length * 4);
    arr.forEach((v, i) => writeU32(out, i * 4, v));
    return out;
  };

  const stts = sampleTable('stts', concat(u32(sttsRuns.length), words(sttsRuns.flat())));
  const stsc = sampleTable('stsc', concat(u32(stscRuns.length), words(stscRuns.flat())));
  const stsz = sampleTable('stsz', concat(u32(0), u32(sampleCount), words(allSizes)));
  const buildStco = (offsets) => sampleTable('stco', concat(u32(offsets.length), words(offsets)));

  // ----- durations -----
  const mdhdVersion = bytes[mdhd.start + mdhd.header];
  const mvhdVersion = bytes[mvhd.start + mvhd.header];
  const mediaScale = readTimescale(bytes, mdhd);
  const movieScale = readTimescale(bytes, mvhd);
  const movieDuration = Math.round((totalDuration * movieScale) / mediaScale);

  const mapBox = (b, ctx) => {
    const kids = () => parseBoxes(bytes, b.start + b.header, b.end);
    if (b.type === 'trak' || b.type === 'mdia' || b.type === 'minf') {
      return box(b.type, ...kids().map((c) => mapBox(c, ctx)));
    }
    if (b.type === 'stbl') {
      const out = [];
      for (const c of kids()) {
        if (TABLE_BOXES.has(c.type)) continue;
        out.push(bytes.slice(c.start, c.end));
        if (c.type === 'stsd') out.push(stts, stsc, stsz, ctx.stco);
      }
      return box('stbl', ...out);
    }
    const copy = bytes.slice(b.start, b.end);
    if (b.type === 'mdhd') {
      patchDuration(copy, b.header, timeFieldOffsets(mdhdVersion), totalDuration);
    } else if (b.type === 'tkhd') {
      const v = copy[b.header];
      patchDuration(copy, b.header, { dur: v === 1 ? 28 : 20, wide: v === 1 }, movieDuration);
    }
    return copy;
  };

  const buildMoov = (stco) => {
    const ctx = { stco };
    const parts = [];
    for (const c of moovChildren) {
      if (c.type === 'mvex') continue; // no more fragments
      if (c.type === 'trak') parts.push(mapBox(c, ctx));
      else {
        const copy = bytes.slice(c.start, c.end);
        if (c.type === 'mvhd') {
          patchDuration(copy, c.header, timeFieldOffsets(mvhdVersion), movieDuration);
        }
        parts.push(copy);
      }
    }
    return box('moov', ...parts);
  };

  const ftyp = box('ftyp', fourcc('M4A '), u32(0), fourcc('M4A '), fourcc('mp42'), fourcc('isom'));
  const placeholder = buildMoov(buildStco(new Array(chunks.length).fill(0)));
  const mdatPayloadStart = ftyp.length + placeholder.length + 8;

  let cursor = mdatPayloadStart;
  const offsets = chunks.map((c) => {
    const o = cursor;
    cursor += c.data.length;
    return o;
  });
  if (cursor > 0xffffffff) throw new Error('File too large to flatten');

  const moovFinal = buildMoov(buildStco(offsets));
  if (moovFinal.length !== placeholder.length) throw new Error('moov size changed');

  const mdat = box('mdat', ...chunks.map((c) => c.data));
  return concat(ftyp, moovFinal, mdat);
}

// ---------- public API ----------

/**
 * @param {Uint8Array} bytes      original .m4a file
 * @param {{title?:string, artist?:string, album?:string, albumArtist?:string, coverBytes?:Uint8Array}} tags
 * @returns {Uint8Array} tagged file (or the same bytes if there was nothing to write)
 */
export function embedM4aTags(bytes, tags) {
  const meta = buildMeta(tags);
  if (!meta) return bytes;

  const top = parseBoxes(bytes, 0, bytes.length);
  if (!top.some((b) => b.type === 'ftyp')) throw new Error('Not an MP4/M4A file');
  const moov = top.find((b) => b.type === 'moov');
  if (!moov) throw new Error('No moov atom found');
  const mdat = top.find((b) => b.type === 'mdat');
  const fragmented = top.some((b) => b.type === 'moof');
  if (fragmented) assertFragmentsMoofRelative(bytes, top);

  // Rebuild moov: keep every child, replace/create udta with our meta.
  const children = parseBoxes(bytes, moov.start + moov.header, moov.end);
  const kept = [];
  let udtaChildren = [];
  for (const child of children) {
    if (child.type === 'udta') {
      for (const c of parseBoxes(bytes, child.start + child.header, child.end)) {
        if (c.type !== 'meta') udtaChildren.push(bytes.subarray(c.start, c.end));
      }
    } else {
      kept.push(bytes.subarray(child.start, child.end));
    }
  }
  const udta = box('udta', ...udtaChildren, meta);
  const newMoov = box('moov', ...kept, udta);
  const delta = newMoov.length - moov.size;

  if (!fragmented && mdat && moov.start < mdat.start && delta !== 0) {
    shiftChunkOffsets(newMoov, 8, newMoov.length, delta);
  }

  return concat(bytes.subarray(0, moov.start), newMoov, bytes.subarray(moov.end));
}

/** Cheap structural sanity check used after writing. */
export function isValidMp4(bytes) {
  try {
    const top = parseBoxes(bytes, 0, bytes.length);
    return top.some((b) => b.type === 'ftyp') && top.some((b) => b.type === 'moov');
  } catch {
    return false;
  }
}
