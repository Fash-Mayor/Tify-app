import { Platform, StatusBar as RNStatusBar, StyleSheet } from 'react-native';
import { radius as R, space as S } from './services/theme';

/**
 * Themed StyleSheet for the "Tify Utilitarian Audio" design system:
 * flat surfaces, 1px outline-variant borders, zero shadows, sharp radii.
 * `f` is the font-family map (custom fonts once loaded, platform fonts before).
 */
export function makeStyles(t, f) {
  const custom = !!f.headline;
  const w = (weight) => (custom ? {} : { fontWeight: weight });

  const text = {
    headline: { fontFamily: f.headline, fontSize: 22, lineHeight: 28, letterSpacing: -0.2, color: t.onSurface, ...w('700') },
    title: { fontFamily: f.title, fontSize: 16, lineHeight: 22, color: t.onSurface, ...w('600') },
    bodySm: { fontFamily: f.body, fontSize: 13, lineHeight: 18, color: t.onSurfaceVariant },
    labelLg: { fontFamily: f.label, fontSize: 14, lineHeight: 20, letterSpacing: 0.1, ...w('600') },
    labelSm: {
      fontFamily: f.label,
      fontSize: 11,
      lineHeight: 16,
      letterSpacing: 0.5,
      textTransform: 'uppercase',
      color: t.onSurfaceVariant,
      ...w('600'),
    },
    mono: { fontFamily: f.mono, fontSize: 12, lineHeight: 16, color: t.onSurfaceVariant },
  };

  const card = {
    backgroundColor: t.card,
    borderRadius: R.md,
    borderWidth: 1,
    borderColor: t.outlineVariant,
  };

  const outlineBtn = {
    paddingHorizontal: S.md,
    paddingVertical: S.sm,
    borderRadius: R.base,
    borderWidth: 1,
    borderColor: t.outlineVariant,
    backgroundColor: t.surfaceLow,
    alignItems: 'center',
    justifyContent: 'center',
    flexDirection: 'row',
  };

  return StyleSheet.create({
    safeArea: { flex: 1, backgroundColor: t.surface },
    flex: { flex: 1 },
    scrollContent: {
      flexGrow: 1,
      paddingHorizontal: S.page,
      paddingTop: S.xl + (Platform.OS === 'android' ? Math.max(RNStatusBar.currentHeight || 24, 24) : 0),
      paddingBottom: S.section,
      alignItems: 'center',
    },
    page: { width: '100%', maxWidth: 480, gap: S.xl },
    section: { gap: S.md },

    // ----- text -----
    textHeadline: text.headline,
    textTitle: text.title,
    textBodySm: text.bodySm,
    textLabelSm: text.labelSm,
    textLabelLg: { ...text.labelLg, color: t.onSurface },
    textMono: text.mono,
    textMonoSecondary: { ...text.mono, color: t.secondary },
    textMonoPrimary: { ...text.mono, color: t.primary },
    textError: { ...text.bodySm, color: t.error },

    // ----- header -----
    header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: S.md },
    headerLeft: { flexDirection: 'row', alignItems: 'center', gap: S.md, flexShrink: 1 },
    logoImage: {
      width: 40,
      height: 40,
      backgroundColor: 'transparent',
    },
    logoBox: {
      width: 40,
      height: 40,
      borderRadius: R.md,
      backgroundColor: t.primary,
      alignItems: 'center',
      justifyContent: 'center',
    },
    iconButton: {
      width: 40,
      height: 40,
      borderRadius: R.base,
      borderWidth: 1,
      borderColor: t.outlineVariant,
      backgroundColor: t.card,
      alignItems: 'center',
      justifyContent: 'center',
    },
    versionChip: {
      paddingHorizontal: S.sm,
      paddingVertical: S.xs,
      borderRadius: R.sm,
      borderWidth: 1,
      borderColor: t.outlineVariant,
      backgroundColor: t.surfaceLow,
    },

    // ----- toast -----
    toastLayer: { position: 'absolute', left: S.lg, right: S.lg, alignItems: 'center', zIndex: 50 },
    toast: {
      width: '100%',
      maxWidth: 480,
      flexDirection: 'row',
      alignItems: 'center',
      gap: S.md,
      backgroundColor: t.inverseSurface,
      borderWidth: 1,
      borderColor: t.secondary,
      borderRadius: R.md,
      paddingVertical: S.md,
      paddingHorizontal: S.lg,
      marginBottom: S.sm,
    },
    toastError: { borderColor: t.error },
    toastText: { flex: 1, fontFamily: f.body, fontSize: 13, lineHeight: 18, color: t.inverseOnSurface },

    // ----- input card -----
    inputCard: { ...card, padding: S.xl, gap: S.lg },
    inputGroup: { gap: S.sm },
    inputRow: { flexDirection: 'row', alignItems: 'center', gap: S.sm },
    input: {
      flex: 1,
      minWidth: 0,
      paddingHorizontal: S.md,
      paddingVertical: S.md,
      borderRadius: R.base,
      borderWidth: 1,
      borderColor: t.outlineVariant,
      backgroundColor: t.surfaceLow,
      color: t.onSurface,
      fontFamily: f.mono,
      fontSize: 12,
      ...(Platform.OS === 'web' ? { outlineStyle: 'none' } : {}),
    },
    inputFocused: { borderColor: t.primary },
    outlineButton: { ...outlineBtn, backgroundColor: t.card },
    outlineButtonText: { ...text.labelLg, color: t.onSurface },
    primaryButton: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'center',
      gap: S.sm,
      paddingHorizontal: S.lg,
      paddingVertical: S.md,
      borderRadius: R.base,
      backgroundColor: t.primary,
    },
    primaryButtonDisabled: { opacity: 0.6 },
    primaryButtonText: { ...text.labelLg, color: t.onPrimary },
    sampleLink: { alignSelf: 'center' },

    // ----- preview card -----
    previewCard: { ...card, padding: S.lg, flexDirection: 'row', alignItems: 'center', gap: S.lg },
    cover64: {
      width: 64,
      height: 64,
      borderRadius: R.base,
      borderWidth: 1,
      borderColor: t.outlineVariant,
      backgroundColor: t.surfaceHigh,
      alignItems: 'center',
      justifyContent: 'center',
    },
    cover48: {
      width: 48,
      height: 48,
      borderRadius: R.base,
      borderWidth: 1,
      borderColor: t.outlineVariant,
      backgroundColor: t.surfaceHigh,
      alignItems: 'center',
      justifyContent: 'center',
    },
    cover40: {
      width: 40,
      height: 40,
      borderRadius: R.base,
      borderWidth: 1,
      borderColor: t.outlineVariant,
      backgroundColor: t.surfaceHigh,
      alignItems: 'center',
      justifyContent: 'center',
    },
    previewInfo: { flex: 1, minWidth: 0, gap: S.xs },
    rowBetween: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: S.sm },
    codecBadge: {
      paddingHorizontal: S.sm,
      paddingVertical: S.xs,
      borderRadius: R.sm,
      backgroundColor: t.secondaryContainer,
    },
    codecBadgeText: { ...text.mono, color: t.onSecondaryContainer },
    skeletonLine: { height: 14, borderRadius: R.sm, backgroundColor: t.surfaceHigh },

    // ----- section headers -----
    sectionHeader: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: S.sm },
    sectionActions: { flexDirection: 'row', alignItems: 'center', gap: S.sm },
    sectionActionPrimary: { ...text.labelSm, color: t.secondary },
    sectionActionMuted: { ...text.labelSm },
    sectionDot: { color: t.outlineVariant },

    // ----- queue rows -----
    queueList: { gap: S.md },
    jobCard: { ...card, padding: S.lg, gap: S.md },
    jobCardQueued: { backgroundColor: t.surfaceLow, flexDirection: 'row', alignItems: 'center', gap: S.md },
    jobCardError: { borderColor: t.error },
    jobTop: { flexDirection: 'row', alignItems: 'center', gap: S.md },
    jobInfo: { flex: 1, minWidth: 0, gap: S.xs },
    progressTrack: { width: '100%', height: 8, borderRadius: R.sm, backgroundColor: t.surfaceHigh, overflow: 'hidden' },
    progressFill: { height: '100%', borderRadius: R.sm, backgroundColor: t.secondary },
    actionsRow: { flexDirection: 'row', alignItems: 'center', gap: S.sm },
    secondaryButton: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'center',
      gap: S.xs,
      paddingHorizontal: S.md,
      paddingVertical: S.sm,
      borderRadius: R.base,
      backgroundColor: t.secondary,
    },
    secondaryButtonText: { ...text.labelLg, color: t.onSecondary },
    smallOutlineButton: { ...outlineBtn, gap: S.xs, backgroundColor: t.card },

    // ----- history rows -----
    historyList: { gap: S.sm },
    historyItem: { ...card, padding: S.md, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: S.md },
    historyLeft: { flexDirection: 'row', alignItems: 'center', gap: S.md, flex: 1, minWidth: 0 },
    historyText: { flex: 1, minWidth: 0 },
    historyButton: { ...outlineBtn },

    // ----- footer -----
    footerText: { ...text.mono, textAlign: 'center', fontSize: 11, color: t.outline },

    // ----- bottom nav -----
    nav: {
      flexDirection: 'row',
      borderTopWidth: 1,
      borderTopColor: t.outlineVariant,
      backgroundColor: t.card,
      paddingBottom: Platform.OS === 'android' ? 12 : 0,
    },
    navItem: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: S.xs, paddingVertical: S.md },
    navLabel: { ...text.labelSm, textTransform: 'none' },

    // ----- settings -----
    settingsGroup: { ...card, overflow: 'hidden' },
    settingsRow: {
      padding: S.lg,
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      gap: S.md,
    },
    settingsRowBorder: { borderTopWidth: 1, borderTopColor: t.outlineVariant },
    settingsText: { flex: 1, minWidth: 0, gap: S.xs },
    themeCard: { ...card, padding: S.lg, gap: S.md },
    themeGrid: { flexDirection: 'row', gap: S.sm },
    themeOption: {
      flex: 1,
      alignItems: 'center',
      justifyContent: 'center',
      gap: S.xs,
      padding: S.md,
      borderRadius: R.base,
      borderWidth: 1,
      borderColor: t.outlineVariant,
      backgroundColor: t.surfaceLow,
    },
    themeOptionActive: { borderColor: t.primary, backgroundColor: t.surfaceVariant },
    themeOptionDisabled: { opacity: 0.6, backgroundColor: t.surfaceContainer },
    switchTrack: {
      width: 48,
      height: 28,
      borderRadius: R.full,
      padding: S.xs,
      justifyContent: 'center',
      backgroundColor: t.surfaceHigh,
      borderWidth: 1,
      borderColor: t.outlineVariant,
    },
    switchTrackOn: { backgroundColor: t.secondary, borderColor: t.secondary },
    switchThumb: { width: 20, height: 20, borderRadius: R.full, backgroundColor: t.outline },
    switchThumbOn: { backgroundColor: t.onSecondary },
    chipValue: { ...outlineBtn, flexDirection: 'row' },
    dangerButton: { ...outlineBtn },
    dangerButtonText: { ...text.labelLg, color: t.error },

    // ----- Extra & Auth screens -----
    planBannerCard: {
      ...card,
      borderColor: t.primary,
      padding: S.lg,
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      gap: S.md,
    },
    displayMobile: {
      fontFamily: f.headline,
      fontSize: 28,
      lineHeight: 34,
      letterSpacing: -0.25,
      color: t.onSurface,
      ...w('700'),
    },
    bodyMd: { fontFamily: f.body, fontSize: 14, lineHeight: 20, color: t.onSurfaceVariant },
    extraCard: { ...card, borderColor: t.primary, padding: S.xl, gap: S.lg },
    quotaCard: { ...card, padding: S.xl, gap: S.md },
    featureList: {
      gap: S.md,
      borderTopWidth: 1,
      borderTopColor: t.outlineVariant,
      paddingTop: S.lg,
    },
    featureRow: { flexDirection: 'row', alignItems: 'flex-start', gap: S.md },
    dividerRow: { flexDirection: 'row', alignItems: 'center', gap: S.md },
    dividerLine: { flex: 1, height: 1, backgroundColor: t.outlineVariant },
    inputWithIcon: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: S.sm,
      paddingHorizontal: S.md,
      borderRadius: R.base,
      borderWidth: 1,
      borderColor: t.outlineVariant,
      backgroundColor: t.surfaceLow,
    },
    inputBare: {
      flex: 1,
      paddingVertical: S.md,
      color: t.onSurface,
      fontFamily: f.mono,
      fontSize: 12,
      ...(Platform.OS === 'web' ? { outlineStyle: 'none' } : {}),
    },
    confirmBanner: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: S.sm,
      padding: S.md,
      borderRadius: R.base,
      borderWidth: 1,
      borderColor: t.secondary,
      backgroundColor: t.secondaryContainer,
    },
    confirmBannerText: {
      flex: 1,
      fontFamily: f.body,
      fontSize: 13,
      lineHeight: 18,
      color: t.onSecondaryContainer,
    },
    twoColRow: { flexDirection: 'row', gap: S.sm },
    pillBadge: {
      paddingHorizontal: S.sm,
      paddingVertical: S.xs,
      borderRadius: R.sm,
      backgroundColor: t.surfaceVariant,
      alignSelf: 'flex-start',
    },
    statusNoteRow: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'center',
      gap: S.sm,
    },
  });
}
