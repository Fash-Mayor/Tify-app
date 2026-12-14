// ============================================================
// services/storage.js — tiny JSON persistence layer
//
// Native: JSON files inside FileSystem.documentDirectory (survives app
//         restarts AND OTA updates; no extra native module needed).
// Web:    localStorage.
// ============================================================

import { Platform } from 'react-native';
import * as FileSystem from 'expo-file-system/legacy';

const isWeb = Platform.OS === 'web';

function filePath(name) {
  return `${FileSystem.documentDirectory}.tify_${name}.json`;
}

export async function loadJson(name, fallback) {
  try {
    if (isWeb) {
      if (typeof window === 'undefined' || !window.localStorage) return fallback;
      const raw = window.localStorage.getItem(`tify_${name}`);
      return raw ? JSON.parse(raw) : fallback;
    }
    const path = filePath(name);
    const info = await FileSystem.getInfoAsync(path);
    if (!info.exists) return fallback;
    return JSON.parse(await FileSystem.readAsStringAsync(path));
  } catch {
    return fallback;
  }
}

export async function saveJson(name, value) {
  try {
    const raw = JSON.stringify(value);
    if (isWeb) {
      if (typeof window !== 'undefined' && window.localStorage) {
        window.localStorage.setItem(`tify_${name}`, raw);
      }
      return;
    }
    await FileSystem.writeAsStringAsync(filePath(name), raw);
  } catch {
    // Persistence is best-effort; never crash the UI over it.
  }
}
