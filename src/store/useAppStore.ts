import { create } from 'zustand';
import AsyncStorage from '@react-native-async-storage/async-storage';
import {
  DownloadItem,
  DownloadStatus,
  FavoriteItem,
  PreferredPlayer,
  PreferredQuality,
  ProviderId,
  SearchHistoryItem,
  WatchHistoryItem,
} from '@/types';

function safeParseJson<T>(raw: string | null, fallback: T): T {
  if (!raw) return fallback;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

export type { PreferredPlayer, PreferredQuality };

export interface DownloadProgressState {
  bytesWritten: number;
  totalBytes: number;
  progressPercent: number;
  downloadSpeed?: string;
  estimatedTimeLeft?: string;
}

function isSameWatchHistoryEntry(
  h: WatchHistoryItem,
  mediaId: string,
  season?: number,
  episode?: number,
  provider?: ProviderId
): boolean {
  if (h.mediaId !== mediaId) return false;
  if (provider && h.provider && h.provider !== provider) return false;
  if (episode !== undefined) {
    return (
      h.episode === episode &&
      (season === undefined ? h.season === undefined : h.season === season)
    );
  }
  return true;
}

interface AppState {
  watchHistory: WatchHistoryItem[];
  favorites: FavoriteItem[];
  searchHistory: SearchHistoryItem[];
  downloads: DownloadItem[];
  downloadProgress: Record<string, DownloadProgressState>;
  preferredQuality: PreferredQuality;
  preferredLanguage: string;
  preferredPlayer: PreferredPlayer;
  skipSeconds: number; // 5, 10, 15, 30
  gesturesEnabled: boolean;
  autoFailoverEnabled: boolean;
  isLoaded: boolean;

  loadStorage: () => Promise<void>;
  saveProgress: (item: Omit<WatchHistoryItem, 'timestamp'>) => Promise<void>;
  getProgress: (mediaId: string, season?: number, episode?: number, provider?: ProviderId) => WatchHistoryItem | undefined;
  removeFromHistory: (mediaId: string, season?: number, episode?: number, provider?: ProviderId) => Promise<void>;
  setSkipSeconds: (seconds: number) => Promise<void>;
  setPreferredPlayer: (player: PreferredPlayer) => Promise<void>;
  setPreferredQuality: (quality: PreferredQuality) => Promise<void>;
  setPreferredLanguage: (language: string) => Promise<void>;
  setGesturesEnabled: (enabled: boolean) => Promise<void>;
  setAutoFailoverEnabled: (enabled: boolean) => Promise<void>;
  toggleFavorite: (item: Omit<FavoriteItem, 'addedAt'>) => Promise<void>;
  isFavorite: (mediaId: string, provider?: ProviderId) => boolean;
  clearHistory: () => Promise<void>;
  addSearchQuery: (query: string) => Promise<void>;
  removeSearchQuery: (id: string) => Promise<void>;
  clearSearchHistory: () => Promise<void>;
  addDownload: (item: DownloadItem) => Promise<void>;
  updateDownload: (id: string, updates: Partial<DownloadItem>) => void;
  updateDownloadProgress: (id: string, progress: DownloadProgressState) => void;
  clearDownloadProgress: (id: string) => void;
  persistDownloads: () => Promise<void>;
  removeDownload: (id: string) => Promise<void>;
  clearCompletedDownloads: () => Promise<void>;
  getDownload: (mediaId: string, season?: number, episode?: number, provider?: ProviderId) => DownloadItem | undefined;
}

export const useAppStore = create<AppState>((set, get) => ({
  watchHistory: [],
  favorites: [],
  searchHistory: [],
  downloads: [],
  downloadProgress: {},
  preferredQuality: 'Auto',
  preferredLanguage: 'Hindi',
  preferredPlayer: 'builtin',
  skipSeconds: 10,
  gesturesEnabled: true,
  autoFailoverEnabled: true,
  isLoaded: false,

  loadStorage: async () => {
    try {
      const [
        historyJson,
        favsJson,
        skipStr,
        playerStr,
        searchJson,
        downloadsJson,
        qualityStr,
        languageStr,
        gesturesStr,
        failoverStr,
      ] = await Promise.all([
        AsyncStorage.getItem('@cinebox_history'),
        AsyncStorage.getItem('@cinebox_favorites'),
        AsyncStorage.getItem('@cinebox_skip_seconds'),
        AsyncStorage.getItem('@cinebox_preferred_player'),
        AsyncStorage.getItem('@cinebox_search_history'),
        AsyncStorage.getItem('@cinebox_downloads'),
        AsyncStorage.getItem('@cinebox_preferred_quality'),
        AsyncStorage.getItem('@cinebox_preferred_language'),
        AsyncStorage.getItem('@cinebox_gestures_enabled'),
        AsyncStorage.getItem('@cinebox_auto_failover'),
      ]);

      const parsedHistory = safeParseJson<WatchHistoryItem[]>(historyJson, []);
      const sanitizedHistory = (Array.isArray(parsedHistory) ? parsedHistory : []).filter(
        (item) => item && typeof item.mediaId === 'string' && typeof item.title === 'string' && item.title.trim().length > 0
      );

      if (sanitizedHistory.length !== parsedHistory.length) {
        AsyncStorage.setItem('@cinebox_history', JSON.stringify(sanitizedHistory)).catch(() => {});
      }

      // Interrupted active downloads become paused cleanly; preserve queued items for startup recovery
      const parsedDownloads = safeParseJson<DownloadItem[]>(downloadsJson, []);
      const sanitizedDownloads = (Array.isArray(parsedDownloads) ? parsedDownloads : []).map((item) => {
        if (item.status === 'downloading') {
          return { ...item, status: 'paused' as DownloadStatus };
        }
        return item;
      });
      const parsedFavorites = safeParseJson<FavoriteItem[]>(favsJson, []);
      const parsedSearch = safeParseJson<SearchHistoryItem[]>(searchJson, []);

      const normalizedPlayer: PreferredPlayer =
        playerStr === 'chooser'
          ? 'ask'
          : ((playerStr as PreferredPlayer) || 'builtin');

      console.log(`[Store] 📦 loadStorage finished. Loaded ${sanitizedHistory.length} history, ${sanitizedDownloads.length} downloads`);
      set({
        watchHistory: sanitizedHistory,
        favorites: Array.isArray(parsedFavorites) ? parsedFavorites : [],
        searchHistory: Array.isArray(parsedSearch) ? parsedSearch : [],
        downloads: sanitizedDownloads,
        downloadProgress: {},
        skipSeconds: skipStr ? parseInt(skipStr, 10) : 10,
        preferredPlayer: normalizedPlayer,
        preferredQuality: (qualityStr as PreferredQuality) || 'Auto',
        preferredLanguage: languageStr || 'Hindi',
        gesturesEnabled: gesturesStr !== 'false',
        autoFailoverEnabled: failoverStr !== 'false',
        isLoaded: true,
      });
    } catch (err: any) {
      console.warn('[Store] ⚠️ Failed to load storage:', err?.message);
      set({ isLoaded: true });
    }
  },

  addSearchQuery: async (rawQuery: string) => {
    const trimmed = rawQuery.trim();
    if (trimmed.length < 2) return;

    const current = get().searchHistory;
    const filtered = current.filter(
      (item) => item.query.toLowerCase() !== trimmed.toLowerCase()
    );

    const newItem: SearchHistoryItem = {
      id: `${Date.now()}_${Math.random().toString(36).substring(2, 7)}`,
      query: trimmed,
      timestamp: Date.now(),
    };

    const updated = [newItem, ...filtered].slice(0, 20);
    set({ searchHistory: updated });
    await AsyncStorage.setItem('@cinebox_search_history', JSON.stringify(updated));
  },

  removeSearchQuery: async (id: string) => {
    const updated = get().searchHistory.filter((item) => item.id !== id);
    set({ searchHistory: updated });
    await AsyncStorage.setItem('@cinebox_search_history', JSON.stringify(updated));
  },

  clearSearchHistory: async () => {
    set({ searchHistory: [] });
    await AsyncStorage.removeItem('@cinebox_search_history');
  },

  setSkipSeconds: async (seconds: number) => {
    set({ skipSeconds: seconds });
    await AsyncStorage.setItem('@cinebox_skip_seconds', seconds.toString());
  },

  setPreferredPlayer: async (player: PreferredPlayer) => {
    set({ preferredPlayer: player });
    await AsyncStorage.setItem('@cinebox_preferred_player', player);
  },

  setPreferredQuality: async (quality: PreferredQuality) => {
    set({ preferredQuality: quality });
    await AsyncStorage.setItem('@cinebox_preferred_quality', quality);
  },

  setPreferredLanguage: async (language: string) => {
    set({ preferredLanguage: language });
    await AsyncStorage.setItem('@cinebox_preferred_language', language);
  },

  setGesturesEnabled: async (enabled: boolean) => {
    set({ gesturesEnabled: enabled });
    await AsyncStorage.setItem('@cinebox_gestures_enabled', String(enabled));
  },

  setAutoFailoverEnabled: async (enabled: boolean) => {
    set({ autoFailoverEnabled: enabled });
    await AsyncStorage.setItem('@cinebox_auto_failover', String(enabled));
  },

  getProgress: (mediaId: string, season?: number, episode?: number, provider?: ProviderId) => {
    return get().watchHistory.find((h) => isSameWatchHistoryEntry(h, mediaId, season, episode, provider));
  },

  removeFromHistory: async (mediaId: string, season?: number, episode?: number, provider?: ProviderId) => {
    const current = get().watchHistory;
    const filtered = current.filter((h) => !isSameWatchHistoryEntry(h, mediaId, season, episode, provider));

    set({ watchHistory: filtered });
    await AsyncStorage.setItem('@cinebox_history', JSON.stringify(filtered));
  },

  saveProgress: async (item) => {
    const current = get().watchHistory;
    // Match either exact episode (including single-season series where season is undefined) or the movie
    const filtered = current.filter(
      (h) => !isSameWatchHistoryEntry(h, item.mediaId, item.season, item.episode, item.provider)
    );

    const isDone =
      item.completed ??
      (item.durationSeconds > 0 && item.positionSeconds / item.durationSeconds >= 0.9);

    const updatedItem: WatchHistoryItem = {
      ...item,
      completed: isDone,
      timestamp: Date.now(),
    };

    const newHistory = [updatedItem, ...filtered].slice(0, 50); // Keep 50 recent items
    set({ watchHistory: newHistory });

    await AsyncStorage.setItem('@cinebox_history', JSON.stringify(newHistory));
  },

  toggleFavorite: async (item) => {
    const current = get().favorites;
    const exists = current.some(
      (f) => f.mediaId === item.mediaId && (!item.provider || !f.provider || f.provider === item.provider)
    );
    console.log(`[Store] 🔖 toggleFavorite for "${item.mediaId}". Exists: ${exists}, Count before: ${current.length}`);

    let newFavs: FavoriteItem[];
    if (exists) {
      newFavs = current.filter(
        (f) => !(f.mediaId === item.mediaId && (!item.provider || !f.provider || f.provider === item.provider))
      );
    } else {
      newFavs = [{ ...item, addedAt: Date.now() }, ...current];
    }

    set({ favorites: newFavs });
    console.log(`[Store] 🔖 Favorites updated, new count: ${newFavs.length}`);
    await AsyncStorage.setItem('@cinebox_favorites', JSON.stringify(newFavs));
  },

  isFavorite: (mediaId: string, provider?: ProviderId) => {
    return get().favorites.some(
      (f) => f.mediaId === mediaId && (!provider || !f.provider || f.provider === provider)
    );
  },

  clearHistory: async () => {
    set({ watchHistory: [] });
    await AsyncStorage.removeItem('@cinebox_history');
  },

  addDownload: async (item: DownloadItem) => {
    const current = get().downloads;
    const filtered = current.filter((d) => d.id !== item.id);
    const updated = [item, ...filtered];
    set({ downloads: updated });
    await AsyncStorage.setItem('@cinebox_downloads', JSON.stringify(updated));
  },

  updateDownload: (id: string, updates: Partial<DownloadItem>) => {
    const current = get().downloads;
    if (!current.some((d) => d.id === id)) return;
    const updated = current.map((d) => (d.id === id ? { ...d, ...updates } : d));
    set({ downloads: updated });
  },

  updateDownloadProgress: (id: string, progress: DownloadProgressState) => {
    set((state) => ({
      downloadProgress: {
        ...state.downloadProgress,
        [id]: progress,
      },
    }));
  },

  clearDownloadProgress: (id: string) => {
    set((state) => {
      if (!(id in state.downloadProgress)) return state;
      const next = { ...state.downloadProgress };
      delete next[id];
      return { downloadProgress: next };
    });
  },

  persistDownloads: async () => {
    const current = get().downloads;
    await AsyncStorage.setItem('@cinebox_downloads', JSON.stringify(current));
  },

  removeDownload: async (id: string) => {
    const current = get().downloads;
    const updated = current.filter((d) => d.id !== id);
    const prevProgress = get().downloadProgress;
    if (id in prevProgress) {
      const nextProgress = { ...prevProgress };
      delete nextProgress[id];
      set({ downloads: updated, downloadProgress: nextProgress });
    } else {
      set({ downloads: updated });
    }
    await AsyncStorage.setItem('@cinebox_downloads', JSON.stringify(updated));
  },

  clearCompletedDownloads: async () => {
    const current = get().downloads;
    const removedIds = new Set(current.filter((d) => d.status === 'completed').map((d) => d.id));
    const updated = current.filter((d) => d.status !== 'completed');
    const prevProgress = get().downloadProgress;
    let nextProgress: Record<string, DownloadProgressState> | null = null;
    for (const id of removedIds) {
      if (id in prevProgress) {
        if (!nextProgress) nextProgress = { ...prevProgress };
        delete nextProgress[id];
      }
    }
    set(nextProgress ? { downloads: updated, downloadProgress: nextProgress } : { downloads: updated });
    await AsyncStorage.setItem('@cinebox_downloads', JSON.stringify(updated));
  },

  getDownload: (mediaId: string, season?: number, episode?: number, provider?: ProviderId) => {
    const downloads = get().downloads;
    return downloads.find((d) => {
      if (d.mediaId !== mediaId) return false;
      if (provider && d.provider && d.provider !== provider) return false;
      if (episode !== undefined) {
        return d.episode === episode && (season === undefined ? d.season === undefined : d.season === season);
      }
      return season === undefined || d.season === season;
    });
  },
}));
