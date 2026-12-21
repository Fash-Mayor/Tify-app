import { Platform, PermissionsAndroid } from 'react-native';
import { requireOptionalNativeModule } from 'expo-modules-core';

const nativeModule =
  Platform.OS === 'android' ? requireOptionalNativeModule('TifyDownloadService') : null;

const POST_NOTIFICATIONS = 'android.permission.POST_NOTIFICATIONS';

export const isAvailable = Platform.OS === 'android' && Boolean(nativeModule);

export async function checkNotificationPermission() {
  if (Platform.OS !== 'android') return 'unavailable';
  if (Platform.Version < 33) return 'granted';
  try {
    const granted = await PermissionsAndroid.check(POST_NOTIFICATIONS);
    return granted ? 'granted' : 'denied';
  } catch {
    return 'denied';
  }
}

export async function requestNotificationPermission() {
  if (Platform.OS !== 'android') return 'unavailable';
  if (Platform.Version < 33) return 'granted';
  try {
    const result = await PermissionsAndroid.request(POST_NOTIFICATIONS);
    return result === PermissionsAndroid.RESULTS.GRANTED ? 'granted' : 'denied';
  } catch {
    return 'denied';
  }
}

export async function startOrUpdate({
  title = 'Tify',
  body = 'Downloading audio…',
  progress = 0,
  paused = false,
} = {}) {
  if (!isAvailable) return;
  try {
    await nativeModule.startOrUpdate(
      String(title),
      String(body),
      Math.max(0, Math.min(100, Math.round(progress))),
      Boolean(paused)
    );
  } catch {
    // ignore native errors
  }
}

export async function stop() {
  if (!isAvailable) return;
  try {
    await nativeModule.stop();
  } catch {
    // ignore
  }
}

export async function showCompleted({ title = 'Download complete', body = 'Ready to save' } = {}) {
  if (!isAvailable) return;
  try {
    await nativeModule.showCompleted(String(title), String(body));
  } catch {
    // ignore
  }
}

export function addActionListener(cb) {
  if (!nativeModule?.addListener) {
    return { remove() {} };
  }
  return nativeModule.addListener('onAction', cb);
}

export function getAppIcon() {
  if (!isAvailable) return 'light';
  try {
    return nativeModule?.getAppIcon?.() || 'light';
  } catch {
    return 'light';
  }
}

export async function setAppIcon(mode) {
  if (!isAvailable) return;
  try {
    await nativeModule?.setAppIcon?.(mode === 'dark' ? 'dark' : 'light');
  } catch {
    // ignore native errors
  }
}

export default {
  isAvailable,
  checkNotificationPermission,
  requestNotificationPermission,
  startOrUpdate,
  stop,
  showCompleted,
  addActionListener,
  getAppIcon,
  setAppIcon,
};
