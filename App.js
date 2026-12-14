import React, { useState, useEffect, useRef, useMemo, useCallback } from 'react';
import {
  Text,
  View,
  TextInput,
  TouchableOpacity,
  ActivityIndicator,
  Image,
  Platform,
  ScrollView,
  SafeAreaView,
} from 'react-native';
import { StatusBar } from 'expo-status-bar';
import * as FileSystem from 'expo-file-system/legacy';
import * as Linking from 'expo-linking';
import {
  extractSpotifyRef,
  resolveSpotifyTrackOnDevice,
  resolveSpotifyCollection,
} from './services/spotify';
import {
  API_BASE_URL,
  downloadOnDevice,
  downloadViaBackend,
  saveToPhoneStorage,
  shareFile,
} from './services/downloader';
import { embedTrackMetadata } from './services/tagging';
import { loadJson, saveJson } from './services/storage';
import { palettes } from './services/theme';
import { makeStyles } from './styles';
import Toasts from './components/Toasts';
import JobRow from './components/JobRow';

// How many tracks download at the same time.
const MAX_PARALLEL = 3;
const HISTORY_LIMIT = 30;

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
  return (
    text.includes('spotify.com/') || text.includes('spotify.link/') || text.startsWith('spotify:')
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
  const spotify = text.match(/https?:\/\/(?:open\.spotify\.com|spotify\.link|spoti\.fi)\/\S+/i);
  return (spotify ? spotify[0] : text).trim();
}

export default function App() {
  const [url, setUrl] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [previewLoading, setPreviewLoading] = useState(false);
  const [preview, setPreview] = useState(null); // { kind: 'track', track } | { kind: 'collection', collection }
  const [jobs, setJobs] = useState([]);
  const [history, setHistory] = useState([]);
  const [historyLoaded, setHistoryLoaded] = useState(false);
  const [toasts, setToasts] = useState([]);
  const [themeMode, setThemeMode] = useState('dark');

  const lastPreviewKeyRef = useRef(null);
  const startedRef = useRef(new Set());
  const jobsRef = useRef([]);
  const counterRef = useRef(0);

  const theme = palettes[themeMode] || palettes.dark;
  const styles = useMemo(() => makeStyles(theme), [theme]);
  const engineUsed = Platform.OS === 'web' ? 'Cloud API' : 'On-Device (Residential IP)';

  jobsRef.current = jobs;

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
  // Settings (theme) & persisted "Recent downloads"
  // ------------------------------------------------------------
  useEffect(() => {
    (async () => {
      const settings = await loadJson('settings', {});
      if (settings?.theme && palettes[settings.theme]) setThemeMode(settings.theme);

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
    })();
  }, []);

  useEffect(() => {
    if (historyLoaded) saveJson('history', history);
  }, [history, historyLoaded]);

  const toggleTheme = () => {
    const next = themeMode === 'dark' ? 'light' : 'dark';
    setThemeMode(next);
    saveJson('settings', { theme: next });
  };

  const addToHistory = (item) => {
    setHistory((prev) => [item, ...prev.filter((x) => x.id !== item.id)].slice(0, HISTORY_LIMIT));
  };

  // ------------------------------------------------------------
  // Incoming Spotify links shared to the mobile app
  // ------------------------------------------------------------
  useEffect(() => {
    if (Platform.OS === 'web') return;
    const accept = (raw) => {
      const incoming = normalizeIncomingUrl(raw);
      if (incoming && looksLikeSpotify(incoming)) setUrl(incoming);
    };
    // Cold start: the app was launched by sharing a link to it.
    Linking.getInitialURL().then(accept).catch(() => {});
    const subscription = Linking.addEventListener('url', (event) => accept(event.url));
    return () => subscription.remove();
  }, []);

  // ------------------------------------------------------------
  // Instant on-device preview as soon as a valid link is pasted
  // (single track or whole album / playlist)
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
        if (ref.type === 'track') {
          const track = await resolveSpotifyTrackOnDevice(trimmed);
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
      // Interrupted before finishing: allow the next run to retry this link.
      if (key && !finished && lastPreviewKeyRef.current === key) lastPreviewKeyRef.current = null;
    };
  }, [url, showToast]);

  const handlePasteClipboard = async () => {
    if (Platform.OS === 'web' && typeof navigator !== 'undefined' && navigator.clipboard) {
      try {
        const text = await navigator.clipboard.readText();
        if (text) setUrl(text.trim());
      } catch {
        showToast('info', 'Press Ctrl+V / Cmd+V in the box to paste your link.');
      }
    }
  };

  // ------------------------------------------------------------
  // Download queue: up to MAX_PARALLEL tracks at once
  // ------------------------------------------------------------
  const updateJob = useCallback((id, patch) => {
    setJobs((prev) => prev.map((j) => (j.id === id ? { ...j, ...patch } : j)));
  }, []);

  const runJob = async (job) => {
    const hooks = {
      knownTrack: job.knownTrack,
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
          console.warn('[!] On-device extraction failed, falling back to tify-api:', onDeviceErr.message);
          updateJob(job.id, { message: 'Switching to Cloud API fallback...' });
          result = await downloadViaBackend(job.url, hooks);
        }
      } else {
        // Browsers block cross-origin requests to YouTube (CORS), so web streams via tify-api.
        result = await downloadViaBackend(job.url, hooks);
      }

      const track = result.track || job.knownTrack || null;

      let tagged = false;
      if (Platform.OS !== 'web' && result.localUri && track) {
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
        showToast('success', `Downloaded "${result.fileName}" to your browser downloads!`);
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

  // Scheduler: whenever the job list changes, fill free slots with queued jobs.
  useEffect(() => {
    let slots = MAX_PARALLEL - jobs.filter((j) => j.status === 'running').length;
    for (const job of jobs) {
      if (slots <= 0) break;
      if (job.status === 'queued' && !startedRef.current.has(job.id)) {
        startedRef.current.add(job.id);
        slots--;
        runJob(job);
      }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [jobs]);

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
      showToast('error', 'Please paste a Spotify link first.');
      return;
    }
    if (!looksLikeSpotify(target)) {
      showToast('error', 'That doesn’t look like a valid Spotify link.');
      return;
    }

    setSubmitting(true);
    try {
      const ref = await extractSpotifyRef(target);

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
        const known = preview?.kind === 'track' && ref && preview.track.id === ref.id ? preview.track : undefined;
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
  // Job / history actions
  // ------------------------------------------------------------
  const saveFile = async (localUri, fileName) => {
    try {
      const res = await saveToPhoneStorage(
        localUri,
        fileName,
        fileName.endsWith('.mp3') ? 'audio/mpeg' : 'audio/mp4'
      );
      if (res.savedDirectly) {
        showToast('success', `Saved "${fileName}" to your phone!`);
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

  const collection = preview?.kind === 'collection' ? preview.collection : null;
  const previewTrack = preview?.kind === 'track' ? preview.track : null;
  const buttonLabel = collection
    ? `Download ${collection.type} (${collection.tracks.length} tracks)`
    : 'Download Audio (.m4a)';

  return (
    <SafeAreaView style={styles.safeArea}>
      <StatusBar style={theme.mode === 'dark' ? 'light' : 'dark'} />
      <Toasts toasts={toasts} onDismiss={dismissToast} styles={styles} />

      <ScrollView contentContainerStyle={styles.scrollContent} keyboardShouldPersistTaps="handled">
        <View style={styles.ambientGlow} pointerEvents="none" />

        <View style={styles.mainWrapper}>
          {/* Header / Branding */}
          <View style={styles.header}>
            <View style={styles.titleRow}>
              <View style={styles.logoCircle}>
                <Text style={styles.logoIcon}>♫</Text>
              </View>
              <View>
                <Text style={styles.title}>Tify</Text>
                <Text style={styles.subtitle}>Tify • Spotify Downloader</Text>
              </View>
            </View>
            <TouchableOpacity
              style={styles.themeToggle}
              onPress={toggleTheme}
              accessibilityLabel="Toggle dark and light mode"
            >
              <Text style={styles.themeToggleText}>{theme.mode === 'dark' ? '☀️' : '🌙'}</Text>
            </TouchableOpacity>
          </View>

          {/* Main Input Card */}
          <View style={styles.card}>
            <Text style={styles.inputLabel}>SPOTIFY TRACK, ALBUM OR PLAYLIST LINK</Text>

            <View style={styles.inputRow}>
              <TextInput
                style={styles.input}
                placeholder="https://open.spotify.com/track/..."
                placeholderTextColor={theme.textFaint}
                keyboardAppearance={theme.mode}
                value={url}
                onChangeText={setUrl}
                editable={!submitting}
                autoCapitalize="none"
                autoCorrect={false}
                onSubmitEditing={() => !submitting && triggerDownload()}
              />

              {url.length > 0 && !submitting ? (
                <TouchableOpacity
                  style={styles.inlineActionBtn}
                  onPress={() => {
                    setUrl('');
                    setPreview(null);
                    lastPreviewKeyRef.current = null;
                  }}
                >
                  <Text style={styles.inlineActionText}>Clear</Text>
                </TouchableOpacity>
              ) : Platform.OS === 'web' && !submitting ? (
                <TouchableOpacity style={styles.inlineActionBtn} onPress={handlePasteClipboard}>
                  <Text style={styles.inlineActionText}>Paste</Text>
                </TouchableOpacity>
              ) : null}
            </View>

            <TouchableOpacity
              style={[styles.primaryButton, submitting && styles.primaryButtonDisabled]}
              onPress={() => triggerDownload()}
              disabled={submitting}
              activeOpacity={0.85}
            >
              {submitting ? (
                <View style={styles.buttonLoadingRow}>
                  <ActivityIndicator color={theme.onAccent} size="small" />
                  <Text style={styles.primaryButtonText}>Checking link...</Text>
                </View>
              ) : (
                <Text style={styles.primaryButtonText}>{buttonLabel}</Text>
              )}
            </TouchableOpacity>

            {!submitting && !url && (
              <TouchableOpacity
                style={styles.samplePill}
                onPress={() => setUrl('https://open.spotify.com/track/0VjIjW4GlUZAMYd2vXMi3b')}
              >
                <Text style={styles.samplePillText}>
                  Try sample link: The Weeknd – Blinding Lights →
                </Text>
              </TouchableOpacity>
            )}
          </View>

          {/* Live preview of the pasted link */}
          {(previewLoading || preview) && (
            <View style={styles.trackCard}>
              {previewTrack || collection ? (
                <View style={styles.trackPreviewRow}>
                  {(previewTrack || collection).coverUrl ? (
                    <Image
                      source={{ uri: (previewTrack || collection).coverUrl }}
                      style={styles.albumArt}
                    />
                  ) : (
                    <View style={[styles.albumArt, styles.albumArtPlaceholder]}>
                      <Text style={styles.albumArtPlaceholderIcon}>💿</Text>
                    </View>
                  )}

                  <View style={styles.trackMetaInfo}>
                    <View style={styles.formatBadgeRow}>
                      <View style={styles.formatPill}>
                        <Text style={styles.formatPillText}>
                          {collection ? collection.type.toUpperCase() : 'AAC / .M4A'}
                        </Text>
                      </View>
                      {previewTrack?.durationMs ? (
                        <Text style={styles.durationText}>{formatDuration(previewTrack.durationMs)}</Text>
                      ) : null}
                    </View>

                    <Text style={styles.trackTitle} numberOfLines={2}>
                      {previewTrack ? previewTrack.title : collection.name}
                    </Text>
                    <Text style={styles.trackArtist} numberOfLines={1}>
                      {previewTrack
                        ? previewTrack.artist || 'Spotify Track'
                        : `${collection.owner ? collection.owner + ' • ' : ''}${collection.tracks.length} tracks`}
                    </Text>
                  </View>
                </View>
              ) : (
                <View style={styles.skeletonRow}>
                  <View style={styles.skeletonArt} />
                  <View style={styles.skeletonTextCol}>
                    <View style={styles.skeletonLineWide} />
                    <View style={styles.skeletonLineShort} />
                  </View>
                </View>
              )}
            </View>
          )}

          {/* Download queue (parallel downloads) */}
          {jobs.length > 0 && (
            <View style={styles.queueSection}>
              <View style={styles.sectionHeader}>
                <Text style={styles.sectionTitle}>
                  DOWNLOADS • {running} ACTIVE{queued ? ` • ${queued} QUEUED` : ''}
                </Text>
                <View style={styles.sectionActions}>
                  {Platform.OS !== 'web' && unsavedCount > 1 ? (
                    <TouchableOpacity onPress={handleSaveAll}>
                      <Text style={styles.sectionAction}>Save all ({unsavedCount})</Text>
                    </TouchableOpacity>
                  ) : null}
                  {finishedCount > 0 ? (
                    <TouchableOpacity onPress={clearFinishedJobs}>
                      <Text style={styles.sectionActionMuted}>Clear finished</Text>
                    </TouchableOpacity>
                  ) : null}
                </View>
              </View>

              {jobs.map((job) => (
                <JobRow
                  key={job.id}
                  job={job}
                  styles={styles}
                  onSave={handleSaveJob}
                  onShare={handleShareJob}
                  onRetry={handleRetry}
                  onRemove={handleRemoveJob}
                />
              ))}
            </View>
          )}

          {/* Recent Downloads (persisted across restarts) */}
          {history.length > 0 && (
            <View style={styles.historySection}>
              <View style={styles.sectionHeader}>
                <Text style={styles.sectionTitle}>RECENT DOWNLOADS</Text>
                <TouchableOpacity onPress={() => setHistory([])}>
                  <Text style={styles.sectionActionMuted}>Clear</Text>
                </TouchableOpacity>
              </View>

              {history.map((item) => (
                <View key={item.id} style={styles.historyItem}>
                  {item.coverUrl ? (
                    <Image source={{ uri: item.coverUrl }} style={styles.historyCover} />
                  ) : (
                    <View style={[styles.historyCover, styles.albumArtPlaceholder]}>
                      <Text style={{ fontSize: 16 }}>🎵</Text>
                    </View>
                  )}

                  <View style={styles.historyInfo}>
                    <Text style={styles.historyTrackTitle} numberOfLines={1}>
                      {item.title}
                    </Text>
                    <Text style={styles.historyTrackSub} numberOfLines={1}>
                      {item.artist} • {formatWhen(item.downloadedAt)}
                    </Text>
                  </View>

                  <TouchableOpacity
                    style={styles.historyActionBtn}
                    onPress={() => handleHistoryAction(item)}
                  >
                    <Text style={styles.historyActionText}>
                      {Platform.OS !== 'web' && item.localUri ? 'Save' : 'Again'}
                    </Text>
                  </TouchableOpacity>
                </View>
              ))}
            </View>
          )}

          {/* Footer info */}
          <View style={styles.footer}>
            <Text style={styles.footerText}>
              Mode: {engineUsed} • Up to {MAX_PARALLEL} at once • Fallback:{' '}
              {API_BASE_URL.replace(/^https?:\/\//, '')}
            </Text>
          </View>
        </View>
      </ScrollView>
    </SafeAreaView>
  );
}
