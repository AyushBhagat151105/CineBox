import { useEffect, useState } from 'react';
import { ActivityIndicator, View } from 'react-native';
import { Link, useLocalSearchParams, useRouter } from 'expo-router';
import { appPrefix } from '@cinebox/core/utils/shareRef';
import { readLink } from '@cinebox/core/utils/sharing';
import { THEME } from '@/constants/theme';

export default function SharedLink() {
  const { ref } = useLocalSearchParams<{ ref: string }>();
  const router = useRouter();
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    let active = true;
    readLink(appPrefix + ref).then(target => {
      if (!active) return;
      if (!target) return setFailed(true);
      const { id, season, episode, source } = target;
      router.replace({ pathname: '/details', params: {
        provider: id.provider, id: id.value, sharedSeason: season, sharedEpisode: episode, sharedSource: source,
      } });
    }).catch(() => { if (active) setFailed(true); });
    return () => { active = false; };
  }, [ref, router]);
  return <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center' }}>
    {failed ? <Link href="/" replace style={{ color: THEME.colors.text }}>Cannot open link. Return home</Link> :
      <ActivityIndicator color={THEME.colors.primary} />}
  </View>;
}
