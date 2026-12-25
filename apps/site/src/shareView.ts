import { appLink, parseRef } from "../../../packages/core/src/utils/shareRef";
import type { GithubRelease } from "./releases";

export interface ShareRefDetails {
  ref: string;
  deepLink: string;
  provider: "zorotv" | "hdhub4u" | "fourkhdhub" | "dudefilms";
  key: string;
  season: number;
  episode: number;
  source: string;
  anilistId?: number;
  guessTitle?: string;
  guessYear?: string;
  guessType?: "movie" | "series";
}

export interface ShareMeta {
  title: string;
  year?: string;
  typeLabel: string;
  episodes?: number;
  description?: string;
  posterUrl?: string;
  fallbackPosterUrl?: string;
  backdropUrl?: string;
}

export interface CinemetaHit {
  imdb_id?: string;
  id?: string;
  name?: string;
  releaseInfo?: string;
  poster?: string;
  background?: string;
  type?: string;
}

const PROVIDER_LABELS: Record<ShareRefDetails["provider"], string> = {
  zorotv: "Anime",
  hdhub4u: "HDHub4u",
  fourkhdhub: "4KHDHub",
  dudefilms: "DudeFilms",
};

const SLUG_NOISE_RE =
  /\b(?:hindi|english|eng|tamil|telugu|malayalam|bengali|gujarati|punjabi|japanese|jap|multi|dual|audio|web|dl|webrip|webdl|hdrip|bluray|bdrip|dvdrip|hdtc|camrip|4k|2160p|1080p|720p|480p|uhd|fhd|hd|hevc|x264|x265|av1|10bit|8bit|ddp\d*|dd\d*|aac|esub|msub|sub|subbed|dub|dubbed|full|movie|movies|download|hq|cleaned|clean|uncut|unrated|extended|imax|remastered|nf|amzn|dsnp|hbo|org)\b/gi;

const CATEGORY_SEGMENTS = new Set(["series", "movie", "movies", "show", "shows", "tv", "watch", "download", "post", "posts"]);

function decodeBase64Url(input: string): string | null {
  try {
    const padded = input.replace(/-/g, "+").replace(/_/g, "/").padEnd(Math.ceil(input.length / 4) * 4, "=");
    const binary = atob(padded);
    const bytes = Uint8Array.from(binary, (c) => c.charCodeAt(0));
    return new TextDecoder().decode(bytes);
  } catch {
    return null;
  }
}

function titleCase(text: string): string {
  const minor = new Set(["a", "an", "and", "as", "at", "by", "for", "in", "of", "on", "or", "the", "to"]);
  return text
    .split(/\s+/)
    .filter(Boolean)
    .map((word, index) => {
      const lower = word.toLowerCase();
      if (index > 0 && minor.has(lower)) return lower;
      return lower.charAt(0).toUpperCase() + lower.slice(1);
    })
    .join(" ");
}

export function guessFromPath(path: string): { title?: string; year?: string; type?: "movie" | "series" } {
  const segments = path.split("/").filter(Boolean);
  if (!segments.length) return {};
  const type: "movie" | "series" | undefined =
    segments.some((s) => /^(?:series|shows?|tv)$/i.test(s)) || /season[-_\s]?\d+/i.test(path)
      ? "series"
      : segments.some((s) => /^movies?$/i.test(s))
        ? "movie"
        : undefined;
  const slug = segments.find((s) => !CATEGORY_SEGMENTS.has(s.toLowerCase())) ?? segments[segments.length - 1];
  const raw = slug.replace(/\.(?:html?|php)$/i, "").replace(/[-_+.]+/g, " ");
  const year = raw.match(/\b((?:19|20)\d{2})\b/)?.[1];
  const stripped = raw
    .replace(/\b(?:season|part|vol)\s*\d+\b/gi, " ")
    .replace(/\b(?:s\d{1,2}(?:e\d{1,3})?)\b/gi, " ")
    .replace(/\b(?:19|20)\d{2}\b/g, " ")
    .replace(SLUG_NOISE_RE, " ")
    .replace(/\s+/g, " ")
    .trim();
  return { title: stripped ? titleCase(stripped) : undefined, year, type };
}

export function parseShareRefDetails(ref: string): ShareRefDetails | null {
  const match = parseRef(ref);
  const deepLink = appLink(ref);
  if (!match || !deepLink) return null;
  const [, rawProvider, key, s, e, source = ""] = match;
  const provider = rawProvider as ShareRefDetails["provider"];
  const season = Number(s || 0);
  const episode = Number(e || 0);
  if (provider === "zorotv") {
    return { ref, deepLink, provider, key, season, episode, source, anilistId: Number(key), guessType: "series" };
  }
  const path = decodeBase64Url(key);
  const guess = path ? guessFromPath(path) : {};
  return {
    ref,
    deepLink,
    provider,
    key,
    season,
    episode,
    source,
    guessTitle: guess.title,
    guessYear: guess.year,
    guessType: guess.type,
  };
}

export function normalizeMatchTitle(value: string): string {
  return value
    .normalize("NFKD")
    .toLowerCase()
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

export function cleanPlainText(value?: string | null, maxLen = 220): string | undefined {
  if (!value) return undefined;
  const cleaned = value
    .replace(/<[^>]*>/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  if (!cleaned) return undefined;
  return cleaned.length > maxLen ? `${cleaned.slice(0, maxLen - 1).trimEnd()}…` : cleaned;
}

function safeHttps(url?: string | null): string | undefined {
  if (!url) return undefined;
  try {
    const parsed = new URL(url);
    return parsed.protocol === "https:" ? parsed.href : undefined;
  } catch {
    return undefined;
  }
}

export function pickExactCinemetaMatch(
  metas: CinemetaHit[],
  title: string,
  year?: string,
): CinemetaHit | null {
  const target = normalizeMatchTitle(title);
  if (!target) return null;
  const exact = metas.filter((item) => {
    if (!item.name || normalizeMatchTitle(item.name) !== target) return false;
    if (year && item.releaseInfo && !String(item.releaseInfo).startsWith(year)) return false;
    return true;
  });
  if (!exact.length) return null;
  if (year) {
    return exact.find((item) => String(item.releaseInfo ?? "").startsWith(year)) ?? exact[0];
  }
  return exact.sort((a, b) => Number(Boolean(b.poster)) - Number(Boolean(a.poster)))[0];
}

async function fetchAniListMeta(id: number): Promise<ShareMeta | null> {
  const query = `query($id:Int){Media(id:$id,type:ANIME){title{english romaji}coverImage{extraLarge large}bannerImage format seasonYear episodes description(asHtml:false)}}`;
  const response = await fetch("https://graphql.anilist.co", {
    method: "POST",
    headers: { "Content-Type": "application/json", Accept: "application/json" },
    body: JSON.stringify({ query, variables: { id } }),
  });
  if (!response.ok) return null;
  const json = (await response.json()) as {
    data?: {
      Media?: {
        title?: { english?: string | null; romaji?: string | null };
        coverImage?: { extraLarge?: string | null; large?: string | null };
        bannerImage?: string | null;
        format?: string | null;
        seasonYear?: number | null;
        episodes?: number | null;
        description?: string | null;
      };
    };
  };
  const media = json.data?.Media;
  if (!media) return null;
  const title = media.title?.english || media.title?.romaji;
  if (!title) return null;
  const format = media.format === "MOVIE" ? "Anime Movie" : "Anime Series";
  return {
    title,
    year: media.seasonYear ? String(media.seasonYear) : undefined,
    typeLabel: format,
    episodes: media.episodes ?? undefined,
    description: cleanPlainText(media.description),
    posterUrl: safeHttps(media.coverImage?.extraLarge || media.coverImage?.large),
    fallbackPosterUrl: safeHttps(media.coverImage?.large),
    backdropUrl: safeHttps(media.bannerImage),
  };
}

async function fetchCinemetaMeta(details: ShareRefDetails): Promise<ShareMeta | null> {
  if (!details.guessTitle) return null;
  const types: ("movie" | "series")[] =
    details.guessType === "movie"
      ? ["movie", "series"]
      : details.guessType === "series"
        ? ["series", "movie"]
        : ["movie", "series"];
  const encoded = encodeURIComponent(details.guessTitle);
  for (const type of types) {
    try {
      const response = await fetch(`https://v3-cinemeta.strem.io/catalog/${type}/top/search=${encoded}.json`);
      if (!response.ok) continue;
      const data = (await response.json()) as { metas?: CinemetaHit[] };
      const match = pickExactCinemetaMatch(data.metas ?? [], details.guessTitle, details.guessYear);
      if (!match) continue;
      const imdbId = match.imdb_id || match.id;
      const mediumPoster = imdbId && /^tt\d+$/.test(imdbId)
        ? `https://images.metahub.space/poster/medium/${imdbId}/img`
        : undefined;
      return {
        title: match.name || details.guessTitle,
        year: match.releaseInfo ? String(match.releaseInfo).slice(0, 9) : details.guessYear,
        typeLabel: type === "movie" ? "Movie" : "Series",
        posterUrl: safeHttps(mediumPoster || match.poster),
        fallbackPosterUrl: safeHttps(match.poster),
        backdropUrl: safeHttps(match.background),
      };
    } catch {
      continue;
    }
  }
  return null;
}

function el<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  className?: string,
  text?: string,
): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

function makePlayIcon(): SVGSVGElement {
  const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  svg.setAttribute("class", "icon");
  svg.setAttribute("viewBox", "0 0 24 24");
  svg.setAttribute("aria-hidden", "true");
  const path = document.createElementNS("http://www.w3.org/2000/svg", "path");
  path.setAttribute("d", "M8 5.5v13l11-6.5-11-6.5Z");
  path.setAttribute("fill", "currentColor");
  svg.append(path);
  return svg;
}

function sourceBadgeLabel(source: string): string | null {
  if (!source) return null;
  if (source === "hydrax") return "AniDisk · Hydrax";
  if (source === "earnvids") return "AniDisk · EarnVids";
  return "Shared source";
}

function buildFallbackPoster(title: string): HTMLElement {
  const box = el("div", "share-poster__fallback");
  const mark = el("span", "share-poster__monogram", title.trim().slice(0, 1).toUpperCase() || "C");
  const caption = el("span", "share-poster__caption", title);
  box.append(mark, caption);
  return box;
}

function applyPoster(frame: HTMLElement, meta: ShareMeta) {
  frame.replaceChildren();
  const poster = safeHttps(meta.posterUrl);
  const fallback = safeHttps(meta.fallbackPosterUrl);
  if (!poster && !fallback) {
    frame.append(buildFallbackPoster(meta.title));
    return;
  }
  const img = document.createElement("img");
  img.alt = meta.title;
  img.decoding = "async";
  img.src = poster || fallback!;
  let triedFallback = !poster;
  img.addEventListener("error", () => {
    if (!triedFallback && fallback && fallback !== img.src) {
      triedFallback = true;
      img.src = fallback;
    } else {
      frame.replaceChildren(buildFallbackPoster(meta.title));
    }
  });
  frame.append(img);
}

export function mountShareView(details: ShareRefDetails, fallbackApkUrl: string): void {
  document.body.classList.add("is-share-page");
  const initialTitle =
    details.guessTitle || (details.provider === "zorotv" ? "Shared Anime" : "Shared from CineBox");
  document.title = `${initialTitle} · CineBox`;

  const header = document.createElement("header");
  header.className = "share-header";
  const headerInner = el("div", "wrap share-header__inner");
  const brand = el("a", "brand");
  brand.href = "/";
  brand.setAttribute("aria-label", "CineBox home");
  const mark = document.createElement("img");
  mark.className = "brand__mark";
  mark.src = "/assets/brand-mark.svg";
  mark.width = 28;
  mark.height = 28;
  mark.alt = "";
  brand.append(mark, el("span", "brand__name", "CineBox"));
  const explore = el("a", "quiet-link share-header__explore", "Explore CineBox");
  explore.href = "/";
  headerInner.append(brand, explore);
  header.append(headerInner);

  const stage = el("main", "share-stage");
  stage.id = "main";
  const backdrop = el("div", "share-backdrop");
  backdrop.setAttribute("aria-hidden", "true");
  const scrim = el("div", "share-scrim");
  scrim.setAttribute("aria-hidden", "true");

  const card = el("section", "share-card");
  card.setAttribute("aria-labelledby", "share-title");

  const posterFrame = el("div", "share-poster is-loading");
  posterFrame.append(buildFallbackPoster(initialTitle));

  const body = el("div", "share-body");
  const eyebrow = el("div", "share-eyebrow");
  eyebrow.append(el("span", "share-eyebrow__label", "Shared via CineBox"));

  const typeBadge = el("span", "pill share-pill", PROVIDER_LABELS[details.provider]);
  eyebrow.append(typeBadge);

  if (details.episode > 0) {
    const epText = details.season > 0 ? `S${details.season} · E${details.episode}` : `Ep ${details.episode}`;
    eyebrow.append(el("span", "pill share-pill share-pill--gold", epText));
  }
  const srcLabel = sourceBadgeLabel(details.source);
  if (srcLabel) {
    eyebrow.append(el("span", "pill share-pill", srcLabel));
  }

  const titleNode = el("h1", "share-title", initialTitle);
  titleNode.id = "share-title";

  const metaLine = el("p", "share-meta");
  const initialMetaParts = [
    details.guessYear,
    details.guessType === "movie" ? "Movie" : details.guessType === "series" ? "Series" : undefined,
    details.provider === "zorotv" ? "Loading title details…" : undefined,
  ].filter((part): part is string => Boolean(part));
  metaLine.textContent = initialMetaParts.join(" · ");

  const synopsis = el("p", "share-synopsis");
  synopsis.hidden = true;

  const actions = el("div", "share-actions");
  const openBtn = el("a", "button button--gold");
  openBtn.href = details.deepLink;
  openBtn.append(makePlayIcon(), el("span", "", "Open in CineBox"));

  const copyBtn = el("button", "button share-copy", "Copy link");
  copyBtn.type = "button";
  copyBtn.addEventListener("click", async () => {
    try {
      await navigator.clipboard.writeText(window.location.href);
      copyBtn.textContent = "Link copied";
    } catch {
      copyBtn.textContent = "Copy failed";
    }
    window.setTimeout(() => {
      copyBtn.textContent = "Copy link";
    }, 1800);
  });
  actions.append(openBtn, copyBtn);

  const installBox = el("div", "share-install");
  const installHint = el("p", "share-install__hint", "Don't have CineBox yet? Install it, then open this link again.");
  const installLinks = el("div", "share-install__links");
  const apkLink = el("a", "share-install__link", "Download Android APK");
  apkLink.href = fallbackApkUrl;
  const desktopLink = el("a", "share-install__link", "Desktop (Win / Linux)");
  desktopLink.href = "/#install";
  installLinks.append(apkLink, desktopLink);
  installBox.append(installHint, installLinks);

  body.append(eyebrow, titleNode, metaLine, synopsis, actions, installBox);
  card.append(posterFrame, body);
  stage.append(backdrop, scrim, card);

  document.body.replaceChildren(header, stage);

  const applyMeta = (meta: ShareMeta | null) => {
    posterFrame.classList.remove("is-loading");
    if (!meta) {
      metaLine.textContent = [details.guessYear, PROVIDER_LABELS[details.provider]].filter(Boolean).join(" · ");
      applyPoster(posterFrame, { title: initialTitle, typeLabel: PROVIDER_LABELS[details.provider] });
      return;
    }
    document.title = `${meta.title} · CineBox`;
    titleNode.textContent = meta.title;
    typeBadge.textContent = meta.typeLabel;
    const parts = [
      meta.year,
      meta.episodes ? `${meta.episodes} episodes` : undefined,
      details.episode > 0
        ? details.season > 0
          ? `Season ${details.season}, Episode ${details.episode}`
          : `Episode ${details.episode}`
        : undefined,
    ].filter((part): part is string => Boolean(part));
    metaLine.textContent = parts.join(" · ");
    if (meta.description) {
      synopsis.textContent = meta.description;
      synopsis.hidden = false;
    }
    applyPoster(posterFrame, meta);
    const bg = safeHttps(meta.backdropUrl || meta.posterUrl);
    if (bg) {
      backdrop.style.backgroundImage = `url("${bg}")`;
      backdrop.classList.add("is-ready");
    }
  };

  const loadMeta = details.anilistId ? fetchAniListMeta(details.anilistId) : fetchCinemetaMeta(details);
  void loadMeta.then(applyMeta).catch(() => applyMeta(null));

  void fetch("https://api.github.com/repos/AyushBhagat151105/CineBox/releases/latest")
    .then((res) => (res.ok ? res.json() : null))
    .then((release: GithubRelease | null) => {
      const apk = release?.assets?.find((file) => file.name.endsWith(".apk"));
      if (apk) apkLink.href = apk.browser_download_url;
    })
    .catch(() => {
      // Keep fallback APK URL when GitHub is offline.
    });
}
