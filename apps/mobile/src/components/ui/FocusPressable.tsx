import { useFocusEffect } from 'expo-router';
import { useCallback, useRef, useState } from 'react';
import { Pressable, type PressableProps } from 'react-native';
import { THEME } from '@/constants/theme';

export const focusOutline = { outlineColor: THEME.colors.primary, outlineWidth: 2, outlineOffset: -2 };

export function useRestoreActionFocus() {
  const last = useRef<{ setNativeProps(props: object): void } | null>(null);
  useFocusEffect(useCallback(() => {
    const frame = requestAnimationFrame(() => {
      last.current?.setNativeProps({ hasTVPreferredFocus: true });
      last.current?.setNativeProps({ hasTVPreferredFocus: false });
    });
    return () => cancelAnimationFrame(frame);
  }, []));
  return useCallback<NonNullable<PressableProps['onFocus']>>((event) => {
    if (typeof event.currentTarget !== 'number') last.current = event.currentTarget;
  }, []);
}

export function FocusPressable({ style, onFocus, onBlur, ...props }: PressableProps) {
  const [focused, setFocused] = useState(false);
  return (
    <Pressable
      focusable={!props.disabled}
      {...props}
      onFocus={(event) => {
        setFocused(true);
        onFocus?.(event);
      }}
      onBlur={(event) => {
        setFocused(false);
        onBlur?.(event);
      }}
      style={(state) => [typeof style === 'function' ? style(state) : style, focused && focusOutline]}
    />
  );
}
