import { CatalogItem, MediaDetails, Release, PlaybackSource, ProviderId } from '../types/models';

export interface MediaProvider {
  id: ProviderId;
  name: string;
  supportsSearch: boolean;
  supportsBollywood: boolean;

  search(query: string, page?: number): Promise<CatalogItem[]>;
  browse?(page?: number): Promise<CatalogItem[]>;
  details(id: string, onBaseDetails?: (details: MediaDetails) => void): Promise<MediaDetails>;
  releases(id: string, season?: number, episode?: number): Promise<Release[]>;
  resolveStream(
    release: Release,
    signal?: AbortSignal,
    excludeUrls?: ReadonlySet<string>
  ): Promise<PlaybackSource>;
}
