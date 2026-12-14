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
