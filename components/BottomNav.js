import React from 'react';
import { Text, TouchableOpacity, View } from 'react-native';
import Icon from './Icon';

const ITEMS = [
  { key: 'downloader', label: 'Downloader', icon: 'download' },
  { key: 'extra', label: 'Extra', icon: 'workspace-premium' },
  { key: 'settings', label: 'Settings', icon: 'tune' },
];

/** Bottom navigation bar (Downloader / Extra / Settings). */
export default function BottomNav({ screen, onChange, styles, theme }) {
  return (
    <View style={styles.nav} accessibilityRole="tablist">
      {ITEMS.map((item) => {
        const active = item.key === screen;
        const color = active ? theme.primary : theme.onSurfaceVariant;
        return (
          <TouchableOpacity
            key={item.key}
            style={styles.navItem}
            onPress={() => onChange(item.key)}
            activeOpacity={0.7}
            accessibilityRole="tab"
            accessibilityState={{ selected: active }}
          >
            <Icon name={item.icon} size={22} color={color} />
            <Text style={[styles.navLabel, { color }]}>{item.label}</Text>
          </TouchableOpacity>
        );
      })}
    </View>
  );
}
