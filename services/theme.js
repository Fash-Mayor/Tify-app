import { Platform } from 'react-native';

// ============================================================
// services/theme.js - "Tify Utilitarian Audio" design system tokens
// (see reads/stitch_tify_spotify_audio_downloader/tify_design_system.md)
// ============================================================

export const palettes = {
  light: {
    mode: 'light',
    primary: '#95002A',
    onPrimary: '#FFFFFF',
    primaryContainer: '#BE123C',
    onPrimaryContainer: '#FFD0D2',
    secondary: '#006A61',
    onSecondary: '#FFFFFF',
    secondaryContainer: '#86F2E4',
    onSecondaryContainer: '#006F66',
    tertiary: '#00524B',
    error: '#BA1A1A',
    onError: '#FFFFFF',
    errorContainer: '#FFDAD6',
    onErrorContainer: '#93000A',
    background: '#FBF8FF',
    surface: '#FBF8FF',
    surfaceLowest: '#FFFFFF',
    surfaceLow: '#F4F2FD',
    surfaceContainer: '#EEEDF7',
    surfaceHigh: '#E8E7F1',
    surfaceHighest: '#E3E1EC',
    onSurface: '#1A1B22',
    surfaceVariant: '#FFDADB',
    onSurfaceVariant: '#5B4041',
    outline: '#8F6F70',
    outlineVariant: '#E3BDBF',
    inverseSurface: '#2F3038',
    inverseOnSurface: '#F1EFFA',
    // The dark "secondary" is what reads on an inverse (dark) toast in light mode.
    toastIcon: '#6BD8CB',
    toastErrorIcon: '#FFB4AB',
    // Card surface used for primary cards / nav in each mode
    card: '#FFFFFF',
  },
  dark: {
    mode: 'dark',
    primary: '#FFB2B7',
    onPrimary: '#67001B',
    primaryContainer: '#BE123C',
    onPrimaryContainer: '#FFD0D2',
    secondary: '#6BD8CB',
    onSecondary: '#003732',
    secondaryContainer: '#29A195',
    onSecondaryContainer: '#001D1A',
    tertiary: '#82D5CA',
    error: '#FFB4AB',
    onError: '#690005',
    errorContainer: '#93000A',
    onErrorContainer: '#FFDAD6',
    background: '#12131A',
    surface: '#12131A',
    surfaceLowest: '#0D0E15',
    surfaceLow: '#1A1B22',
    surfaceContainer: '#1E1F26',
    surfaceHigh: '#292931',
    surfaceHighest: '#33343C',
    onSurface: '#E3E1EC',
    surfaceVariant: '#5B4041',
    onSurfaceVariant: '#E3BDBF',
    outline: '#AA888A',
    outlineVariant: '#5B4041',
    inverseSurface: '#E3E1EC',
    inverseOnSurface: '#2F3038',
    toastIcon: '#006A61',
    toastErrorIcon: '#BA1A1A',
    card: '#1A1B22',
  },
};

// Radii / spacing from the design system (4px base grid)
export const radius = { sm: 4, base: 6, md: 8, lg: 12, full: 9999 };
export const space = { xs: 4, sm: 8, md: 12, lg: 16, xl: 20, section: 24, page: 20 };

// Font families once loaded (Space Grotesk / DM Sans / IBM Plex Mono).
export const LOADED_FONTS = {
  headline: 'SpaceGrotesk_700Bold',
  title: 'SpaceGrotesk_600SemiBold',
  body: 'DMSans_400Regular',
  label: 'DMSans_600SemiBold',
  mono: 'IBMPlexMono_500Medium',
};

// Used until (or if) the custom fonts fail to load: platform fonts.
export const SYSTEM_FONTS = {
  headline: undefined,
  title: undefined,
  body: undefined,
  label: undefined,
  mono: Platform.select({ ios: 'Menlo', default: 'monospace' }),
};
