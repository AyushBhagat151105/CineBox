import { onlineSongs, searchSongs, songLength } from '@cinebox/core/utils/onlineMusic';
import { useMemo, useState } from 'react';
import { Alert, FlatList, StyleSheet, Text, TextInput, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { musicQueue, radioModes, type Song } from '@cinebox/core/utils/music';
import { FocusPressable } from '@/components/ui/FocusPressable';
import { GlowingCapsule } from '@/components/ui/GlowingCapsule';
import { THEME } from '@/constants/theme';
import { importMusic, playSong, stopMusic, toggleLike, useMusic } from '@/store/music';

const colors = THEME.colors;

export default function MusicScreen() {
  const { songs, taste, recent, current, mode, next, pausedHistory } = useMusic();
  const [query, setQuery] = useState('');
  const [tab, setTab] = useState('My mix');
  const [busy, setBusy] = useState(false);
  const catalog = useMemo(() => [...songs, ...onlineSongs], [songs]);
  const queue = useMemo(() => {
    const manual = next.map(id => catalog.find(s => s.id === id)).filter((s): s is Song => !!s);
    return [...manual, ...musicQueue(catalog, taste, mode, recent).filter(s => !next.includes(s.id))];
  }, [mode, catalog, taste, recent, next]);
  const source = tab === 'Liked' ? catalog.filter(s => taste[s.id]?.liked)
    : tab === 'Library' ? songs : tab === 'Online' ? onlineSongs : queue;
  const list = query.trim() ? searchSongs(tab === 'My mix' ? catalog : source, query) : source;

  async function add() {
    setBusy(true);
    try {
      await importMusic();
      setTab('Library');
      setQuery('');
    } catch {
      Alert.alert('Could not add audio', 'Select accessible audio files from this device.');
    } finally {
      setBusy(false);
    }
  }

  function options(song: Song) {
    Alert.alert(song.title, [song.artist, song.album, song.provider && song.provider + ' · CC0'].filter(Boolean).join('\n'), [
      { text: 'Play next', onPress: () => useMusic.setState({ next: [song.id, ...next.filter(id => id !== song.id)] }) },
      song.provider ? { text: 'More by artist', onPress: () => { setTab('Online'); setQuery(song.artist); } } : { text: 'Remove from library', onPress: () => {
        if (current?.id === song.id) stopMusic();
        const updated = { ...taste };
        delete updated[song.id];
        useMusic.setState(state => ({
          taste: updated,
          songs: state.songs.filter(s => s.id !== song.id),
          next: state.next.filter(id => id !== song.id),
          recent: state.recent.filter(id => id !== song.id),
        }));
      } },
      { text: 'Cancel', style: 'cancel' },
    ]);
  }

  return (
    <View style={styles.screen}>
      <View style={styles.row}>
        <Text style={styles.heading}>{tab === 'Library' ? 'On this device' : 'Free streaming'}</Text>
        <GlowingCapsule label={busy ? 'Adding…' : 'Add files'} icon="add" variant="default" disabled={busy} onPress={add} />
      </View>
      <TextInput style={styles.search} value={query} onChangeText={setQuery} accessibilityLabel="Search music" placeholder="Search songs, artists or genres" placeholderTextColor={colors.textMuted} />
      <View style={styles.row}>
        {['My mix', 'Online', 'Liked', 'Library'].map(name => (
          <GlowingCapsule key={name} label={name} size="sm" active={tab === name} onPress={() => { setQuery(''); setTab(name); }} />
        ))}
      </View>
      {tab === 'My mix' && !query && (
        <View style={styles.row}>
          {radioModes.map(value => (
            <GlowingCapsule key={value} size="sm" label={value} variant={mode === value ? 'primary' : 'ghost'}
              onPress={() => useMusic.setState({ mode: value })} />
          ))}
        </View>
      )}
      <View style={styles.row}>
        <Text style={styles.caption}>{query.trim() ? `${list.length} results` : tab === 'My mix' ? 'Picked for you' : `${list.length} songs`}</Text>
        {list.length > 0 && <GlowingCapsule label="Play" icon="play" size="sm" variant="primary" onPress={() => playSong(list[0])} />}
      </View>
      <FlatList key={tab + query} data={list} keyExtractor={item => item.id} keyboardShouldPersistTaps="handled"
        contentContainerStyle={{ paddingBottom: current ? 140 : 48 }}
        ListEmptyComponent={<Text style={styles.empty}>{query ? 'No matches in this catalog. Try another title, artist or genre.' : tab === 'Library' ? 'Add audio files from your device.' : tab === 'Liked' ? 'Tap a heart to save a song here.' : 'Add more songs for autoplay.'}</Text>}
        renderItem={({ item }) => (
          <View style={styles.row}>
            <FocusPressable accessibilityRole="button" onPress={() => playSong(item)} style={styles.song}>
              <Ionicons name={current?.id === item.id ? 'volume-high' : 'musical-note'} color={colors.primary} size={22} />
              <View style={styles.info}>
                <Text numberOfLines={1} style={styles.title}>{item.title}</Text>
                <Text numberOfLines={1} style={styles.subtitle}>{next.includes(item.id) ? 'Queued · ' : ''}{item.artist || 'Local audio'}</Text>
                {item.provider && <Text numberOfLines={1} style={styles.meta}>{item.provider} · {songLength(item.duration ?? 0)}</Text>}
              </View>
            </FocusPressable>
            <GlowingCapsule size="sm" variant="ghost" icon={taste[item.id]?.liked ? 'heart' : 'heart-outline'}
              accessibilityLabel={taste[item.id]?.liked ? 'Unlike' : 'Like'} onPress={() => toggleLike(item.id)} />
            <GlowingCapsule size="sm" variant="ghost" icon="ellipsis-horizontal" accessibilityLabel="Song options" onPress={() => options(item)} />
          </View>
        )}
        ListFooterComponent={tab === 'Library' ? <View style={styles.row}>
          <GlowingCapsule size="sm" label={pausedHistory ? 'Resume history' : 'Pause history'} onPress={() => useMusic.setState({ pausedHistory: !pausedHistory })} />
          <GlowingCapsule size="sm" label="Clear history" onPress={() => Alert.alert('Clear playback history?', 'Liked songs will stay in your library.', [
            { text: 'Cancel', style: 'cancel' },
            { text: 'Clear', onPress: () => useMusic.setState({
              taste: Object.fromEntries(catalog.filter(s => taste[s.id]?.liked).map(s => [s.id, { liked: true }])),
              recent: current ? [current.id] : [],
            }) },
          ])} />
        </View> : undefined} />
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, paddingHorizontal: 16, paddingTop: 18, gap: 12 },
  caption: { flex: 1, fontWeight: '700', fontSize: 17, color: colors.text },
  meta: { color: colors.textMuted, fontSize: 12, marginTop: 2 },
  heading: { flex: 1, color: colors.text, fontWeight: '700', fontSize: 20 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 6, flexWrap: 'wrap' },
  search: { backgroundColor: colors.surface, paddingHorizontal: 16, borderRadius: 22, height: 46, color: colors.text },
  song: { flex: 1, flexDirection: 'row', alignItems: 'center', paddingVertical: 14, paddingHorizontal: 6, gap: 14 },
  info: { flex: 1 },
  title: { fontWeight: '600', fontSize: 16, color: colors.text },
  subtitle: { color: colors.textMuted, marginTop: 3 },
  empty: { fontSize: 16, lineHeight: 24, paddingVertical: 32, color: colors.textSecondary },
});
