// ============================================================
// services/downloader.js — download pipelines + saving to phone storage
//
// Every function is job-scoped (no global UI state) through `hooks`:
//   onStage(stage, message)  stage: 'metadata' | 'downloading' | 'saving'
//   onProgress(0-100)
//   onTrack(trackMeta)
// so several downloads can run in parallel.
// ============================================================

import { Platform } from 'react-native';
import * as FileSystem from 'expo-file-system/legacy';
import * as Sharing from 'expo-sharing';
import { resolveSpotifyTrackOnDevice } from './spotify';
import { resolveAudioStreamOnDevice } from './audioResolver';

// ------------------------------------------------------------
// Backend configuration (Fallback for Web & Cloud mode)
// ------------------------------------------------------------
export const API_BASE_URL = (
  process.env.EXPO_PUBLIC_API_URL || 'https://tify-api.onrender.com'
).replace(/\/+$/, '');

const API_KEY = process.env.EXPO_PUBLIC_API_KEY || '';

function getApiHeaders() {
  return API_KEY ? { 'x-api-key': API_KEY } : {};
}

// Remembers the folder the user picked once on Android (e.g. "Downloads")
const ANDROID_SAVED_DIR_FILE =
  Platform.OS !== 'web' && FileSystem.documentDirectory
    ? FileSystem.documentDirectory + '.tify_save_dir_uri'
    : null;

export function toSafeFileName(name) {
  return (
    name
      .replace(/[\/\\:*?"<>|]/g, '_')
      .replace(/[\x00-\x1f]/g, '')
      .replace(/\s+/g, ' ')
      .trim() || `track_${Date.now()}.m4a`
  );
}

const delay = (ms) => new Promise((res) => setTimeout(res, ms));

// ------------------------------------------------------------
// Save to phone storage (Android SAF folder remembered / iOS share sheet)
// ------------------------------------------------------------
export async function saveToPhoneStorage(tempFileUri, fileName, mimeType = 'audio/mp4') {
  if (Platform.OS === 'android' && FileSystem.StorageAccessFramework) {
    const SAF = FileSystem.StorageAccessFramework;
    let directoryUri = null;

    if (ANDROID_SAVED_DIR_FILE) {
      try {
        const info = await FileSystem.getInfoAsync(ANDROID_SAVED_DIR_FILE);
        if (info.exists) {
          directoryUri = (await FileSystem.readAsStringAsync(ANDROID_SAVED_DIR_FILE)).trim();
        }
      } catch {
        directoryUri = null;
      }
    }

    const writeIntoDir = async (dirUri) => {
      const base64 = await FileSystem.readAsStringAsync(tempFileUri, {
        encoding: FileSystem.EncodingType.Base64,
      });
      const destUri = await SAF.createFileAsync(dirUri, fileName, mimeType);
      await FileSystem.writeAsStringAsync(destUri, base64, {
        encoding: FileSystem.EncodingType.Base64,
      });
      return destUri;
    };

    if (directoryUri) {
      try {
        await writeIntoDir(directoryUri);
        return { savedDirectly: true };
      } catch {
        directoryUri = null; // permission revoked / folder deleted; ask again below
      }
    }

    const perm = await SAF.requestDirectoryPermissionsAsync();
    if (perm.granted && perm.directoryUri) {
      if (ANDROID_SAVED_DIR_FILE) {
        try {
          await FileSystem.writeAsStringAsync(ANDROID_SAVED_DIR_FILE, perm.directoryUri);
        } catch {
          // ignore
        }
      }
      await writeIntoDir(perm.directoryUri);
      return { savedDirectly: true };
    }
  }

  if (await Sharing.isAvailableAsync()) {
    await Sharing.shareAsync(tempFileUri, { mimeType, dialogTitle: `Save ${fileName}` });
    return { savedDirectly: true };
  }

  return { savedDirectly: false };
}

export async function shareFile(localUri, fileName) {
  if (!localUri || !(await Sharing.isAvailableAsync())) return false;
  await Sharing.shareAsync(localUri, {
    mimeType: fileName?.endsWith('.mp3') ? 'audio/mpeg' : 'audio/mp4',
  });
  return true;
}

// ------------------------------------------------------------
// Save-folder helpers (Android SAF) for the Settings screen
// ------------------------------------------------------------
export async function getSavedFolderUri() {
  if (!ANDROID_SAVED_DIR_FILE) return null;
  try {
    const info = await FileSystem.getInfoAsync(ANDROID_SAVED_DIR_FILE);
    if (!info.exists) return null;
    return (await FileSystem.readAsStringAsync(ANDROID_SAVED_DIR_FILE)).trim() || null;
  } catch {
    return null;
  }
}

/** content://.../tree/primary%3AMusic%2FTify  ->  "/Music/Tify" */
export function describeFolder(uri) {
  if (!uri) return null;
  const match = uri.match(/\/tree\/([^/?#]+)/);
  if (!match) return uri;
  let decoded = match[1];
  try {
    decoded = decodeURIComponent(match[1]);
  } catch {
    // keep raw
  }
  const [volume, path = ''] = decoded.split(':');
  const prefix = volume === 'primary' ? '' : `(${volume}) `;
  return `${prefix}/${path}`;
}

/** Ask the user to pick the folder future saves go to (Android only). */
export async function chooseSaveFolder() {
  if (Platform.OS !== 'android' || !FileSystem.StorageAccessFramework) return null;
  const perm = await FileSystem.StorageAccessFramework.requestDirectoryPermissionsAsync();
  if (!perm.granted || !perm.directoryUri) return null;
  await FileSystem.writeAsStringAsync(ANDROID_SAVED_DIR_FILE, perm.directoryUri);
  return perm.directoryUri;
}

// ------------------------------------------------------------
// Cached working copies inside the app's private storage
// ------------------------------------------------------------
const CACHED_AUDIO = /\.(m4a|mp3|tagged)$/i;

export async function listCachedAudio() {
  if (Platform.OS === 'web' || !FileSystem.documentDirectory) return [];
  let names = [];
  try {
    names = await FileSystem.readDirectoryAsync(FileSystem.documentDirectory);
  } catch {
    return [];
  }
  const files = [];
  for (const name of names.filter((n) => CACHED_AUDIO.test(n))) {
    const uri = FileSystem.documentDirectory + name;
    try {
      const info = await FileSystem.getInfoAsync(uri);
      if (info.exists) files.push({ uri, size: info.size || 0 });
    } catch {
      // skip unreadable entry
    }
  }
  return files;
}

export async function deleteFiles(uris) {
  let deleted = 0;
  let freedBytes = 0;
  for (const uri of uris) {
    try {
      const info = await FileSystem.getInfoAsync(uri);
      if (!info.exists) continue;
      await FileSystem.deleteAsync(uri, { idempotent: true });
      deleted++;
      freedBytes += info.size || 0;
    } catch {
      // keep going; a locked file shouldn't block the rest
    }
  }
  return { deleted, freedBytes };
}

// ------------------------------------------------------------
// PATH A (Primary on Mobile): on-device extraction + download
// ------------------------------------------------------------
export async function downloadOnDevice(
  targetUrl,
  { knownTrack, strictMatch = true, ...hooks } = {}
) {
  hooks.onStage?.('metadata', 'Resolving Spotify track metadata on device...');
  hooks.onProgress?.(5);

  let track = knownTrack?.coverUrl ? knownTrack : null;
  if (!track) {
    try {
      track = await resolveSpotifyTrackOnDevice(targetUrl);
    } catch (err) {
      if (!knownTrack) throw err;
      track = knownTrack; // collection stub (title/artist) is enough to continue
    }
  }
  hooks.onTrack?.(track);

  hooks.onStage?.('downloading', 'Resolving direct .m4a stream from your mobile IP...');
  hooks.onProgress?.(15);

  const streamInfo = await resolveAudioStreamOnDevice(track, { strict: strictMatch });

  const niceName = toSafeFileName(
    `${[track.artist || streamInfo.videoAuthor, track.title].filter(Boolean).join(' - ')}.m4a`
  );
  const fileUri = FileSystem.documentDirectory + niceName;

  hooks.onStage?.('downloading', 'Downloading audio (0%)...');

  const downloadResumable = FileSystem.createDownloadResumable(
    streamInfo.streamUrl,
    fileUri,
    { headers: streamInfo.userAgent ? { 'User-Agent': streamInfo.userAgent } : undefined },
    (dp) => {
      const totalBytes =
        dp.totalBytesExpectedToWrite > 0
          ? dp.totalBytesExpectedToWrite
          : streamInfo.contentLength || 0;
      if (totalBytes > 0) {
        const rawPct = Math.min(100, Math.round((dp.totalBytesWritten / totalBytes) * 100));
        hooks.onProgress?.(15 + Math.round(rawPct * 0.75));
        hooks.onStage?.('downloading', `Downloading audio (${rawPct}%)...`);
      }
    }
  );

  const downloadResult = await downloadResumable.downloadAsync();
  if (!downloadResult || downloadResult.status !== 200) {
    throw new Error(
      `Direct stream download returned status ${downloadResult?.status || 'unknown'}`
    );
  }

  return {
    track,
    fileName: niceName,
    localUri: downloadResult.uri,
    match: streamInfo.match || null,
  };
}

// ------------------------------------------------------------
// PATH B (Web & automatic fallback): cloud backend (`tify-api`)
// ------------------------------------------------------------
async function deliverBackendFile(sessionId, fallbackFileName, hooks) {
  const fileUrl = `${API_BASE_URL}/get-file?sessionId=${encodeURIComponent(sessionId)}`;

  if (Platform.OS === 'web') {
    const triggerAnchor = (href) => {
      const a = document.createElement('a');
      a.href = href;
      a.download = fallbackFileName;
      document.body.appendChild(a);
      a.click();
      a.remove();
    };
    if (API_KEY) {
      const res = await fetch(fileUrl, { headers: getApiHeaders() });
      if (!res.ok) throw new Error('Failed to stream audio file from server.');
      const blobUrl = window.URL.createObjectURL(await res.blob());
      triggerAnchor(blobUrl);
      window.URL.revokeObjectURL(blobUrl);
    } else {
      triggerAnchor(fileUrl);
    }
    return { localUri: null, fileName: fallbackFileName };
  }

  const safeName = toSafeFileName(fallbackFileName);
  const fileUri = FileSystem.documentDirectory + safeName;

  const downloadResumable = FileSystem.createDownloadResumable(
    fileUrl,
    fileUri,
    { headers: getApiHeaders() },
    (dp) => {
      if (dp.totalBytesExpectedToWrite > 0) {
        const pct = Math.round((dp.totalBytesWritten / dp.totalBytesExpectedToWrite) * 100);
        hooks.onProgress?.(90 + Math.round(pct * 0.1));
      }
    }
  );

  const downloadResult = await downloadResumable.downloadAsync();
  if (!downloadResult || downloadResult.status !== 200) {
    throw new Error('Failed to save audio file to your device.');
  }
  return { localUri: downloadResult.uri, fileName: safeName };
}

export async function downloadViaBackend(targetUrl, { knownTrack, ...hooks } = {}) {
  hooks.onStage?.('metadata', 'Resolving Spotify track info (waking server if idle)...');
  hooks.onProgress?.(8);

  const initResponse = await fetch(
    `${API_BASE_URL}/download?url=${encodeURIComponent(targetUrl)}`,
    { headers: getApiHeaders() }
  );

  let initData;
  try {
    initData = await initResponse.json();
  } catch {
    throw new Error(`Server returned an unexpected response (${initResponse.status}).`);
  }
  if (!initResponse.ok || !initData.success) {
    throw new Error(initData.error || 'Could not initialize download.');
  }

  const { sessionId } = initData;
  let track = initData.track || knownTrack || null;
  if (track) hooks.onTrack?.(track);

  hooks.onStage?.('downloading', 'Matching & extracting audio stream...');
  hooks.onProgress?.(18);

  let finalFileName = track
    ? `${[track.artist, track.title].filter(Boolean).join(' - ')}.m4a`
    : `track_${Date.now()}.m4a`;

  const MAX_POLLS = 120; // ~4 minutes
  let isReady = false;
  for (let i = 0; i < MAX_POLLS && !isReady; i++) {
    await delay(2000);

    const statusResponse = await fetch(
      `${API_BASE_URL}/status?sessionId=${encodeURIComponent(sessionId)}`,
      { headers: getApiHeaders() }
    );
    const statusData = await statusResponse.json();

    if (statusData.track) {
      track = statusData.track;
      hooks.onTrack?.(track);
    }
    if (typeof statusData.progress === 'number' && statusData.progress > 0) {
      hooks.onProgress?.(20 + Math.round(statusData.progress * 0.7));
      hooks.onStage?.('downloading', `Downloading high-quality audio (${statusData.progress}%)...`);
    }

    if (statusData.status === 'ready') {
      if (statusData.fileName) finalFileName = statusData.fileName;
      isReady = true;
    } else if (statusData.status === 'failed') {
      throw new Error('Backend audio extraction failed for this track.');
    }
  }
  if (!isReady) throw new Error('The cloud server took too long to prepare this track.');

  hooks.onStage?.(
    'saving',
    Platform.OS === 'web' ? 'Triggering browser file download...' : 'Preparing audio file on device...'
  );
  hooks.onProgress?.(92);

  const saved = await deliverBackendFile(sessionId, finalFileName, hooks);
  return { track, fileName: saved.fileName, localUri: saved.localUri };
}
