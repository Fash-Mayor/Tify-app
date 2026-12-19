// ============================================================
// services/tagging.js — embed title / artist / album art into a downloaded .m4a
//
// Best effort: if anything goes wrong the untagged (still playable) file is
// kept untouched and the function simply returns false.
// ============================================================

import * as FileSystem from 'expo-file-system/legacy';
import {
  base64ToBytes,
  bytesToBase64,
  embedM4aTags,
  flattenFragmentedMp4,
  isValidMp4,
} from './m4a';

async function fetchCoverBytes(coverUrl) {
  if (!coverUrl) return null;
  const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
  const timer = controller ? setTimeout(() => controller.abort(), 12000) : null;
  try {
    const res = await fetch(coverUrl, controller ? { signal: controller.signal } : undefined);
    if (!res.ok) return null;
    return new Uint8Array(await res.arrayBuffer());
  } catch {
    return null;
  } finally {
    if (timer) clearTimeout(timer);
  }
}

/**
 * @param {string} fileUri  local file:// URI of the downloaded .m4a
 * @param {{title?:string, artist?:string, coverUrl?:string}} track
 * @param {{album?:string}} [extra]
 * @returns {Promise<boolean>} true when tags were written
 */
export async function embedTrackMetadata(fileUri, track, extra = {}) {
  try {
    if (!fileUri || !/\.m4a$/i.test(fileUri) || !track) return false;

    const [audioB64, coverBytes] = await Promise.all([
      FileSystem.readAsStringAsync(fileUri, { encoding: FileSystem.EncodingType.Base64 }),
      fetchCoverBytes(track.coverUrl),
    ]);

    const original = base64ToBytes(audioB64);

    // YouTube serves *fragmented* MP4 (brand "dash"). Android's media scanner and many players
    // ignore tags in those, so rebuild it as a regular M4A first (samples are copied untouched).
    let working = original;
    try {
      working = flattenFragmentedMp4(original);
    } catch (err) {
      console.warn('[tagging] Could not convert to regular M4A, tagging as-is:', err?.message || err);
    }

    let tagged = working;
    let tagsWritten = false;
    try {
      tagged = embedM4aTags(working, {
        title: track.title,
        artist: track.artist,
        album: extra.album,
        albumArtist: extra.albumArtist,
        coverBytes,
      });
      tagsWritten = tagged !== working;
    } catch (err) {
      console.warn('[tagging] Could not write tags:', err?.message || err);
    }

    if (tagged === original || !isValidMp4(tagged)) return false;

    // Write next to the original first so a crash can never corrupt the good file.
    const tmpUri = `${fileUri}.tagged`;
    await FileSystem.writeAsStringAsync(tmpUri, bytesToBase64(tagged), {
      encoding: FileSystem.EncodingType.Base64,
    });
    await FileSystem.deleteAsync(fileUri, { idempotent: true });
    await FileSystem.moveAsync({ from: tmpUri, to: fileUri });
    return tagsWritten;
  } catch (err) {
    console.warn('[tagging] Skipped embedding metadata:', err?.message || err);
    return false;
  }
}
