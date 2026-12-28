import { useRouter } from 'expo-router';
import { StyleSheet, Text, View } from 'react-native';
import { THEME } from '@/constants/theme';
import { FocusPressable } from './ui/FocusPressable';

export function ModeSwitch({ music = false }: { music?: boolean }) {
  const router = useRouter();
  return (
    <View style={styles.track}>
      {['OTT', 'Music'].map(label => {
        const active = music === (label === 'Music');
        return (
          <FocusPressable key={label} accessibilityRole="tab" accessibilityState={{ selected: active }}
            onPress={() => {
              if (active) return;
              if (!music) router.push('/music');
              else if (router.canGoBack()) router.back();
              else router.replace('/');
            }}
            style={[styles.segment, active && styles.active]}>
            <Text style={[styles.label, active && styles.selected]}>{label}</Text>
          </FocusPressable>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  track: { flexDirection: 'row', borderRadius: 24, padding: 3, backgroundColor: THEME.colors.surfaceElevated },
  segment: { justifyContent: 'center', alignItems: 'center', minHeight: 36, minWidth: 60, borderRadius: 20 },
  active: { backgroundColor: THEME.colors.primary },
  label: { color: THEME.colors.textSecondary, fontWeight: '700', fontSize: 14 },
  selected: { color: THEME.colors.onAccent },
});
