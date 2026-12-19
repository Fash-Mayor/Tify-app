// ============================================================
// services/auth.js — local preview session & Tify Extra state
//
// No Supabase, RevenueCat, or backend calls yet: session tokens are stored
// securely on-device with expo-secure-store (falling back to storage.js on
// web or if SecureStore is unavailable).
// ============================================================

import { Platform } from 'react-native';
import * as SecureStore from 'expo-secure-store';
import { loadJson, saveJson } from './storage';

const SESSION_KEY = 'tify_auth_session';
const EXTRA_STORAGE_NAME = 'extra_unlocked';
const FALLBACK_SESSION_NAME = 'auth_session';

export async function loadSession() {
  if (Platform.OS === 'web') {
    return loadJson(FALLBACK_SESSION_NAME, null);
  }
  try {
    const raw = await SecureStore.getItemAsync(SESSION_KEY);
    return raw ? JSON.parse(raw) : null;
  } catch {
    return loadJson(FALLBACK_SESSION_NAME, null);
  }
}

export async function saveSession(session) {
  if (!session) {
    return clearSession();
  }
  if (Platform.OS === 'web') {
    await saveJson(FALLBACK_SESSION_NAME, session);
    return;
  }
  try {
    await SecureStore.setItemAsync(SESSION_KEY, JSON.stringify(session));
  } catch {
    await saveJson(FALLBACK_SESSION_NAME, session);
  }
}

export async function clearSession() {
  if (Platform.OS === 'web') {
    await saveJson(FALLBACK_SESSION_NAME, null);
    return;
  }
  try {
    await SecureStore.deleteItemAsync(SESSION_KEY);
  } catch {
    // ignore
  }
  await saveJson(FALLBACK_SESSION_NAME, null);
}

export async function loadExtraStatus() {
  const value = await loadJson(EXTRA_STORAGE_NAME, false);
  return Boolean(value);
}

export async function saveExtraStatus(unlocked) {
  await saveJson(EXTRA_STORAGE_NAME, Boolean(unlocked));
}
