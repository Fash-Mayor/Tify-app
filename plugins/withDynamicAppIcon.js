// ============================================================
// plugins/withDynamicAppIcon.js
//
// Custom Expo Config Plugin that adds light & dark Android launcher
// icon switching via <activity-alias>:
//   1. Removes MAIN/LAUNCHER from .MainActivity (keeps VIEW / SEND / deep links).
//   2. Adds .MainActivityLight (enabled by default, @mipmap/ic_launcher) and
//      .MainActivityDark (disabled by default, @mipmap/ic_launcher_dark).
//   3. Copies dark adaptive icon resources into android/app/src/main/res/.
// ============================================================

const fs = require('fs');
const path = require('path');
const { withAndroidManifest, withDangerousMod } = require('@expo/config-plugins');

function makeLauncherFilter() {
  return {
    action: [{ $: { 'android:name': 'android.intent.action.MAIN' } }],
    category: [{ $: { 'android:name': 'android.intent.category.LAUNCHER' } }],
  };
}

function isLauncherFilter(filter) {
  const hasMain = filter.action?.some(
    (a) => a.$?.['android:name'] === 'android.intent.action.MAIN'
  );
  const hasLauncher = filter.category?.some(
    (c) => c.$?.['android:name'] === 'android.intent.category.LAUNCHER'
  );
  return Boolean(hasMain && hasLauncher);
}

function withDynamicIconManifest(config) {
  return withAndroidManifest(config, (cfg) => {
    const mainApplication = cfg.modResults.manifest.application?.[0];
    if (!mainApplication) return cfg;

    const mainActivity = mainApplication.activity?.find(
      (a) => a.$?.['android:name'] === '.MainActivity'
    );
    if (!mainActivity) return cfg;

    mainActivity.$['android:exported'] = 'true';

    // Remove MAIN/LAUNCHER from .MainActivity so only the active alias appears in the launcher.
    // All other intent filters (VIEW, tify://, ACTION_SEND) stay on .MainActivity.
    if (Array.isArray(mainActivity['intent-filter'])) {
      mainActivity['intent-filter'] = mainActivity['intent-filter'].filter(
        (f) => !isLauncherFilter(f)
      );
    }

    mainApplication['activity-alias'] = mainApplication['activity-alias'] || [];

    const ensureAlias = (name, enabled, icon, roundIcon) => {
      const existing = mainApplication['activity-alias'].find(
        (a) => a.$?.['android:name'] === name
      );
      if (existing) {
        existing.$['android:targetActivity'] = '.MainActivity';
        existing.$['android:exported'] = 'true';
        existing.$['android:enabled'] = String(enabled);
        existing.$['android:icon'] = icon;
        existing.$['android:roundIcon'] = roundIcon;
        return;
      }
      mainApplication['activity-alias'].push({
        $: {
          'android:name': name,
          'android:targetActivity': '.MainActivity',
          'android:exported': 'true',
          'android:enabled': String(enabled),
          'android:icon': icon,
          'android:roundIcon': roundIcon,
        },
        'intent-filter': [makeLauncherFilter()],
      });
    };

    ensureAlias(
      '.MainActivityLight',
      true,
      '@mipmap/ic_launcher',
      '@mipmap/ic_launcher_round'
    );
    ensureAlias(
      '.MainActivityDark',
      false,
      '@mipmap/ic_launcher_dark',
      '@mipmap/ic_launcher_dark_round'
    );

    return cfg;
  });
}

function withDarkIconResources(config) {
  return withDangerousMod(config, [
    'android',
    async (cfg) => {
      const projectRoot = cfg.modRequest.projectRoot;
      const resDir = path.join(projectRoot, 'android', 'app', 'src', 'main', 'res');
      const valuesDir = path.join(resDir, 'values');
      const anyDpiDir = path.join(resDir, 'mipmap-anydpi-v26');
      const xxxhdpiDir = path.join(resDir, 'mipmap-xxxhdpi');

      fs.mkdirSync(valuesDir, { recursive: true });
      fs.mkdirSync(anyDpiDir, { recursive: true });
      fs.mkdirSync(xxxhdpiDir, { recursive: true });

      fs.writeFileSync(
        path.join(valuesDir, 'ic_launcher_dark_background.xml'),
        `<resources>\n  <color name="ic_launcher_dark_background">#1F232E</color>\n</resources>\n`,
        'utf8'
      );

      const adaptiveXml = `<?xml version="1.0" encoding="utf-8"?>\n<adaptive-icon xmlns:android="http://schemas.android.com/apk/res/android">\n  <background android:drawable="@color/ic_launcher_dark_background"/>\n  <foreground android:drawable="@mipmap/ic_launcher_dark_foreground"/>\n</adaptive-icon>\n`;
      fs.writeFileSync(path.join(anyDpiDir, 'ic_launcher_dark.xml'), adaptiveXml, 'utf8');
      fs.writeFileSync(path.join(anyDpiDir, 'ic_launcher_dark_round.xml'), adaptiveXml, 'utf8');

      const assetsDir = path.join(projectRoot, 'assets');
      fs.copyFileSync(
        path.join(assetsDir, 'dark-adaptive-foreground.png'),
        path.join(xxxhdpiDir, 'ic_launcher_dark_foreground.png')
      );
      fs.copyFileSync(
        path.join(assetsDir, 'dark-icon-full.png'),
        path.join(xxxhdpiDir, 'ic_launcher_dark.png')
      );
      fs.copyFileSync(
        path.join(assetsDir, 'dark-icon-full.png'),
        path.join(xxxhdpiDir, 'ic_launcher_dark_round.png')
      );

      return cfg;
    },
  ]);
}

module.exports = function withDynamicAppIcon(config) {
  config = withDynamicIconManifest(config);
  config = withDarkIconResources(config);
  return config;
};
