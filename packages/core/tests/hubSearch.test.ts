import { expect, test } from 'bun:test';
import { matchesHubEpisode } from '../src/providers/hdhub4u/resolver';

test('Panchayat search pages contain other episodes, qualities and packs', () => {
  const query = 'Panchayat S04 Episode 7 1080p';
  expect(matchesHubEpisode(query, 'Panchayat.S04.E07.1080p.Hindi.WEB-DL.mkv')).toBe(true);
  for (const name of ['Panchayat.S04.E08.1080p.mkv', 'Panchayat.S04.E07.720p.mkv',
    'Panchayat S04 Ep.01-08 1080p.mkv', 'Panchayat.S04.E07.1080p.zip',
    'Other.S04.E07.1080p.mkv', 'Panchayat.S03.E07.1080p.mkv']) {
    expect(matchesHubEpisode(query, name)).toBe(false);
  }
});
