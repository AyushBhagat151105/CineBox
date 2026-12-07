import AsyncStorage from '@react-native-async-storage/async-storage';
import axios from 'axios';
import { cleanMovieTitle } from '@/utils';

const STORAGE_KEY = '@cinebox_trailers';
const MAX_CACHE_ENTRIES = 100;
const NEGATIVE_CACHE_TTL_MS = 24 * 60 * 60 * 1000;

interface TrailerCacheEntry {
  videoId: string;
  expiresAt?: number;
}

type StoredTrailerEntry = string | TrailerCacheEntry;

export class TrailerService {
  private memoryCache = new Map<string, TrailerCacheEntry>();
  private inFlight = new Map<string, Promise<string | null>>();
  private isStorageLoaded = false;

  private client = axios.create({
    headers: {
      'User-Agent':
        'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
      'Accept-Language': 'en-US,en;q=0.9',
    },
    timeout: 7000,
  });

  private setCacheEntry(key: string, entry: TrailerCacheEntry): void {
    if (this.memoryCache.has(key)) {
      this.memoryCache.delete(key);
    } else if (this.memoryCache.size >= MAX_CACHE_ENTRIES) {
      const now = Date.now();
      for (const [k, existing] of this.memoryCache) {
        if (existing.expiresAt !== undefined && existing.expiresAt <= now) {
          this.memoryCache.delete(k);
        }
      }
      while (this.memoryCache.size >= MAX_CACHE_ENTRIES) {
        const oldestKey = this.memoryCache.keys().next().value;
        if (oldestKey === undefined) break;
        this.memoryCache.delete(oldestKey);
      }
    }
    this.memoryCache.set(key, entry);
  }

  private async loadStorage(): Promise<void> {
    if (this.isStorageLoaded) return;
    try {
      const json = await AsyncStorage.getItem(STORAGE_KEY);
      if (json) {
        const parsed = JSON.parse(json) as Record<string, StoredTrailerEntry>;
        const now = Date.now();
        for (const [k, v] of Object.entries(parsed)) {
          if (typeof v === 'string') {
            if (v) {
              this.setCacheEntry(k, { videoId: v });
            } else {
              this.setCacheEntry(k, { videoId: '', expiresAt: now + NEGATIVE_CACHE_TTL_MS });
            }
          } else if (v && typeof v === 'object' && typeof v.videoId === 'string') {
            if (v.expiresAt !== undefined && v.expiresAt <= now) {
              continue;
            }
            this.setCacheEntry(k, {
              videoId: v.videoId,
              ...(typeof v.expiresAt === 'number' ? { expiresAt: v.expiresAt } : {}),
            });
          }
        }
      }
      this.isStorageLoaded = true;
    } catch {
      this.isStorageLoaded = true;
    }
  }

  private async persistCache(): Promise<void> {
    try {
      const obj: Record<string, StoredTrailerEntry> = {};
      this.memoryCache.forEach((entry, k) => {
        obj[k] =
          entry.expiresAt !== undefined
            ? { videoId: entry.videoId, expiresAt: entry.expiresAt }
            : entry.videoId;
      });
      await AsyncStorage.setItem(STORAGE_KEY, JSON.stringify(obj));
    } catch {
      // Ignore write errors
    }
  }

  private getCacheKey(title: string, year?: string): string {
    const clean = title.toLowerCase().replace(/[^a-z0-9]/g, '').trim();
    return year ? `${clean}_${year}` : clean;
  }

  clearCache(): void {
    this.memoryCache.clear();
    this.inFlight.clear();
    this.isStorageLoaded = false;
  }

  /**
   * Resolves official YouTube Trailer video ID with bounded LRU + 24h negative caching.
   */
  async getTrailerVideoId(title: string, year?: string): Promise<string | null> {
    if (!title || typeof title !== 'string') return null;
    await this.loadStorage();

    const cleanTitle = cleanMovieTitle(title);
    const cacheKey = this.getCacheKey(cleanTitle, year);

    const cached = this.memoryCache.get(cacheKey);
    if (cached) {
      if (cached.expiresAt !== undefined && cached.expiresAt <= Date.now()) {
        this.memoryCache.delete(cacheKey);
      } else {
        this.memoryCache.delete(cacheKey);
        this.memoryCache.set(cacheKey, cached);
        return cached.videoId || null;
      }
    }

    const pending = this.inFlight.get(cacheKey);
    if (pending) {
      return pending;
    }

    const query = `${cleanTitle} ${year || ''} official trailer`.trim();
    const searchUrl = `https://www.youtube.com/results?search_query=${encodeURIComponent(query)}`;

    const request = (async () => {
      try {
        const res = await this.client.get(searchUrl);
        const html = typeof res.data === 'string' ? res.data : String(res.data || '');

        const regex = /"videoId":"([a-zA-Z0-9_-]{11})"/g;
        let match;
        const candidates: string[] = [];
        while ((match = regex.exec(html)) !== null) {
          candidates.push(match[1]);
          if (candidates.length >= 3) break;
        }

        const videoId = candidates[0] || null;
        if (videoId) {
          this.setCacheEntry(cacheKey, { videoId });
        } else {
          // Cache misses for 24h so missing trailers don't re-scrape YouTube HTML on every reopen.
          this.setCacheEntry(cacheKey, {
            videoId: '',
            expiresAt: Date.now() + NEGATIVE_CACHE_TTL_MS,
          });
        }
        await this.persistCache();
        return videoId;
      } catch (err: any) {
        console.warn(`[TrailerService] Failed resolving trailer for "${title}":`, err?.message);
        return null;
      } finally {
        this.inFlight.delete(cacheKey);
      }
    })();

    this.inFlight.set(cacheKey, request);
    return request;
  }
}

export const trailerService = new TrailerService();
