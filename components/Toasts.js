import React, { useEffect, useRef } from 'react';
import { Animated, Easing, Platform, StatusBar as RNStatusBar, Text, TouchableOpacity, View } from 'react-native';
import Icon from './Icon';

const DURATIONS = { error: 6500, success: 3500, info: 4000 };
const useNativeDriver = Platform.OS !== 'web';

function Toast({ toast, onDismiss, styles, theme }) {
  const anim = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    // surface-enter: 200ms cubic-bezier(0.2, 0, 0, 1)
    Animated.timing(anim, {
      toValue: 1,
      duration: 200,
      easing: Easing.bezier(0.2, 0, 0, 1),
      useNativeDriver,
    }).start();
    const timer = setTimeout(() => dismiss(), DURATIONS[toast.type] || 4000);
    return () => clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const dismiss = () => {
    // surface-exit: 150ms cubic-bezier(0.3, 0, 1, 1)
    Animated.timing(anim, {
      toValue: 0,
      duration: 150,
      easing: Easing.bezier(0.3, 0, 1, 1),
      useNativeDriver,
    }).start(() => onDismiss(toast.id));
  };

  const isError = toast.type === 'error';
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
        style={[styles.toast, isError && styles.toastError]}
        accessibilityRole="alert"
      >
        <Icon
          name={isError ? 'error' : toast.type === 'info' ? 'info' : 'check-circle'}
          size={18}
          color={isError ? theme.toastErrorIcon : theme.toastIcon}
        />
        <Text style={styles.toastText}>{toast.text}</Text>
        <Icon name="close" size={16} color={theme.inverseOnSurface} />
      </TouchableOpacity>
    </Animated.View>
  );
}

/** Floating, auto-dismissing, non-blocking notifications. */
export default function Toasts({ toasts, onDismiss, styles, theme }) {
  if (!toasts.length) return null;
  const top = (Platform.OS === 'android' ? RNStatusBar.currentHeight || 0 : 0) + 8;
  return (
    <View style={[styles.toastLayer, { top }]} pointerEvents="box-none">
      {toasts.map((toast) => (
        <Toast key={toast.id} toast={toast} onDismiss={onDismiss} styles={styles} theme={theme} />
      ))}
    </View>
  );
}
