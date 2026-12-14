import React, { useEffect, useRef } from 'react';
import { Animated, Platform, StatusBar as RNStatusBar, Text, TouchableOpacity, View } from 'react-native';

const ICONS = { error: '⚠️', success: '✓', info: 'ℹ️' };
const DURATIONS = { error: 6500, success: 3500, info: 4000 };
const useNativeDriver = Platform.OS !== 'web';

function Toast({ toast, onDismiss, styles }) {
  const anim = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    Animated.timing(anim, { toValue: 1, duration: 200, useNativeDriver }).start();
    const timer = setTimeout(() => dismiss(), DURATIONS[toast.type] || 4000);
    return () => clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const dismiss = () => {
    Animated.timing(anim, { toValue: 0, duration: 160, useNativeDriver }).start(() =>
      onDismiss(toast.id)
    );
  };

  return (
    <Animated.View
      style={{
        width: '100%',
        alignItems: 'center',
        opacity: anim,
        transform: [{ translateY: anim.interpolate({ inputRange: [0, 1], outputRange: [-16, 0] }) }],
      }}
    >
      <TouchableOpacity
        activeOpacity={0.9}
        onPress={dismiss}
        style={[
          styles.toast,
          toast.type === 'error' && styles.toastError,
          toast.type === 'success' && styles.toastSuccess,
        ]}
      >
        <Text style={styles.toastIcon}>{ICONS[toast.type] || ICONS.info}</Text>
        <Text style={styles.toastText}>{toast.text}</Text>
        <Text style={styles.toastClose}>✕</Text>
      </TouchableOpacity>
    </Animated.View>
  );
}

/** Floating, auto-dismissing, non-blocking notifications (replaces Alert / inline banners). */
export default function Toasts({ toasts, onDismiss, styles }) {
  if (!toasts.length) return null;
  const top = (Platform.OS === 'android' ? RNStatusBar.currentHeight || 0 : 0) + 8;
  return (
    <View style={[styles.toastLayer, { top }]} pointerEvents="box-none">
      {toasts.map((toast) => (
        <Toast key={toast.id} toast={toast} onDismiss={onDismiss} styles={styles} />
      ))}
    </View>
  );
}
