import React, { useState } from 'react';
import {
  ActivityIndicator,
  Platform,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import * as Updates from 'expo-updates';
import appConfig from '../app.json';
import Icon from './Icon';

const appVersion = appConfig?.expo?.version || '1.0.0';

function SwitchRow({ title, subtitle, value, onToggle, styles, theme, withBorder }) {
  return (
    <View style={[styles.settingsRow, withBorder && styles.settingsRowBorder]}>
      <View style={styles.settingsText}>
        <Text style={styles.textTitle}>{title}</Text>
        <Text style={styles.textBodySm}>{subtitle}</Text>
      </View>
      <TouchableOpacity
        accessibilityRole="switch"
        accessibilityLabel={`Toggle ${title}`}
        accessibilityState={{ checked: value }}
        activeOpacity={0.85}
        onPress={onToggle}
        style={[
          styles.switchTrack,
          value && styles.switchTrackOn,
          { alignItems: value ? 'flex-end' : 'flex-start' },
        ]}
      >
        <View style={[styles.switchThumb, value && styles.switchThumbOn]} />
      </TouchableOpacity>
    </View>
  );
}

/**
 * Settings & Preferences screen following the "Tify Utilitarian Audio" design system
 * and reads/stitch_tify_spotify_audio_downloader/tify_settings_preferences/code.html.
 */
export default function SettingsScreen({
  styles,
  theme,
  settings,
  onUpdateSettings,
  savedFolder,
  cacheStats,
  clearingCache,
  onChangeFolder,
  onClearCache,
  extraUnlocked,
  session,
  onOpenExtra,
  notifPermission,
  onRequestNotifPermission,
  onBack,
  showToast,
}) {
  const isDevOrWeb = __DEV__ || Platform.OS === 'web';
  const [checkingUpdate, setCheckingUpdate] = useState(false);
  const [updateStatus, setUpdateStatus] = useState(isDevOrWeb ? 'Dev mode' : 'Up to date');

  const channelLabel = Updates.channel || (__DEV__ ? 'development' : 'production');
  const runtimeLabel = Updates.runtimeVersion || appVersion;

  const saveFolderText =
    Platform.OS === 'android'
      ? savedFolder || 'Not selected yet'
      : Platform.OS === 'ios'
        ? 'iOS Files / Share Sheet'
        : 'Browser Downloads';

  const workingCopiesText =
    Platform.OS === 'web'
      ? 'Not cached in browser'
      : cacheStats.count === 0
        ? '0.0 MB • No cached files'
        : `${(cacheStats.bytes / 1048576).toFixed(1)} MB • ${cacheStats.count} cached file${
            cacheStats.count === 1 ? '' : 's'
          }`;

  const clearDisabled = Platform.OS === 'web' || cacheStats.count === 0 || clearingCache;

  const handleCheckUpdate = async () => {
    if (Platform.OS === 'web' || __DEV__) {
      showToast('info', 'OTA update checks only run in installed builds.');
      return;
    }

    setCheckingUpdate(true);
    setUpdateStatus('Checking…');
    try {
      const check = await Updates.checkForUpdateAsync();
      if (check.isAvailable) {
        setUpdateStatus('Downloading…');
        await Updates.fetchUpdateAsync();
        showToast('success', 'Update ready — restarting…');
        await Updates.reloadAsync();
      } else {
        setUpdateStatus('Up to date');
        showToast('info', 'You are on the latest update.');
      }
    } catch (err) {
      setUpdateStatus('Check failed');
      showToast('error', err?.message || 'Could not check for updates.');
    } finally {
      setCheckingUpdate(false);
    }
  };

  return (
    <>
      {/* Contextual Header */}
      <View style={styles.header}>
        <View style={styles.headerLeft}>
          <TouchableOpacity
            style={styles.iconButton}
            onPress={onBack}
            activeOpacity={0.8}
            accessibilityLabel="Back to downloader"
          >
            <Icon name="arrow-back" size={20} color={theme.onSurface} />
          </TouchableOpacity>
          <View>
            <Text style={styles.textHeadline}>Settings</Text>
            <Text style={styles.textMono}>Theme, storage &amp; engine</Text>
          </View>
        </View>

        <View style={styles.versionChip}>
          <Text style={styles.textMono}>v{appVersion}</Text>
        </View>
      </View>

      {/* Section 0: Plan & Tify Extra */}
      <View style={styles.section}>
        <Text style={styles.textLabelSm}>Plan</Text>
        <TouchableOpacity
          style={styles.planBannerCard}
          onPress={onOpenExtra}
          activeOpacity={0.85}
          accessibilityLabel="Open Tify Extra"
        >
          <View style={[styles.headerLeft, styles.flex]}>
            <View style={styles.logoBox}>
              <Icon name="workspace-premium" size={20} color={theme.onPrimary} />
            </View>
            <View style={styles.settingsText}>
              <Text style={styles.textTitle}>Tify Extra</Text>
              <Text style={styles.textBodySm} numberOfLines={1}>
                {extraUnlocked ? 'Lifetime Extra active' : 'Preview • No limits enforced'}
                {session?.email ? ` • ${session.email}` : ''}
              </Text>
            </View>
          </View>
          <Icon name="chevron-right" size={22} color={theme.onSurfaceVariant} />
        </TouchableOpacity>
      </View>

      {/* Section 1: Appearance */}
      <View style={styles.section}>
        <Text style={styles.textLabelSm}>Appearance</Text>
        <View style={styles.themeCard}>
          <View style={styles.settingsText}>
            <Text style={styles.textTitle}>Color theme</Text>
            <Text style={styles.textBodySm}>
              {Platform.OS === 'android'
                ? 'Saved locally. App icon updates when you leave Tify.'
                : 'Saved locally across app launches.'}
            </Text>
          </View>

          <View style={styles.themeGrid} accessibilityRole="radiogroup">
            <TouchableOpacity
              style={[
                styles.themeOption,
                settings.theme === 'light' && styles.themeOptionActive,
              ]}
              onPress={() => onUpdateSettings({ theme: 'light' })}
              activeOpacity={0.8}
              accessibilityRole="radio"
              accessibilityState={{ checked: settings.theme === 'light' }}
            >
              <Icon name="light-mode" size={20} color={theme.onSurface} />
              <Text style={styles.textLabelLg}>Light</Text>
            </TouchableOpacity>

            <TouchableOpacity
              style={[
                styles.themeOption,
                settings.theme === 'dark' && styles.themeOptionActive,
              ]}
              onPress={() => onUpdateSettings({ theme: 'dark' })}
              activeOpacity={0.8}
              accessibilityRole="radio"
              accessibilityState={{ checked: settings.theme === 'dark' }}
            >
              <Icon name="dark-mode" size={20} color={theme.onSurface} />
              <Text style={styles.textLabelLg}>Dark</Text>
            </TouchableOpacity>

            <TouchableOpacity
              style={[
                styles.themeOption,
                settings.theme === 'system' && styles.themeOptionActive,
              ]}
              onPress={() => onUpdateSettings({ theme: 'system' })}
              activeOpacity={0.8}
              accessibilityRole="radio"
              accessibilityState={{ checked: settings.theme === 'system' }}
            >
              <Icon name="smartphone" size={20} color={theme.onSurface} />
              <Text style={styles.textLabelLg}>System</Text>
            </TouchableOpacity>
          </View>
        </View>
      </View>

      {/* Section 2: Storage & Saving */}
      <View style={styles.section}>
        <Text style={styles.textLabelSm}>Storage &amp; saving</Text>
        <View style={styles.settingsGroup}>
          <View style={styles.settingsRow}>
            <View style={styles.settingsText}>
              <Text style={styles.textTitle}>Save folder</Text>
              <Text style={styles.textMonoSecondary} numberOfLines={1}>
                {saveFolderText}
              </Text>
            </View>
            {Platform.OS === 'android' ? (
              <TouchableOpacity
                style={styles.outlineButton}
                onPress={onChangeFolder}
                activeOpacity={0.8}
              >
                <Text style={styles.outlineButtonText}>Change</Text>
              </TouchableOpacity>
            ) : null}
          </View>

          <View style={[styles.settingsRow, styles.settingsRowBorder]}>
            <View style={styles.settingsText}>
              <Text style={styles.textTitle}>Working copies</Text>
              <Text style={styles.textBodySm}>{workingCopiesText}</Text>
            </View>
            <TouchableOpacity
              style={[styles.dangerButton, clearDisabled && { opacity: 0.45 }]}
              onPress={onClearCache}
              disabled={clearDisabled}
              activeOpacity={0.8}
            >
              {clearingCache ? (
                <ActivityIndicator size="small" color={theme.error} />
              ) : (
                <Text style={styles.dangerButtonText}>Clear</Text>
              )}
            </TouchableOpacity>
          </View>
        </View>
      </View>

      {/* Section 3: Engine & Tagging */}
      <View style={styles.section}>
        <Text style={styles.textLabelSm}>Engine &amp; tagging</Text>
        <View style={styles.settingsGroup}>
          <SwitchRow
            title="Embed .M4A metadata"
            subtitle="Title, artist, album & cover art"
            value={settings.embedMetadata}
            onToggle={() => onUpdateSettings({ embedMetadata: !settings.embedMetadata })}
            styles={styles}
            theme={theme}
          />
          <SwitchRow
            title="Strict song matching"
            subtitle="Only download when title, artist & duration match"
            value={settings.strictMatch}
            onToggle={() => onUpdateSettings({ strictMatch: !settings.strictMatch })}
            styles={styles}
            theme={theme}
            withBorder
          />
          <SwitchRow
            title="Cloud API fallback"
            subtitle="Retry via tify-api if on-device fails"
            value={settings.cloudFallback}
            onToggle={() => onUpdateSettings({ cloudFallback: !settings.cloudFallback })}
            styles={styles}
            theme={theme}
            withBorder
          />
          <SwitchRow
            title="Clipboard auto-detect"
            subtitle="Detect Spotify links & 22-char IDs"
            value={settings.clipboardAutoDetect}
            onToggle={() =>
              onUpdateSettings({ clipboardAutoDetect: !settings.clipboardAutoDetect })
            }
            styles={styles}
            theme={theme}
            withBorder
          />
          {Platform.OS === 'android' ? (
            <View style={[styles.settingsRow, styles.settingsRowBorder]}>
              <View style={styles.settingsText}>
                <Text style={styles.textTitle}>Background notifications</Text>
                <Text style={styles.textBodySm}>Android foreground service (dataSync)</Text>
              </View>
              {notifPermission === 'granted' ? (
                <View style={styles.codecBadge}>
                  <Text style={styles.codecBadgeText}>Granted</Text>
                </View>
              ) : (
                <TouchableOpacity
                  style={styles.outlineButton}
                  onPress={onRequestNotifPermission}
                  activeOpacity={0.8}
                >
                  <Text style={styles.outlineButtonText}>Allow</Text>
                </TouchableOpacity>
              )}
            </View>
          ) : null}
          <View style={[styles.settingsRow, styles.settingsRowBorder]}>
            <View style={styles.settingsText}>
              <Text style={styles.textTitle}>Parallel downloads</Text>
              <Text style={styles.textBodySm}>Max concurrent queue slots</Text>
            </View>
            <TouchableOpacity
              style={styles.chipValue}
              activeOpacity={0.8}
              onPress={() =>
                onUpdateSettings({
                  maxParallel: settings.maxParallel >= 4 ? 1 : settings.maxParallel + 1,
                })
              }
              accessibilityLabel="Cycle parallel download slots"
            >
              <Text style={styles.textMono}>
                {settings.maxParallel} slot{settings.maxParallel === 1 ? '' : 's'}
              </Text>
            </TouchableOpacity>
          </View>
        </View>
      </View>

      {/* Section 4: Updates */}
      <View style={styles.section}>
        <Text style={styles.textLabelSm}>Updates</Text>
        <View style={styles.settingsGroup}>
          <View style={styles.settingsRow}>
            <View style={styles.settingsText}>
              <Text style={styles.textTitle} numberOfLines={1}>
                OTA channel: {channelLabel}
              </Text>
              <Text style={styles.textMono} numberOfLines={1}>
                Runtime {runtimeLabel} • {updateStatus}
              </Text>
            </View>
            <TouchableOpacity
              style={styles.outlineButton}
              onPress={handleCheckUpdate}
              disabled={checkingUpdate}
              activeOpacity={0.8}
            >
              {checkingUpdate ? (
                <ActivityIndicator size="small" color={theme.onSurface} />
              ) : (
                <Text style={styles.outlineButtonText}>Check</Text>
              )}
            </TouchableOpacity>
          </View>
        </View>
      </View>
    </>
  );
}
