import { usePathname, useRouter } from 'expo-router';
import { useEffect } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { THEME } from '@/constants/theme';
import { advanceMusic, stopMusic, toggleMusic, useMusic } from '@/store/music';
import { FocusPressable } from './ui/FocusPressable';
import { GlowingCapsule } from './ui/GlowingCapsule';

export function MusicBar() {
  const path = usePathname();
  const router = useRouter();
  const { bottom } = useSafeAreaInsets();
  const song = useMusic(state => state.current);
  const playing = useMusic(state => state.playing);
  useEffect(() => {
    if (path === '/player' && song) stopMusic();
  }, [path, song]);
  if (!song || path === '/player') return null;
  const inMusic = path === '/music';
  return (
    <View style={[styles.bar, { bottom: bottom + (inMusic ? 10 : 85) }]}>
      <FocusPressable style={styles.title} onPress={() => router.navigate('/music')}>
        <Text numberOfLines={1} style={styles.name}>{song.title}</Text>
        <Text numberOfLines={1} style={styles.artist}>{song.artist || 'Local audio'}</Text>
      </FocusPressable>
      <GlowingCapsule icon={playing ? 'pause' : 'play'} accessibilityLabel={playing ? 'Pause' : 'Play'} onPress={toggleMusic} variant="primary" />
      <GlowingCapsule icon="play-skip-forward" accessibilityLabel="Next" onPress={() => advanceMusic()} />
      <GlowingCapsule icon="close" accessibilityLabel="Stop music" onPress={stopMusic} />
    </View>
  );
}

const styles = StyleSheet.create({
  bar: { position: 'absolute', left: 12, right: 12, flexDirection: 'row', alignItems: 'center', gap: 6,
    padding: 10, borderRadius: 20, backgroundColor: THEME.colors.surfaceElevated, borderWidth: 1, borderColor: THEME.colors.border },
  title: { flex: 1, padding: 4 },
  name: { color: THEME.colors.text, fontWeight: '700' },
  artist: { color: THEME.colors.textMuted, fontSize: 12 },
});
