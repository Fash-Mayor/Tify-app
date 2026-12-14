import React from 'react';
import { Image, Platform, Text, TouchableOpacity, View } from 'react-native';

/**
 * One row of the download queue: cover, title, progress bar, and Save / Share / Retry actions.
 * Progress is shown as a plain width % (cheap enough for several parallel downloads).
 */
export default function JobRow({ job, styles, onSave, onShare, onRetry, onRemove }) {
  const { status, track, progress = 0 } = job;
  const title = track?.title || 'Fetching track info…';
  const artist = track?.artist || 'Spotify Track';

  let subtitle = artist;
  let subStyle = styles.jobSub;
  if (status === 'queued') subtitle = `Queued • ${artist}`;
  else if (status === 'running') subtitle = job.message || 'Working…';
  else if (status === 'error') {
    subtitle = job.error || 'Download failed';
    subStyle = styles.jobSubError;
  } else if (status === 'done') {
    subtitle = job.saved ? 'Saved to your phone' : job.tagged ? 'Ready • tagged with cover art' : 'Ready to save';
  }

  return (
    <View style={styles.jobRow}>
      <View style={styles.jobTop}>
        {track?.coverUrl ? (
          <Image source={{ uri: track.coverUrl }} style={styles.jobCover} />
        ) : (
          <View style={[styles.jobCover, styles.albumArtPlaceholder]}>
            <Text style={{ fontSize: 18 }}>🎵</Text>
          </View>
        )}

        <View style={styles.jobInfo}>
          <Text style={styles.jobTitle} numberOfLines={1}>
            {title}
          </Text>
          <Text style={subStyle} numberOfLines={status === 'error' ? 2 : 1}>
            {job.collection && status !== 'error' ? `${job.collection} • ` : ''}
            {subtitle}
          </Text>
        </View>

        {status === 'running' ? <Text style={styles.jobPercent}>{Math.round(progress)}%</Text> : null}
        {status !== 'running' ? (
          <TouchableOpacity onPress={() => onRemove(job.id)} hitSlop={10}>
            <Text style={styles.jobClose}>✕</Text>
          </TouchableOpacity>
        ) : null}
      </View>

      {status === 'running' ? (
        <View style={styles.progressBarTrack}>
          <View style={[styles.progressBarFill, { width: `${Math.max(2, Math.min(100, progress))}%` }]} />
        </View>
      ) : null}

      {status === 'done' && Platform.OS !== 'web' && job.result?.localUri ? (
        <View style={styles.jobActions}>
          <TouchableOpacity style={styles.savePrimaryBtn} onPress={() => onSave(job)} activeOpacity={0.85}>
            <Text style={styles.savePrimaryBtnText}>
              {job.saved ? '✓ Saved (Tap to Save Copy)' : '⬇ Save to Phone'}
            </Text>
          </TouchableOpacity>
          <TouchableOpacity style={styles.shareSecondaryBtn} onPress={() => onShare(job)}>
            <Text style={styles.shareSecondaryBtnText}>Share</Text>
          </TouchableOpacity>
        </View>
      ) : null}

      {status === 'error' ? (
        <View style={styles.jobActions}>
          <TouchableOpacity style={styles.shareSecondaryBtn} onPress={() => onRetry(job)}>
            <Text style={styles.shareSecondaryBtnText}>↻ Retry</Text>
          </TouchableOpacity>
        </View>
      ) : null}
    </View>
  );
}
