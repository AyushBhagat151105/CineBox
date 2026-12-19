export type CollectionCategory =
  | 'superhero'
  | 'action'
  | 'scifi'
  | 'fantasy'
  | 'horror'
  | 'animation';

export type CollectionRegion = 'hollywood' | 'indian';
export type CollectionOrderMode = 'release' | 'chronological';

export interface CollectionFilm {
  imdbId: string;
  mediaType?: 'movie' | 'series';
  title: string;
  year: string;
  releaseDate: string;
  posterUrl: string;
  backdropUrl: string;
  rating: string;
  runtime: string;
  description: string;
}

export interface MovieCollection {
  slug: string;
  title: string;
  shortTitle: string;
  category: CollectionCategory;
  region: CollectionRegion;
  description: string;
  wikidataIds: string[];
  backdropUrl: string;
  posterUrl: string;
  items: CollectionFilm[];
  chronologicalOrder?: string[];
}

export interface CollectionsDataset {
  schemaVersion: number;
  updatedAt: string;
  source: string;
  collections: MovieCollection[];
}

export interface CollectionPlayableMatch {
  provider: 'hdhub4u';
  id: string;
  title: string;
  posterUrl?: string;
}

export interface LiveSeriesSearchResult {
  qid: string;
  label: string;
  description: string;
}
