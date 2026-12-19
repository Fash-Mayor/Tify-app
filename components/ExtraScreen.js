import React from 'react';
import { Text, TouchableOpacity, View } from 'react-native';
import Icon from './Icon';

const FEATURES = [
  {
    icon: 'all-inclusive',
    title: 'Unlimited daily tracks',
    subtitle: 'No daily cap or midnight cooldown',
  },
  {
    icon: 'queue-music',
    title: 'Full albums & playlists',
    subtitle: 'Queue entire collections in one tap',
  },
  {
    icon: 'bolt',
    title: 'Parallel downloads + background',
    subtitle: 'Continues when minimized with live notification',
  },
  {
    icon: 'album',
    title: '.M4A metadata & cover art',
    subtitle: 'Embeds title, artist, album, and artwork',
  },
];

/**
 * Tify Extra screen (adapted from tier.html).
 * Preview build: non-blocking, no billing backend, no download limits enforced.
 */
export default function ExtraScreen({
  styles,
  theme,
  extraUnlocked,
  session,
  todayCount,
  onToggleExtra,
  onOpenAuth,
  onBack,
  showToast,
}) {
  const barPct = Math.min(100, (todayCount / 5) * 100);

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
            <Text style={styles.textHeadline}>Tify Extra</Text>
            <Text style={styles.textMono}>Free tier &amp; lifetime unlock</Text>
          </View>
        </View>

        <View style={extraUnlocked ? styles.codecBadge : styles.pillBadge}>
          <Text style={extraUnlocked ? styles.codecBadgeText : styles.textMono}>
            {extraUnlocked ? 'EXTRA ACTIVE' : 'FREE PLAN'}
          </Text>
        </View>
      </View>

      {/* Daily Activity Card */}
      <View style={styles.quotaCard}>
        <View style={styles.rowBetween}>
          <View style={styles.headerLeft}>
            <Icon name="hourglass-bottom" size={20} color={theme.secondary} />
            <Text style={styles.textTitle}>Daily activity</Text>
          </View>
          <Text style={styles.textMonoSecondary}>
            {todayCount} track{todayCount === 1 ? '' : 's'} today
          </Text>
        </View>

        <View style={styles.progressTrack}>
          <View style={[styles.progressFill, { width: `${barPct}%` }]} />
        </View>

        <Text style={styles.textBodySm}>
          Preview build — no download limits or feature locks are enforced yet.
        </Text>
      </View>

      {/* Lifetime Extra Plan Card */}
      <View style={styles.extraCard}>
        <View style={styles.settingsText}>
          <View style={styles.codecBadge}>
            <Text style={styles.codecBadgeText}>ONE-TIME PURCHASE</Text>
          </View>
          <Text style={[styles.displayMobile, { marginTop: 4 }]}>Lifetime Extra</Text>
          <Text style={styles.textBodySm}>
            No subscription. Pay once and keep it forever.
          </Text>
        </View>

        <View style={styles.featureList}>
          {FEATURES.map((feat) => (
            <View key={feat.title} style={styles.featureRow}>
              <Icon name={feat.icon} size={20} color={theme.secondary} />
              <View style={styles.settingsText}>
                <Text style={styles.textTitle}>{feat.title}</Text>
                <Text style={styles.textBodySm}>{feat.subtitle}</Text>
              </View>
            </View>
          ))}
        </View>

        <TouchableOpacity
          style={extraUnlocked ? styles.secondaryButton : styles.primaryButton}
          onPress={onToggleExtra}
          activeOpacity={0.85}
        >
          <Icon
            name={extraUnlocked ? 'check-circle' : 'workspace-premium'}
            size={20}
            color={extraUnlocked ? theme.onSecondary : theme.onPrimary}
          />
          <Text style={extraUnlocked ? styles.secondaryButtonText : styles.primaryButtonText}>
            {extraUnlocked ? 'Lifetime Extra active ✓' : 'Unlock Lifetime Extra'}
          </Text>
        </TouchableOpacity>
      </View>

      {/* Account & Restore Actions */}
      <View style={styles.section}>
        <View style={styles.twoColRow}>
          <TouchableOpacity
            style={[styles.outlineButton, styles.flex]}
            activeOpacity={0.8}
            onPress={() =>
              showToast('info', 'Purchase restore will be available once billing is connected.')
            }
          >
            <Text style={styles.outlineButtonText}>Restore purchase</Text>
          </TouchableOpacity>
          <TouchableOpacity
            style={[styles.outlineButton, styles.flex]}
            activeOpacity={0.8}
            onPress={onOpenAuth}
          >
            <Text style={[styles.outlineButtonText, { color: theme.secondary }]}>
              {session ? 'Account' : 'Sign in to sync'}
            </Text>
          </TouchableOpacity>
        </View>
        <Text style={styles.footerText}>
          Preview mode • Billing &amp; sync are not wired to a backend yet.
        </Text>
      </View>
    </>
  );
}
