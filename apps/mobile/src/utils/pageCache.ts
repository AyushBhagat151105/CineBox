/**
 * Lightweight in-memory TTL + bounded LRU cache with in-flight request coalescing
 * so concurrent or back-to-back `details()` + `releases()` calls share a single HTML fetch.
 */
export class PageHtmlCache {
  private readonly store = new Map<string, { html: string; expiresAt: number }>();
  private readonly inFlight = new Map<string, Promise<string>>();

  constructor(
    private readonly ttlMs = 60_000,
    private readonly maxEntries = 40
  ) {}

  get size(): number {
    return this.store.size;
  }

  private setEntry(url: string, html: string, expiresAt: number): void {
    if (this.maxEntries <= 0) return;

    if (this.store.has(url)) {
      this.store.delete(url);
    } else if (this.store.size >= this.maxEntries) {
      const now = Date.now();
      for (const [key, entry] of this.store) {
        if (entry.expiresAt <= now) {
          this.store.delete(key);
        }
      }
      while (this.store.size >= this.maxEntries) {
        const oldestKey = this.store.keys().next().value;
        if (oldestKey === undefined) break;
        this.store.delete(oldestKey);
      }
    }

    this.store.set(url, { html, expiresAt });
  }

  async getOrFetch(url: string, fetcher: () => Promise<string>): Promise<string> {
    const now = Date.now();
    const cached = this.store.get(url);
    if (cached) {
      if (cached.expiresAt > now) {
        // Refresh LRU recency on hit.
        this.store.delete(url);
        this.store.set(url, cached);
        return cached.html;
      }
      this.store.delete(url);
    }

    const pending = this.inFlight.get(url);
    if (pending) {
      return pending;
    }

    const request = fetcher()
      .then((html) => {
        this.setEntry(url, html, Date.now() + this.ttlMs);
        return html;
      })
      .finally(() => {
        this.inFlight.delete(url);
      });

    this.inFlight.set(url, request);
    return request;
  }

  clear(): void {
    this.store.clear();
    this.inFlight.clear();
  }
}
