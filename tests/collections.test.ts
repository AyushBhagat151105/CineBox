import { describe, expect, test } from 'bun:test';
import {
  computeCollectionProgress,
  getOrderedCollectionItems,
  isValidCollectionsDataset,
  scorePingoraTitleMatch,
} from '@/utils/collections';
import type { MovieCollection, WatchHistoryItem } from '@/types';

const SAMPLE: MovieCollection = {
  slug: 'sample',
  title: 'Sample Saga',
  shortTitle: 'Sample',
  category: 'superhero',
  region: 'hollywood',
  description: 'Test franchise.',
  wikidataIds: ['Q1'],
  backdropUrl: '',
  posterUrl: '',
  chronologicalOrder: ['tt2', 'tt1'],
  items: [
    {
      imdbId: 'tt1',
      title: 'Iron Man',
      year: '2008',
      releaseDate: '2008-04-30',
      posterUrl: '',
      backdropUrl: '',
      rating: '7.9',
      runtime: '126 min',
      description: '',
    },
    {
      imdbId: 'tt2',
      title: 'Captain America: The First Avenger',
      year: '2011',
      releaseDate: '2011-07-22',
      posterUrl: '',
      backdropUrl: '',
      rating: '6.9',
      runtime: '124 min',
      description: '',
    },
    {
      imdbId: 'tt3',
      title: 'Brand New Movie',
      year: '2026',
      releaseDate: '2026-07-29',
      posterUrl: '',
      backdropUrl: '',
      rating: '',
      runtime: '',
      description: '',
    },
  ],
};

describe('Collections helpers', () => {
  test('orders by release or timeline and appends new entries missing from timeline', () => {
    expect(getOrderedCollectionItems(SAMPLE, 'release').map((f) => f.imdbId)).toEqual([
      'tt1',
      'tt2',
      'tt3',
    ]);
    expect(getOrderedCollectionItems(SAMPLE, 'chronological').map((f) => f.imdbId)).toEqual([
      'tt2',
      'tt1',
      'tt3',
    ]);
  });

  test('computes watched count and nextUp across providers using title + year', () => {
    const history: WatchHistoryItem[] = [
      {
        mediaId: 'abc',
        provider: 'fourkhdhub',
        title: 'Captain America: The First Avenger (2011) 1080p',
        positionSeconds: 7000,
        durationSeconds: 7400,
        timestamp: Date.now(),
        completed: false,
      },
      {
        mediaId: 'def',
        provider: 'hdhub4u',
        title: 'Iron Man (2008)',
        positionSeconds: 300,
        durationSeconds: 7500,
        timestamp: Date.now(),
        completed: false,
      },
    ];
    const progress = computeCollectionProgress(SAMPLE, history, 'chronological');
    expect(progress.watchedCount).toBe(1);
    expect(progress.totalCount).toBe(3);
    expect(progress.watchedImdbIds.has('tt2')).toBe(true);
    expect(progress.nextUp?.imdbId).toBe('tt1');
  });

  test('validates dataset payload shape', () => {
    expect(isValidCollectionsDataset({ schemaVersion: 1, collections: [SAMPLE] })).toBe(true);
    expect(isValidCollectionsDataset({ schemaVersion: 2, collections: [SAMPLE] })).toBe(false);
    expect(isValidCollectionsDataset({ schemaVersion: 1, collections: [] })).toBe(false);
  });

  test('rejects mistagged Pingora posts while accepting abbreviated real titles', () => {
    expect(scorePingoraTitleMatch('ECHO (Season 1) WEB-DL Hindi', 'Loki')).toBe(0);
    expect(scorePingoraTitleMatch('Black Adam (2022) WEB-DL Hindi', 'Spider-Man: No Way Home')).toBe(0);
    expect(scorePingoraTitleMatch('Bloody Daddy (2023) WEB-DL Hindi', 'Bhediya')).toBe(0);
    expect(scorePingoraTitleMatch('Seal Team (2021) WEB-DL', 'Die Another Day')).toBe(0);
    expect(scorePingoraTitleMatch('LOKi (Season 2) WEB-DL Hindi', 'Loki')).toBeGreaterThan(0);
    expect(scorePingoraTitleMatch('X2 (2003) BluRay Hindi', 'X2: X-Men United')).toBeGreaterThan(0);
    expect(
      scorePingoraTitleMatch('Captain America: B.N.W. (2025) WEB-DL', 'Captain America: Brave New World')
    ).toBeGreaterThan(0);
  });
});
