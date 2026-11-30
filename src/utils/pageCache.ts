/**
 * Lightweight in-memory TTL cache with in-flight request coalescing so concurrent
 * or back-to-back `details()` + `releases()` calls share a single HTML fetch.
 */
export class PageHtmlCache {
  private readonly store = new Map<string, { html: string; expiresAt: number }>();
  private readonly inFlight = new Map<string, Promise<string>>();

  constructor(private readonly ttlMs = 60_000) {}

  async getOrFetch(url: string, fetcher: () => Promise<string>): Promise<string> {
    const now = Date.now();
    const cached = this.store.get(url);
    if (cached && cached.expiresAt > now) {
      return cached.html;
    }

    const pending = this.inFlight.get(url);
    if (pending) {
      return pending;
    }

    const request = fetcher()
      .then((html) => {
        this.store.set(url, { html, expiresAt: Date.now() + this.ttlMs });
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
