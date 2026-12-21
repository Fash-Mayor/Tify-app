import React, { useState, useEffect, useRef, useMemo, useCallback } from 'react';
import {
  AppState,
  Text,
  View,
  TextInput,
  TouchableOpacity,
  ActivityIndicator,
  Image,
  Platform,
  ScrollView,
  SafeAreaView,
  useColorScheme,
} from 'react-native';
import { StatusBar } from 'expo-status-bar';
import { useFonts } from 'expo-font';
import * as Clipboard from 'expo-clipboard';
import * as FileSystem from 'expo-file-system/legacy';
import * as Linking from 'expo-linking';
import TifyDownloadService from './modules/tify-download-service';
import {
  extractSpotifyRef,
  isBareSpotifyId,
  probeBareSpotifyId,
  resolveSpotifyTrackOnDevice,
  resolveSpotifyCollection,
} from './services/spotify';
import {
  API_BASE_URL,
  downloadOnDevice,
  downloadViaBackend,
  saveToPhoneStorage,
  shareFile,
  getSavedFolderUri,
  describeFolder,
  chooseSaveFolder,
  listCachedAudio,
  deleteFiles,
} from './services/downloader';
import {
  loadSession,
  saveSession,
  clearSession,
  loadExtraStatus,
  saveExtraStatus,
} from './services/auth';
import { embedTrackMetadata } from './services/tagging';
import { loadJson, saveJson } from './services/storage';
import { palettes, LOADED_FONTS, SYSTEM_FONTS } from './services/theme';
import { makeStyles } from './styles';
import Icon from './components/Icon';
import Toasts from './components/Toasts';
import JobRow from './components/JobRow';
import BottomNav from './components/BottomNav';
import SettingsScreen from './components/SettingsScreen';
import ExtraScreen from './components/ExtraScreen';
import AuthScreen from './components/AuthScreen';

const LIGHT_LOGO = require('./assets/light-logo.png');
const DARK_LOGO = require('./assets/dark-logo.png');

const DEFAULT_SETTINGS = {
  theme: 'system',
  embedMetadata: true,
  strictMatch: true,
  cloudFallback: true,
  maxParallel: 3,
  clipboardAutoDetect: true,
};
const HISTORY_LIMIT = 30;
const SPOTIFY_URL_IN_TEXT =
  /https?:\/\/(?:open\.spotify\.com|spotify\.link|spoti\.fi)\/\S+/i;

function formatDuration(ms) {
  if (!ms || typeof ms !== 'number') return null;
  const totalSec = Math.round(ms / 1000);
  const mins = Math.floor(totalSec / 60);
  const secs = totalSec % 60;
  return `${mins}:${secs < 10 ? '0' : ''}${secs}`;
}

function formatWhen(value) {
  if (typeof value !== 'number') return value || ''; // legacy entries stored a ready-made string
  const d = new Date(value);
  const sameDay = d.toDateString() === new Date().toDateString();
  return sameDay
    ? d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
    : d.toLocaleDateString([], { month: 'short', day: 'numeric' });
}

function looksLikeSpotify(text) {
  const trimmed = text.trim();
  return (
    trimmed.includes('spotify.com/') ||
    trimmed.includes('spotify.link/') ||
    trimmed.startsWith('spotify:') ||
    isBareSpotifyId(trimmed)
  );
}

/**
 * Android's share-target plugin forwards shared text as `tify://share?text=<url-encoded text>`.
 * Decode it and pull the Spotify URL out of any surrounding message text.
 */
function normalizeIncomingUrl(raw) {
  if (!raw) return '';
  let text = raw;
  const shared = raw.match(/^tify:\/\/share\?text=([\s\S]*)$/);
  if (shared) {
    try {
      text = decodeURIComponent(shared[1]);
    } catch {
      text = shared[1];
    }
  }
  const spotify = text.match(SPOTIFY_URL_IN_TEXT);
  return (spotify ? spotify[0] : text).trim();
}

function buildCanonicalUrl(ref) {
  return `https://open.spotify.com/${ref.type}/${ref.id}`;
}

export default function App() {
  const [fontsLoaded] = useFonts({
    SpaceGrotesk_700Bold: require('@expo-google-fonts/space-grotesk/700Bold/SpaceGrotesk_700Bold.ttf'),
    SpaceGrotesk_600SemiBold: require('@expo-google-fonts/space-grotesk/600SemiBold/SpaceGrotesk_600SemiBold.ttf'),
    DMSans_400Regular: require('@expo-google-fonts/dm-sans/400Regular/DMSans_400Regular.ttf'),
    DMSans_600SemiBold: require('@expo-google-fonts/dm-sans/600SemiBold/DMSans_600SemiBold.ttf'),
    IBMPlexMono_500Medium: require('@expo-google-fonts/ibm-plex-mono/500Medium/IBMPlexMono_500Medium.ttf'),
  });

  const systemScheme = useColorScheme();
  const [screen, setScreen] = useState('downloader'); // 'downloader' | 'extra' | 'settings' | 'auth'
  const [authReturnScreen, setAuthReturnScreen] = useState('extra');
  const [url, setUrl] = useState('');
  const [inputFocused, setInputFocused] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [previewLoading, setPreviewLoading] = useState(false);
  const [preview, setPreview] = useState(null); // { kind: 'track', track } | { kind: 'collection', collection }
  const [jobs, setJobs] = useState([]);
  const [queueLoaded, setQueueLoaded] = useState(false);
  const [paused, setPaused] = useState(false);
  const [history, setHistory] = useState([]);
  const [historyLoaded, setHistoryLoaded] = useState(false);
  const [toasts, setToasts] = useState([]);
  const [settings, setSettings] = useState(DEFAULT_SETTINGS);
  const [savedFolder, setSavedFolder] = useState(null);
  const [cacheStats, setCacheStats] = useState({ count: 0, bytes: 0 });
  const [clearingCache, setClearingCache] = useState(false);
  const [notifPermission, setNotifPermission] = useState(
    Platform.OS === 'android' ? 'denied' : 'unavailable'
  );
  const [session, setSession] = useState(null);
  const [extraUnlocked, setExtraUnlocked] = useState(false);

  const lastPreviewKeyRef = useRef(null);
  const startedRef = useRef(new Set());
  const jobsRef = useRef([]);
  const settingsRef = useRef(DEFAULT_SETTINGS);
  const settingsLoadedRef = useRef(false);
  const resolvedModeRef = useRef('dark');
  const urlRef = useRef('');
  const lastClipboardRef = useRef('');
  const notifPromptedRef = useRef(false);
  const lastFgUpdateRef = useRef(0);
  const fgTimerRef = useRef(null);
  const counterRef = useRef(0);

  const resolvedMode =
    settings.theme === 'system'
      ? systemScheme === 'light'
        ? 'light'
        : 'dark'
      : settings.theme;
  const theme = palettes[resolvedMode] || palettes.dark;
  const styles = useMemo(
    () => makeStyles(theme, fontsLoaded ? LOADED_FONTS : SYSTEM_FONTS),
    [theme, fontsLoaded]
  );
  const engineUsed = Platform.OS === 'web' ? 'Cloud API' : 'On-device';

  jobsRef.current = jobs;
  settingsRef.current = settings;
  resolvedModeRef.current = resolvedMode;
  urlRef.current = url;

  // ------------------------------------------------------------
  // Toasts
  // ------------------------------------------------------------
  const showToast = useCallback((type, text) => {
    const id = `t-${++counterRef.current}`;
    setToasts((prev) => [...prev.filter((t) => t.text !== text), { id, type, text }].slice(-3));
  }, []);
  const dismissToast = useCallback(
    (id) => setToasts((prev) => prev.filter((t) => t.id !== id)),
    []
  );

  // ------------------------------------------------------------
  // Initial load: settings, history, queued jobs, session, Extra, notifications
  // ------------------------------------------------------------
  useEffect(() => {
    (async () => {
      const savedSettings = await loadJson('settings', {});
      const merged = {
        ...DEFAULT_SETTINGS,
        ...(savedSettings && typeof savedSettings === 'object' ? savedSettings : {}),
      };
      if (merged.theme !== 'system' && !palettes[merged.theme]) {
        merged.theme = DEFAULT_SETTINGS.theme;
      }
      const slots = Number(merged.maxParallel);
      merged.maxParallel =
        Number.isInteger(slots) && slots >= 1 && slots <= 4
          ? slots
          : DEFAULT_SETTINGS.maxParallel;
      merged.embedMetadata = Boolean(merged.embedMetadata);
      merged.strictMatch = merged.strictMatch !== false;
      merged.cloudFallback = Boolean(merged.cloudFallback);
      merged.clipboardAutoDetect = Boolean(merged.clipboardAutoDetect);
      settingsRef.current = merged;
      settingsLoadedRef.current = true;
      setSettings(merged);

      const [savedSession, savedExtra, permStatus] = await Promise.all([
        loadSession(),
        loadExtraStatus(),
        TifyDownloadService.checkNotificationPermission(),
      ]);
      setSession(savedSession);
      setExtraUnlocked(savedExtra);
      setNotifPermission(permStatus);

      const saved = await loadJson('history', []);
      let items = Array.isArray(saved) ? saved : [];
      if (Platform.OS !== 'web') {
        // Drop dangling file references (e.g. the OS cleared the app's storage)
        items = await Promise.all(
          items.map(async (item) => {
            if (!item.localUri) return item;
            try {
              const info = await FileSystem.getInfoAsync(item.localUri);
              return info.exists ? item : { ...item, localUri: null };
            } catch {
              return { ...item, localUri: null };
            }
          })
        );
      }
      setHistory(items);
      setHistoryLoaded(true);

      const savedQueue = await loadJson('queue', []);
      if (Array.isArray(savedQueue) && savedQueue.length) {
        const restored = savedQueue
          .filter((item) => item && item.url && item.trackId)
          .map((item) => ({
            ...item,
            id: `job-${++counterRef.current}`,
            status: 'queued',
            progress: 0,
          }));
        if (restored.length) {
          setJobs(restored);
        }
      }
      setQueueLoaded(true);
    })();
  }, []);

  useEffect(() => {
    if (historyLoaded) saveJson('history', history);
  }, [history, historyLoaded]);

  useEffect(() => {
    if (!queueLoaded) return;
    const pending = jobs
      .filter((j) => j.status === 'queued')
      .map(({ trackId, url: jobUrl, knownTrack, collection, album }) => ({
        trackId,
        url: jobUrl,
        knownTrack,
        collection,
        album,
      }));
    saveJson('queue', pending);
  }, [jobs, queueLoaded]);

  const updateSettings = useCallback((patch) => {
    const next = { ...settingsRef.current, ...patch };
    settingsRef.current = next;
    setSettings(next);
    saveJson('settings', next);
  }, []);

  const toggleTheme = () => {
    updateSettings({ theme: resolvedMode === 'dark' ? 'light' : 'dark' });
  };

  const addToHistory = (item) => {
    setHistory((prev) => [item, ...prev.filter((x) => x.id !== item.id)].slice(0, HISTORY_LIMIT));
  };

  // ------------------------------------------------------------
  // Local mock Auth & Tify Extra actions (non-blocking)
  // ------------------------------------------------------------
  const handleOpenAuth = (fromScreen) => {
    setAuthReturnScreen(fromScreen);
    setScreen('auth');
  };

  const handleSignIn = async ({ email, provider }) => {
    const nextSession = { email, provider, signedInAt: Date.now() };
    setSession(nextSession);
    await saveSession(nextSession);
    showToast('success', `Signed in locally as ${email}`);
  };

  const handleSignOut = async () => {
    setSession(null);
    await clearSession();
    showToast('info', 'Signed out.');
  };

  const handleToggleExtra = async () => {
    const next = !extraUnlocked;
    setExtraUnlocked(next);
    await saveExtraStatus(next);
    showToast(
      next ? 'success' : 'info',
      next ? 'Lifetime Extra enabled (local preview).' : 'Switched back to Free preview.'
    );
  };

  // ------------------------------------------------------------
  // Notification permission helper (Android 13+)
  // ------------------------------------------------------------
  const handleRequestNotifPermission = useCallback(async () => {
    const status = await TifyDownloadService.requestNotificationPermission();
    setNotifPermission(status);
    if (status === 'granted') {
      showToast('success', 'Background download notifications enabled.');
    } else if (status === 'denied') {
      showToast('info', 'Notifications denied — downloads still run while Tify is open.');
    }
    return status;
  }, [showToast]);

  // ------------------------------------------------------------
  // Storage stats & folder selection (Settings + Clear)
  // ------------------------------------------------------------
  const refreshStorageInfo = useCallback(async () => {
    if (Platform.OS === 'android') {
      const uri = await getSavedFolderUri();
      setSavedFolder(describeFolder(uri));
      const perm = await TifyDownloadService.checkNotificationPermission();
      setNotifPermission(perm);
    }
    if (Platform.OS !== 'web') {
      const files = await listCachedAudio();
      const bytes = files.reduce((sum, f) => sum + (f.size || 0), 0);
      setCacheStats({ count: files.length, bytes });
    }
  }, []);

  useEffect(() => {
    if (screen === 'settings') {
      refreshStorageInfo();
    }
  }, [screen, refreshStorageInfo]);

  const handleChangeFolder = async () => {
    try {
      const uri = await chooseSaveFolder();
      if (uri) {
        const desc = describeFolder(uri);
        setSavedFolder(desc);
        showToast('success', `Save folder set to ${desc}`);
      }
    } catch (err) {
      showToast('error', err?.message || 'Could not change save folder.');
    }
  };

  // ------------------------------------------------------------
  // Incoming Spotify links shared to the mobile app
  // ------------------------------------------------------------
  useEffect(() => {
    if (Platform.OS === 'web') return;
    const accept = (raw) => {
      const incoming = normalizeIncomingUrl(raw);
      if (incoming && looksLikeSpotify(incoming)) {
        setUrl(incoming);
        setScreen('downloader');
      }
    };
    // Cold start: the app was launched by sharing a link to it.
    Linking.getInitialURL().then(accept).catch(() => {});
    const subscription = Linking.addEventListener('url', (event) => accept(event.url));
    return () => subscription.remove();
  }, []);

  // ------------------------------------------------------------
  // Clipboard auto-detect (native only: URLs + bare 22-char Spotify IDs)
  // ------------------------------------------------------------
  const checkClipboard = useCallback(async () => {
    if (Platform.OS === 'web') return;
    if (!settingsRef.current.clipboardAutoDetect) return;
    if (urlRef.current.trim().length > 0) return;

    try {
      const hasString = await Clipboard.hasStringAsync();
      if (!hasString) return;
      const raw = (await Clipboard.getStringAsync())?.trim();
      if (!raw) return;

      const urlMatch = raw.match(SPOTIFY_URL_IN_TEXT);
      const uriMatch = raw.match(/spotify:(?:track|album|playlist):[A-Za-z0-9]{22}/i);
      const candidate = urlMatch ? urlMatch[0] : uriMatch ? uriMatch[0] : isBareSpotifyId(raw) ? raw : null;
      if (!candidate || candidate === lastClipboardRef.current) return;

      lastClipboardRef.current = candidate;

      if (isBareSpotifyId(candidate)) {
        const ref = await probeBareSpotifyId(candidate);
        if (!ref) return;
        if (urlRef.current.trim().length > 0) return;
        setUrl(candidate); // Keep bare 22-char ID as-is in the input box
        showToast('info', 'Spotify ID detected from clipboard');
      } else {
        if (urlRef.current.trim().length > 0) return;
        setUrl(candidate);
        showToast('info', 'Spotify link detected from clipboard');
      }
    } catch {
      // Clipboard read errors are non-fatal
    }
  }, [showToast]);

  useEffect(() => {
    if (Platform.OS === 'web') return;
    checkClipboard();
    const sub = AppState.addEventListener('change', (state) => {
      if (state === 'active') checkClipboard();
    });
    return () => sub.remove();
  }, [checkClipboard]);

  // Sync the Android launcher icon to the resolved app theme when leaving the app
  // (skipped while a download is actively running so Android 14/15 never kills it).
  useEffect(() => {
    if (!TifyDownloadService.isAvailable) return undefined;
    const sub = AppState.addEventListener('change', (nextState) => {
      if (nextState !== 'background' || !settingsLoadedRef.current) return;
      if (jobsRef.current.some((j) => j.status === 'running')) return;
      const desired = resolvedModeRef.current === 'dark' ? 'dark' : 'light';
      if (TifyDownloadService.getAppIcon() !== desired) {
        TifyDownloadService.setAppIcon(desired);
      }
    });
    return () => sub.remove();
  }, []);

  const handlePasteClipboard = async () => {
    if (Platform.OS === 'web') {
      if (typeof navigator !== 'undefined' && navigator.clipboard) {
        try {
          const text = await navigator.clipboard.readText();
          if (text) setUrl(text.trim());
        } catch {
          showToast('info', 'Press Ctrl+V / Cmd+V in the box to paste your link.');
        }
      }
      return;
    }

    try {
      const text = (await Clipboard.getStringAsync())?.trim();
      if (text) {
        lastClipboardRef.current = text;
        setUrl(text);
      } else {
        showToast('info', 'Clipboard is empty.');
      }
    } catch {
      showToast('error', 'Could not read clipboard.');
    }
  };

  // ------------------------------------------------------------
  // Instant on-device preview as soon as a valid link or 22-char ID is pasted
  // ------------------------------------------------------------
  useEffect(() => {
    let cancelled = false;
    let finished = false;
    let key = null;

    const checkPreview = async () => {
      const trimmed = url.trim();
      if (!trimmed) return;

      const ref = await extractSpotifyRef(trimmed);
      if (!ref) return;
      const refKey = `${ref.type}:${ref.id}`;
      if (refKey === lastPreviewKeyRef.current) return;

      key = refKey;
      lastPreviewKeyRef.current = key;
      setPreview(null);
      setPreviewLoading(true);
      try {
        const canonical = buildCanonicalUrl(ref);
        if (ref.type === 'track') {
          const track = await resolveSpotifyTrackOnDevice(canonical);
          if (!cancelled) setPreview({ kind: 'track', track });
        } else {
          const collection = await resolveSpotifyCollection(ref.type, ref.id);
          if (!cancelled) setPreview({ kind: 'collection', collection });
        }
      } catch (err) {
        if (!cancelled && ref.type !== 'track') showToast('error', err.message);
      } finally {
        finished = true;
        if (!cancelled) setPreviewLoading(false);
      }
    };

    const timer = setTimeout(checkPreview, 250);
    return () => {
      cancelled = true;
      clearTimeout(timer);
      if (key && !finished && lastPreviewKeyRef.current === key) lastPreviewKeyRef.current = null;
    };
  }, [url, showToast]);

  // ------------------------------------------------------------
  // Download queue: up to settings.maxParallel tracks at once
  // ------------------------------------------------------------
  const updateJob = useCallback((id, patch) => {
    setJobs((prev) => prev.map((j) => (j.id === id ? { ...j, ...patch } : j)));
  }, []);

  const runJob = async (job) => {
    const hooks = {
      knownTrack: job.knownTrack,
      strictMatch: settingsRef.current.strictMatch,
      onStage: (stage, message) => updateJob(job.id, { stage, message }),
      onProgress: (progress) => updateJob(job.id, { progress }),
      onTrack: (track) => updateJob(job.id, { track }),
    };

    updateJob(job.id, { status: 'running', progress: 4, message: 'Starting…', error: null });

    try {
      let result;
      if (Platform.OS !== 'web') {
        try {
          result = await downloadOnDevice(job.url, hooks);
        } catch (onDeviceErr) {
          if (onDeviceErr?.code === 'NO_EXACT_MATCH') {
            throw onDeviceErr;
          }
          if (!settingsRef.current.cloudFallback) {
            throw onDeviceErr;
          }
          console.warn(
            '[!] On-device extraction failed, falling back to tify-api:',
            onDeviceErr.message
          );
          updateJob(job.id, { message: 'Switching to Cloud API fallback…' });
          result = await downloadViaBackend(job.url, hooks);
        }
      } else {
        // Browsers block cross-origin requests to YouTube (CORS), so web streams via tify-api.
        result = await downloadViaBackend(job.url, hooks);
      }

      const track = result.track || job.knownTrack || null;

      let tagged = false;
      if (Platform.OS !== 'web' && result.localUri && track && settingsRef.current.embedMetadata) {
        updateJob(job.id, { stage: 'tagging', message: 'Embedding cover art & tags…', progress: 96 });
        tagged = await embedTrackMetadata(result.localUri, track, { album: job.album });
      }

      updateJob(job.id, {
        status: 'done',
        progress: 100,
        message: 'Ready!',
        result,
        track,
        tagged,
      });

      addToHistory({
        id: track?.id || job.trackId || job.id,
        title: track?.title || result.fileName,
        artist: track?.artist || 'Spotify Track',
        coverUrl: track?.coverUrl || null,
        durationMs: track?.durationMs || null,
        fileName: result.fileName,
        localUri: result.localUri,
        spotifyUrl: job.url,
        downloadedAt: Date.now(),
      });

      if (Platform.OS === 'web') {
        showToast('success', `Downloaded "${result.fileName}" to your browser downloads`);
      } else if (AppState.currentState !== 'active') {
        TifyDownloadService.showCompleted({
          title: track?.title || result.fileName,
          body: tagged ? 'Tagged .m4a ready to save' : 'Audio ready to save',
        });
      }
    } catch (err) {
      console.error(err);
      updateJob(job.id, {
        status: 'error',
        error: err.message || 'Could not complete download. Check your connection.',
      });
      showToast('error', err.message || 'Could not complete download. Check your connection.');
    }
  };

  // Scheduler: whenever the job list, slot count, or pause state changes, fill free slots.
  useEffect(() => {
    if (paused) return;
    let slots = settings.maxParallel - jobs.filter((j) => j.status === 'running').length;
    for (const job of jobs) {
      if (slots <= 0) break;
      if (job.status === 'queued' && !startedRef.current.has(job.id)) {
        startedRef.current.add(job.id);
        slots--;
        runJob(job);
      }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [jobs, settings.maxParallel, paused]);

  // ------------------------------------------------------------
  // Android foreground service notification sync & actions
  // ------------------------------------------------------------
  useEffect(() => {
    if (!TifyDownloadService.isAvailable) return undefined;
    const sub = TifyDownloadService.addActionListener((event) => {
      const action = event?.action;
      if (action === 'pause') {
        setPaused(true);
      } else if (action === 'resume') {
        setPaused(false);
      } else if (action === 'cancel') {
        setPaused(false);
        setJobs((prev) => prev.filter((j) => j.status !== 'queued'));
        if (!jobsRef.current.some((j) => j.status === 'running')) {
          TifyDownloadService.stop();
        }
      }
    });
    return () => sub.remove();
  }, []);

  useEffect(() => {
    if (!TifyDownloadService.isAvailable) return undefined;

    const runningJobs = jobs.filter((j) => j.status === 'running');
    const queuedCount = jobs.filter((j) => j.status === 'queued').length;
    const activeCount = runningJobs.length;
    const shouldRun = activeCount > 0 || (queuedCount > 0 && !paused);

    if (fgTimerRef.current) {
      clearTimeout(fgTimerRef.current);
      fgTimerRef.current = null;
    }

    if (!shouldRun) {
      TifyDownloadService.stop();
      return undefined;
    }

    const pushUpdate = async () => {
      if (!notifPromptedRef.current) {
        notifPromptedRef.current = true;
        const status = await TifyDownloadService.requestNotificationPermission();
        setNotifPermission(status);
      }
      const primary = runningJobs[0];
      const avgProgress = activeCount
        ? Math.round(runningJobs.reduce((sum, j) => sum + (j.progress || 0), 0) / activeCount)
        : 0;
      const title = primary?.track?.title
        ? `Tify • ${primary.track.title}`
        : `Tify • Downloading ${activeCount || queuedCount}`;
      const bodyParts = [`${activeCount} active`];
      if (queuedCount > 0) bodyParts.push(`${queuedCount} queued`);
      if (paused) bodyParts.push('Paused');
      const body = `${bodyParts.join(' • ')}${activeCount ? ` • ${avgProgress}%` : ''}`;
      lastFgUpdateRef.current = Date.now();
      await TifyDownloadService.startOrUpdate({
        title,
        body,
        progress: avgProgress,
        paused,
      });
    };

    const elapsed = Date.now() - lastFgUpdateRef.current;
    if (elapsed >= 500) {
      pushUpdate();
    } else {
      fgTimerRef.current = setTimeout(pushUpdate, 500 - elapsed);
    }

    return () => {
      if (fgTimerRef.current) {
        clearTimeout(fgTimerRef.current);
        fgTimerRef.current = null;
      }
    };
  }, [jobs, paused]);

  const enqueue = (items) => {
    const active = new Set(
      jobsRef.current
        .filter((j) => j.status === 'queued' || j.status === 'running')
        .map((j) => j.trackId)
    );
    const fresh = items.filter((i) => !active.has(i.trackId));
    if (fresh.length) {
      const newJobs = fresh.map((i) => ({
        ...i,
        id: `job-${++counterRef.current}`,
        status: 'queued',
        progress: 0,
      }));
      setJobs((prev) => [...prev, ...newJobs]);
    }
    return { added: fresh.length, skipped: items.length - fresh.length };
  };

  const triggerDownload = async (overrideUrl) => {
    const target = (typeof overrideUrl === 'string' ? overrideUrl : url).trim();

    if (!target) {
      showToast('error', 'Please paste a Spotify link or 22-char ID first.');
      return;
    }
    if (!looksLikeSpotify(target)) {
      showToast('error', 'That doesn’t look like a valid Spotify link or ID.');
      return;
    }

    setSubmitting(true);
    try {
      const ref = await extractSpotifyRef(target);

      if (isBareSpotifyId(target) && !ref) {
        showToast('error', 'Could not find a Spotify track, album, or playlist for that ID.');
        return;
      }

      if (ref && ref.type !== 'track') {
        const collection =
          preview?.kind === 'collection' &&
          preview.collection.id === ref.id &&
          preview.collection.type === ref.type
            ? preview.collection
            : await resolveSpotifyCollection(ref.type, ref.id);

        const { added, skipped } = enqueue(
          collection.tracks.map((t) => ({
            trackId: t.id,
            url: `https://open.spotify.com/track/${t.id}`,
            knownTrack: { ...t, coverUrl: null },
            collection: collection.name,
            album: ref.type === 'album' ? collection.name : undefined,
          }))
        );
        showToast(
          added ? 'success' : 'info',
          added
            ? `Queued ${added} track${added === 1 ? '' : 's'} from "${collection.name}"` +
                (skipped ? ` (${skipped} already downloading)` : '')
            : 'Those tracks are already downloading.'
        );
      } else {
        const trackUrl = ref ? `https://open.spotify.com/track/${ref.id}` : target;
        const known =
          preview?.kind === 'track' && ref && preview.track.id === ref.id
            ? preview.track
            : undefined;
        const { added } = enqueue([
          { trackId: ref?.id || target, url: trackUrl, knownTrack: known },
        ]);
        if (!added) showToast('info', 'That track is already downloading.');
      }

      setUrl('');
      setPreview(null);
      lastPreviewKeyRef.current = null;
    } catch (err) {
      showToast('error', err.message || 'Could not read that Spotify link.');
    } finally {
      setSubmitting(false);
    }
  };

  // ------------------------------------------------------------
  // Job / history / cache actions
  // ------------------------------------------------------------
  const saveFile = async (localUri, fileName) => {
    try {
      const res = await saveToPhoneStorage(
        localUri,
        fileName,
        fileName.endsWith('.mp3') ? 'audio/mpeg' : 'audio/mp4'
      );
      if (res.savedDirectly) {
        showToast('success', `Saved ${fileName}${savedFolder ? ` to ${savedFolder}` : ''}`);
        return true;
      }
    } catch (err) {
      showToast('error', err.message || 'Could not save file to folder.');
    }
    return false;
  };

  const handleSaveJob = async (job) => {
    if (!job.result?.localUri) return;
    if (await saveFile(job.result.localUri, job.result.fileName)) {
      updateJob(job.id, { saved: true });
    }
  };

  const handleSaveAll = async () => {
    // Sequential on purpose: the first save may ask for a folder, the rest reuse it silently.
    for (const job of jobsRef.current.filter((j) => j.status === 'done' && !j.saved)) {
      await handleSaveJob(job);
    }
  };

  const handleShareJob = async (job) => {
    try {
      await shareFile(job.result?.localUri, job.result?.fileName);
    } catch (err) {
      showToast('error', err.message || 'Could not open the share sheet.');
    }
  };

  const handleRetry = (job) => {
    startedRef.current.delete(job.id);
    updateJob(job.id, { status: 'queued', progress: 0, error: null });
  };

  const handleRemoveJob = (id) => {
    startedRef.current.delete(id);
    setJobs((prev) => prev.filter((j) => j.id !== id || j.status === 'running'));
  };

  const clearFinishedJobs = () => {
    setJobs((prev) => prev.filter((j) => j.status === 'queued' || j.status === 'running'));
  };

  const collectCachedTargets = async () => {
    const targets = new Set();
    history.forEach((h) => h.localUri && targets.add(h.localUri));
    jobsRef.current
      .filter((j) => j.status === 'done' && j.result?.localUri)
      .forEach((j) => targets.add(j.result.localUri));

    const busy = jobsRef.current.some((j) => j.status === 'running' || j.status === 'queued');
    if (Platform.OS !== 'web' && !busy) {
      const files = await listCachedAudio();
      files.forEach((f) => targets.add(f.uri));
    }
    return targets;
  };

  // Settings -> Working copies -> Clear: delete cached files but keep history rows ("File moved" / Again).
  const handleClearWorkingCopies = async () => {
    if (Platform.OS === 'web') return;
    setClearingCache(true);
    try {
      const targets = await collectCachedTargets();
      const { deleted, freedBytes } = await deleteFiles(targets);

      setHistory((prev) =>
        prev.map((item) =>
          item.localUri && targets.has(item.localUri) ? { ...item, localUri: null } : item
        )
      );
      setJobs((prev) =>
        prev.filter(
          (j) => !(j.status === 'done' && j.result?.localUri && targets.has(j.result.localUri))
        )
      );
      await refreshStorageInfo();

      if (deleted > 0) {
        showToast('success', `Freed ${(freedBytes / 1048576).toFixed(1)} MB of cached audio.`);
      } else {
        showToast('info', 'No cached files to clear.');
      }
    } finally {
      setClearingCache(false);
    }
  };

  // Downloader -> Recent downloads -> Clear: forget entries AND delete cached files.
  const clearHistory = async () => {
    let deleted = 0;
    let freedBytes = 0;
    let targets = new Set();

    if (Platform.OS !== 'web') {
      targets = await collectCachedTargets();
      const res = await deleteFiles(targets);
      deleted = res.deleted;
      freedBytes = res.freedBytes;
    }

    setHistory([]);
    setJobs((prev) =>
      prev.filter(
        (j) => !(j.status === 'done' && j.result?.localUri && targets.has(j.result.localUri))
      )
    );
    await refreshStorageInfo();

    if (deleted > 0) {
      showToast(
        'success',
        `Cleared history and freed ${(freedBytes / 1048576).toFixed(1)} MB of cached audio.`
      );
    } else {
      showToast('info', 'History cleared.');
    }
  };

  const handleHistoryAction = async (item) => {
    if (Platform.OS !== 'web' && item.localUri) {
      await saveFile(item.localUri, item.fileName);
      return;
    }
    if (item.spotifyUrl) {
      enqueue([{ trackId: item.id, url: item.spotifyUrl, knownTrack: item }]);
    }
  };

  // ------------------------------------------------------------
  // Derived UI state
  // ------------------------------------------------------------
  const running = jobs.filter((j) => j.status === 'running').length;
  const queued = jobs.filter((j) => j.status === 'queued').length;
  const doneJobs = jobs.filter((j) => j.status === 'done');
  const unsavedCount = doneJobs.filter((j) => !j.saved).length;
  const finishedCount = jobs.filter((j) => j.status === 'done' || j.status === 'error').length;

  const todayUtcKey = new Date().toISOString().slice(0, 10);
  const todayCount = history.filter((item) => {
    if (typeof item.downloadedAt !== 'number') return false;
    return new Date(item.downloadedAt).toISOString().slice(0, 10) === todayUtcKey;
  }).length;

  const collection = preview?.kind === 'collection' ? preview.collection : null;
  const previewTrack = preview?.kind === 'track' ? preview.track : null;
  const collectionTotalMs = collection
    ? collection.tracks.reduce((sum, t) => sum + (t.durationMs || 0), 0)
    : 0;
  const collectionMeta = collection
    ? `${collection.tracks.length} track${collection.tracks.length === 1 ? '' : 's'}${
        collectionTotalMs > 0 ? ` • ${formatDuration(collectionTotalMs)}` : ''
      }`
    : null;
  const buttonLabel = collection
    ? `Download ${collection.type} (${collection.tracks.length} tracks)`
    : 'Download audio (.m4a)';

  const previewEntity = previewTrack || collection;
  const activeNavTab = screen === 'auth' ? null : screen;

  return (
    <SafeAreaView style={styles.safeArea}>
      <StatusBar style={theme.mode === 'dark' ? 'light' : 'dark'} />
      <Toasts toasts={toasts} onDismiss={dismissToast} styles={styles} theme={theme} />

      <ScrollView
        style={styles.flex}
        contentContainerStyle={styles.scrollContent}
        keyboardShouldPersistTaps="handled"
      >
        <View style={styles.page}>
          {screen === 'settings' ? (
            <SettingsScreen
              styles={styles}
              theme={theme}
              settings={settings}
              onUpdateSettings={updateSettings}
              savedFolder={savedFolder}
              cacheStats={cacheStats}
              clearingCache={clearingCache}
              onChangeFolder={handleChangeFolder}
              onClearCache={handleClearWorkingCopies}
              extraUnlocked={extraUnlocked}
              session={session}
              onOpenExtra={() => setScreen('extra')}
              notifPermission={notifPermission}
              onRequestNotifPermission={handleRequestNotifPermission}
              onBack={() => setScreen('downloader')}
              showToast={showToast}
            />
          ) : screen === 'extra' ? (
            <ExtraScreen
              styles={styles}
              theme={theme}
              extraUnlocked={extraUnlocked}
              session={session}
              todayCount={todayCount}
              onToggleExtra={handleToggleExtra}
              onOpenAuth={() => handleOpenAuth('extra')}
              onBack={() => setScreen('downloader')}
              showToast={showToast}
            />
          ) : screen === 'auth' ? (
            <AuthScreen
              styles={styles}
              theme={theme}
              session={session}
              onSignIn={handleSignIn}
              onSignOut={handleSignOut}
              onBack={() => setScreen(authReturnScreen)}
              showToast={showToast}
            />
          ) : (
            <>
              {/* App Header */}
              <View style={styles.header}>
                <View style={styles.headerLeft}>
                  <Image
                    source={theme.mode === 'dark' ? DARK_LOGO : LIGHT_LOGO}
                    style={styles.logoImage}
                    accessibilityLabel="Tify logo"
                  />
                  <View>
                    <Text style={styles.textHeadline}>Tify</Text>
                    <Text style={styles.textMono}>
                      {Platform.OS === 'web'
                        ? 'Cloud API • Spotify → .M4A'
                        : 'On-device Spotify → .M4A'}
                    </Text>
                  </View>
                </View>

                <TouchableOpacity
                  style={styles.iconButton}
                  onPress={toggleTheme}
                  activeOpacity={0.8}
                  accessibilityLabel="Toggle dark or light theme"
                >
                  <Icon
                    name={theme.mode === 'dark' ? 'light-mode' : 'dark-mode'}
                    size={20}
                    color={theme.onSurface}
                  />
                </TouchableOpacity>
              </View>

              {/* Link Input Card */}
              <View style={styles.inputCard}>
                <View style={styles.inputGroup}>
                  <Text style={styles.textLabelSm}>
                    Spotify link or 22-char ID
                  </Text>

                  <View style={styles.inputRow}>
                    <TextInput
                      style={[styles.input, inputFocused && styles.inputFocused]}
                      placeholder="https://open.spotify.com/... or track ID"
                      placeholderTextColor={theme.onSurfaceVariant}
                      keyboardAppearance={theme.mode}
                      value={url}
                      onChangeText={setUrl}
                      onFocus={() => setInputFocused(true)}
                      onBlur={() => setInputFocused(false)}
                      editable={!submitting}
                      autoCapitalize="none"
                      autoCorrect={false}
                      onSubmitEditing={() => !submitting && triggerDownload()}
                    />

                    {url.length > 0 && !submitting ? (
                      <TouchableOpacity
                        style={styles.outlineButton}
                        activeOpacity={0.8}
                        onPress={() => {
                          setUrl('');
                          setPreview(null);
                          lastPreviewKeyRef.current = null;
                        }}
                      >
                        <Text style={styles.outlineButtonText}>Clear</Text>
                      </TouchableOpacity>
                    ) : !submitting ? (
                      <TouchableOpacity
                        style={styles.outlineButton}
                        activeOpacity={0.8}
                        onPress={handlePasteClipboard}
                      >
                        <Text style={styles.outlineButtonText}>Paste</Text>
                      </TouchableOpacity>
                    ) : null}
                  </View>
                </View>

                <TouchableOpacity
                  style={[styles.primaryButton, submitting && styles.primaryButtonDisabled]}
                  onPress={() => triggerDownload()}
                  disabled={submitting}
                  activeOpacity={0.85}
                >
                  {submitting ? (
                    <>
                      <ActivityIndicator color={theme.onPrimary} size="small" />
                      <Text style={styles.primaryButtonText}>Checking link…</Text>
                    </>
                  ) : (
                    <>
                      <Icon name="download" size={20} color={theme.onPrimary} />
                      <Text style={styles.primaryButtonText}>{buttonLabel}</Text>
                    </>
                  )}
                </TouchableOpacity>

                {!submitting && !url ? (
                  <TouchableOpacity
                    style={styles.sampleLink}
                    onPress={() => setUrl('https://open.spotify.com/track/0VjIjW4GlUZAMYd2vXMi3b')}
                  >
                    <Text style={styles.textMono}>Try sample: The Weeknd – Blinding Lights →</Text>
                  </TouchableOpacity>
                ) : null}
              </View>

              {/* Instant Preview Card */}
              {(previewLoading || preview) && (
                <View style={styles.previewCard}>
                  {previewEntity ? (
                    <>
                      {previewEntity.coverUrl ? (
                        <Image source={{ uri: previewEntity.coverUrl }} style={styles.cover64} />
                      ) : (
                        <View style={styles.cover64}>
                          <Icon name="music-note" size={26} color={theme.onSurfaceVariant} />
                        </View>
                      )}

                      <View style={styles.previewInfo}>
                        <View style={styles.rowBetween}>
                          <Text style={[styles.textTitle, styles.flex]} numberOfLines={1}>
                            {previewTrack ? previewTrack.title : collection.name}
                          </Text>
                          <View style={styles.codecBadge}>
                            <Text style={styles.codecBadgeText}>AAC / .M4A</Text>
                          </View>
                        </View>

                        <Text style={styles.textBodySm} numberOfLines={1}>
                          {previewTrack
                            ? previewTrack.artist || 'Spotify track'
                            : `${collection.owner ? `${collection.owner} • ` : ''}${
                                collection.type.charAt(0).toUpperCase() + collection.type.slice(1)
                              }`}
                        </Text>

                        {previewTrack?.durationMs ? (
                          <Text style={styles.textMono}>
                            {formatDuration(previewTrack.durationMs)}
                          </Text>
                        ) : collectionMeta ? (
                          <Text style={styles.textMono}>{collectionMeta}</Text>
                        ) : null}
                      </View>
                    </>
                  ) : (
                    <>
                      <View style={styles.cover64} />
                      <View style={styles.previewInfo}>
                        <View style={[styles.skeletonLine, { width: '75%' }]} />
                        <View style={[styles.skeletonLine, { width: '45%', height: 12 }]} />
                      </View>
                    </>
                  )}
                </View>
              )}

              {/* Active Download Queue */}
              {jobs.length > 0 && (
                <View style={styles.section}>
                  <View style={styles.sectionHeader}>
                    <Text style={styles.textLabelSm}>
                      Downloads • {running} active
                      {queued ? ` • ${queued} queued` : ''}
                      {paused ? ' • paused' : ''}
                    </Text>
                    <View style={styles.sectionActions}>
                      {running > 0 || queued > 0 ? (
                        <TouchableOpacity onPress={() => setPaused((p) => !p)}>
                          <Text style={styles.sectionActionPrimary}>
                            {paused ? 'Resume' : 'Pause'}
                          </Text>
                        </TouchableOpacity>
                      ) : null}
                      {(running > 0 || queued > 0) &&
                      ((Platform.OS !== 'web' && unsavedCount > 1) || finishedCount > 0) ? (
                        <Text style={styles.sectionDot}>•</Text>
                      ) : null}
                      {Platform.OS !== 'web' && unsavedCount > 1 ? (
                        <TouchableOpacity onPress={handleSaveAll}>
                          <Text style={styles.sectionActionPrimary}>
                            Save all ({unsavedCount})
                          </Text>
                        </TouchableOpacity>
                      ) : null}
                      {Platform.OS !== 'web' && unsavedCount > 1 && finishedCount > 0 ? (
                        <Text style={styles.sectionDot}>•</Text>
                      ) : null}
                      {finishedCount > 0 ? (
                        <TouchableOpacity onPress={clearFinishedJobs}>
                          <Text style={styles.sectionActionMuted}>Clear finished</Text>
                        </TouchableOpacity>
                      ) : null}
                    </View>
                  </View>

                  <View style={styles.queueList}>
                    {jobs.map((job) => (
                      <JobRow
                        key={job.id}
                        job={job}
                        styles={styles}
                        theme={theme}
                        onSave={handleSaveJob}
                        onShare={handleShareJob}
                        onRetry={handleRetry}
                        onRemove={handleRemoveJob}
                      />
                    ))}
                  </View>
                </View>
              )}

              {/* Persisted Recent Downloads */}
              {history.length > 0 && (
                <View style={styles.section}>
                  <View style={styles.sectionHeader}>
                    <Text style={styles.textLabelSm}>Recent downloads</Text>
                    <TouchableOpacity onPress={clearHistory}>
                      <Text style={styles.sectionActionMuted}>Clear</Text>
                    </TouchableOpacity>
                  </View>

                  <View style={styles.historyList}>
                    {history.map((item) => {
                      const canSave = Platform.OS !== 'web' && Boolean(item.localUri);
                      const isMissing = Platform.OS !== 'web' && !item.localUri;
                      return (
                        <View key={item.id} style={styles.historyItem}>
                          <View style={styles.historyLeft}>
                            {item.coverUrl ? (
                              <Image source={{ uri: item.coverUrl }} style={styles.cover40} />
                            ) : (
                              <View style={styles.cover40}>
                                <Icon name="music-note" size={18} color={theme.onSurfaceVariant} />
                              </View>
                            )}

                            <View style={styles.historyText}>
                              <Text style={styles.textTitle} numberOfLines={1}>
                                {item.title}
                              </Text>
                              <Text style={styles.textBodySm} numberOfLines={1}>
                                {item.artist} •{' '}
                                {isMissing ? 'File moved' : formatWhen(item.downloadedAt)}
                              </Text>
                            </View>
                          </View>

                          <TouchableOpacity
                            style={styles.historyButton}
                            activeOpacity={0.8}
                            onPress={() => handleHistoryAction(item)}
                          >
                            <Text
                              style={[
                                styles.outlineButtonText,
                                isMissing && { color: theme.primary },
                              ]}
                            >
                              {canSave ? 'Save' : 'Again'}
                            </Text>
                          </TouchableOpacity>
                        </View>
                      );
                    })}
                  </View>
                </View>
              )}

              {/* Footer */}
              <Text style={styles.footerText}>
                {engineUsed} • {settings.maxParallel} slots •{' '}
                {API_BASE_URL.replace(/^https?:\/\//, '')}
              </Text>
            </>
          )}
        </View>
      </ScrollView>

      {activeNavTab ? (
        <BottomNav screen={activeNavTab} onChange={setScreen} styles={styles} theme={theme} />
      ) : null}
    </SafeAreaView>
  );
}
