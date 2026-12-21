import React from 'react';
import { Image, Platform, Text, TouchableOpacity, View } from 'react-native';
import Icon from './Icon';

function Cover({ uri, styles, theme, dim }) {
  if (uri) {
    return <Image source={{ uri }} style={[styles.cover48, dim && { opacity: 0.8 }]} />;
  }
  return (
    <View style={styles.cover48}>
      <Icon name="music-note" size={22} color={theme.onSurfaceVariant} />
    </View>
  );
}

/**
 * One queue row, following the design system's card variants:
 * done (Save / Share), running (progress bar), queued (muted), error (Retry).
 */
export default function JobRow({ job, styles, theme, onSave, onShare, onRetry, onRemove }) {
  const { status, track, progress = 0 } = job;
  const title = track?.title || 'Fetching track info…';
  const artist = track?.artist || 'Spotify track';
  const pct = `${Math.round(progress)}%`;
  const collectionPrefix = job.collection ? `${job.collection} • ` : '';

  if (status === 'queued') {
    return (
      <View style={[styles.jobCard, styles.jobCardQueued]}>
        <Cover uri={track?.coverUrl} styles={styles} theme={theme} dim />
        <View style={styles.jobInfo}>
          <View style={styles.rowBetween}>
            <Text style={[styles.textTitle, styles.flex]} numberOfLines={1}>
              {title}
            </Text>
            <Text style={styles.textMono}>Queued</Text>
          </View>
          <Text style={styles.textBodySm} numberOfLines={1}>
            {collectionPrefix}
            {artist} • Waiting for slot
          </Text>
        </View>
        <TouchableOpacity onPress={() => onRemove(job.id)} hitSlop={10} accessibilityLabel="Remove from queue">
          <Icon name="close" size={18} color={theme.onSurfaceVariant} />
        </TouchableOpacity>
      </View>
    );
  }

  const isError = status === 'error';
  const isDone = status === 'done';

  let subtitle = job.message || 'Working…';
  if (isError) subtitle = job.error || 'Download failed';
  else if (isDone) {
    if (job.result?.match && job.result.match.exact === false) {
      subtitle = `Closest match: ${job.result.match.title}${
        job.result.match.artists?.length ? ' — ' + job.result.match.artists.join(', ') : ''
      }`;
    } else {
      subtitle = job.saved
        ? 'Saved to your phone'
        : job.tagged
          ? 'Ready • tagged with cover art'
          : 'Ready to save';
    }
  }

  return (
    <View style={[styles.jobCard, isError && styles.jobCardError]}>
      <View style={styles.jobTop}>
        <Cover uri={track?.coverUrl} styles={styles} theme={theme} />
        <View style={styles.jobInfo}>
          <View style={styles.rowBetween}>
            <Text style={[styles.textTitle, styles.flex]} numberOfLines={1}>
              {title}
            </Text>
            {status === 'running' ? <Text style={styles.textMonoPrimary}>{pct}</Text> : null}
            {isDone ? <Text style={styles.textMonoSecondary}>100%</Text> : null}
            {status !== 'running' ? (
              <TouchableOpacity onPress={() => onRemove(job.id)} hitSlop={10} accessibilityLabel="Remove">
                <Icon name="close" size={18} color={theme.onSurfaceVariant} />
              </TouchableOpacity>
            ) : null}
          </View>
          <Text style={isError ? styles.textError : styles.textBodySm} numberOfLines={isError ? 2 : 1}>
            {isError ? '' : collectionPrefix}
            {subtitle}
          </Text>
        </View>
      </View>

      {status === 'running' ? (
        <View
          style={styles.progressTrack}
          accessibilityRole="progressbar"
          accessibilityValue={{ min: 0, max: 100, now: Math.round(progress) }}
        >
          <View style={[styles.progressFill, { width: `${Math.max(2, Math.min(100, progress))}%` }]} />
        </View>
      ) : null}

      {isDone && Platform.OS !== 'web' && job.result?.localUri ? (
        <View style={styles.actionsRow}>
          <TouchableOpacity style={styles.secondaryButton} onPress={() => onSave(job)} activeOpacity={0.85}>
            <Icon name="download-done" size={16} color={theme.onSecondary} />
            <Text style={styles.secondaryButtonText}>{job.saved ? 'Saved • save copy' : 'Save'}</Text>
          </TouchableOpacity>
          <TouchableOpacity style={styles.smallOutlineButton} onPress={() => onShare(job)} activeOpacity={0.85}>
            <Icon name="ios-share" size={16} color={theme.onSurface} />
            <Text style={styles.outlineButtonText}>Share</Text>
          </TouchableOpacity>
        </View>
      ) : null}

      {isError ? (
        <View style={styles.actionsRow}>
          <TouchableOpacity style={styles.smallOutlineButton} onPress={() => onRetry(job)} activeOpacity={0.85}>
            <Icon name="refresh" size={16} color={theme.onSurface} />
            <Text style={styles.outlineButtonText}>Retry</Text>
          </TouchableOpacity>
        </View>
      ) : null}
    </View>
  );
}
