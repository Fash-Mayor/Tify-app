import React, { useState } from 'react';
import { Text, TextInput, TouchableOpacity, View } from 'react-native';
import Icon from './Icon';

/**
 * Local mock Sign in screen (adapted from auth.html).
 * No Supabase or backend yet: signs in locally and persists session via expo-secure-store.
 */
export default function AuthScreen({
  styles,
  theme,
  session,
  onSignIn,
  onSignOut,
  onBack,
  showToast,
}) {
  const [email, setEmail] = useState('');
  const [magicSentEmail, setMagicSentEmail] = useState(null);

  const handleGoogleSignIn = () => {
    onSignIn({ email: 'google-user@tify.local', provider: 'google' });
  };

  const handleMagicLink = () => {
    const trimmed = email.trim();
    if (!trimmed || !trimmed.includes('@')) {
      showToast('error', 'Enter a valid email address first.');
      return;
    }
    setMagicSentEmail(trimmed);
    onSignIn({ email: trimmed, provider: 'magic-link' });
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
            accessibilityLabel="Back"
          >
            <Icon name="arrow-back" size={20} color={theme.onSurface} />
          </TouchableOpacity>
          <View>
            <Text style={styles.textHeadline}>Sign in</Text>
            <Text style={styles.textMono}>Sync quota &amp; Lifetime Extra</Text>
          </View>
        </View>
      </View>

      {session ? (
        <View style={styles.extraCard}>
          <View style={styles.settingsText}>
            <View style={[styles.logoBox, { marginBottom: 8 }]}>
              <Icon name="verified-user" size={22} color={theme.onPrimary} />
            </View>
            <Text style={styles.displayMobile}>Signed in</Text>
            <Text style={styles.bodyMd}>{session.email}</Text>
            <Text style={styles.textMono}>
              Provider: {session.provider} (local preview)
            </Text>
          </View>

          <TouchableOpacity
            style={styles.outlineButton}
            onPress={onSignOut}
            activeOpacity={0.85}
          >
            <Icon name="logout" size={18} color={theme.onSurface} />
            <Text style={[styles.outlineButtonText, { marginLeft: 8 }]}>Sign out</Text>
          </TouchableOpacity>
        </View>
      ) : (
        <View style={styles.inputCard}>
          <View style={styles.settingsText}>
            <View style={[styles.logoBox, { marginBottom: 8 }]}>
              <Icon name="verified-user" size={22} color={theme.onPrimary} />
            </View>
            <Text style={styles.displayMobile}>Keep your access</Text>
            <Text style={styles.bodyMd}>
              Sign in to link your Lifetime Extra unlock and daily track allowance across reinstalls.
            </Text>
          </View>

          {/* Google Sign-In (local mock) */}
          <TouchableOpacity
            style={[styles.outlineButton, { paddingVertical: 12 }]}
            onPress={handleGoogleSignIn}
            activeOpacity={0.85}
          >
            <Icon name="account-circle" size={20} color={theme.primary} />
            <Text style={[styles.outlineButtonText, { marginLeft: 8 }]}>
              Continue with Google
            </Text>
          </TouchableOpacity>

          <View style={styles.dividerRow}>
            <View style={styles.dividerLine} />
            <Text style={styles.textMono}>OR MAGIC LINK</Text>
            <View style={styles.dividerLine} />
          </View>

          {/* Email Magic Link (local mock) */}
          <View style={styles.inputGroup}>
            <Text style={styles.textLabelSm}>Email address</Text>
            <View style={styles.inputWithIcon}>
              <Icon name="mail" size={18} color={theme.onSurfaceVariant} />
              <TextInput
                style={styles.inputBare}
                placeholder="listener@domain.com"
                placeholderTextColor={theme.onSurfaceVariant}
                keyboardType="email-address"
                keyboardAppearance={theme.mode}
                autoCapitalize="none"
                autoCorrect={false}
                value={email}
                onChangeText={setEmail}
                onSubmitEditing={handleMagicLink}
              />
            </View>
            <Text style={styles.textBodySm}>Opens directly in Tify via tify://auth</Text>
          </View>

          <TouchableOpacity
            style={styles.primaryButton}
            onPress={handleMagicLink}
            activeOpacity={0.85}
          >
            <Icon name="send" size={18} color={theme.onPrimary} />
            <Text style={styles.primaryButtonText}>Send magic link</Text>
          </TouchableOpacity>

          {magicSentEmail ? (
            <View style={styles.confirmBanner}>
              <Icon name="mark-email-read" size={20} color={theme.onSecondaryContainer} />
              <Text style={styles.confirmBannerText}>
                Signed in locally as {magicSentEmail} — no backend required yet.
              </Text>
            </View>
          ) : null}
        </View>
      )}

      <View style={styles.statusNoteRow}>
        <Icon name="lock" size={15} color={theme.onSurfaceVariant} />
        <Text style={styles.textBodySm}>Tokens stored securely on-device via SecureStore</Text>
      </View>
    </>
  );
}
