import { mountShareView, parseShareRefDetails } from "./shareView";
import { desktopDownloads, type GithubRelease } from "./releases";
import "./style.css";
import { PRINTS, RELEASE_FALLBACK, type Print } from "./content";

const shareDetails = parseShareRefDetails(new URLSearchParams(location.search).get("share") ?? "");
if (shareDetails) {
  const fallbackApk =
    document.querySelector<HTMLAnchorElement>("[data-download]")?.href ??
    `https://github.com/AyushBhagat151105/CineBox/releases/download/${RELEASE_FALLBACK.version}/CineBox-${RELEASE_FALLBACK.version}.apk`;
  mountShareView(shareDetails, fallbackApk);
} else {
  initLandingPage();
}

function initLandingPage() {

const prefersReducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)");

/* ── Header ───────────────────────────────────────────────── */

const header = document.querySelector<HTMLElement>("[data-header]");

function syncHeader() {
  if (!header) return;
  header.classList.toggle("is-solid", window.scrollY > 24);
}

window.addEventListener("scroll", syncHeader, { passive: true });
syncHeader();

/* ── Reveal on scroll ─────────────────────────────────────── */

const revealTargets = document.querySelectorAll<HTMLElement>("[data-reveal]");

if (prefersReducedMotion.matches) {
  revealTargets.forEach((node) => node.classList.add("is-in"));
} else {
  const revealObserver = new IntersectionObserver(
    (entries) => {
      for (const entry of entries) {
        if (!entry.isIntersecting) continue;
        entry.target.classList.add("is-in");
        revealObserver.unobserve(entry.target);
      }
    },
    { rootMargin: "0px 0px -12% 0px", threshold: 0.15 },
  );

  revealTargets.forEach((node) => revealObserver.observe(node));
}

/* ── Shared tablist behaviour ─────────────────────────────── */

function initTablist(
  tabs: HTMLButtonElement[],
  activate: (tab: HTMLButtonElement) => void,
) {
  const setActive = (tab: HTMLButtonElement, focus: boolean) => {
    activate(tab);
    tabs.forEach((other) => {
      other.tabIndex = other === tab ? 0 : -1;
    });
    if (focus) tab.focus();
  };

  tabs.forEach((tab) => {
    tab.tabIndex = tab.classList.contains("is-active") ? 0 : -1;
    tab.addEventListener("click", () => setActive(tab, false));
    tab.addEventListener("keydown", (event) => {
      const step = { ArrowRight: 1, ArrowLeft: -1 } as Record<string, number>;
      const isEdge = event.key === "Home" || event.key === "End";
      if (!(event.key in step) && !isEdge) return;
      event.preventDefault();
      const current = tabs.indexOf(tab);
      const next = isEdge
        ? event.key === "Home"
          ? 0
          : tabs.length - 1
        : (current + step[event.key] + tabs.length) % tabs.length;
      setActive(tabs[next], true);
    });
  });
}

/* ── 01 · Print inspector ─────────────────────────────────── */

const inspector = document.querySelector<HTMLElement>("[data-inspector]");

if (inspector) {
  const tabs = Array.from(inspector.querySelectorAll<HTMLButtonElement>("[data-print]"));
  const still = inspector.querySelector<HTMLImageElement>("[data-still]");
  const filmTitle = inspector.querySelector<HTMLElement>("[data-film-title]");
  const filmMeta = inspector.querySelector<HTMLElement>("[data-film-meta]");
  const releaseList = inspector.querySelector<HTMLUListElement>("[data-release-list]");
  const readout = inspector.querySelector<HTMLElement>("[data-readout]");
  const printCount = inspector.querySelector<HTMLElement>("[data-print-count]");

  let probeTimers: number[] = [];

  function clearProbes() {
    probeTimers.forEach((id) => window.clearTimeout(id));
    probeTimers = [];
  }

  function buildRelease(print: Print, index: number) {
    const release = print.releases[index];
    const item = document.createElement("li");
    item.className = "release";

    const main = document.createElement("div");
    main.className = "release__main";

    const file = document.createElement("span");
    file.className = "release__file";
    file.textContent = release.file;

    const badges = document.createElement("span");
    badges.className = "release__badges";
    release.badges.forEach((label) => {
      const badge = document.createElement("span");
      badge.className = "release__badge";
      badge.textContent = label;
      badges.append(badge);
    });

    main.append(file, badges);

    const side = document.createElement("div");
    side.className = "release__side";

    const size = document.createElement("span");
    size.className = "release__size";
    size.textContent = release.size;

    const status = document.createElement("span");
    status.className = "release__status";
    status.textContent = "Queued";

    side.append(size, status);
    item.append(main, side);
    return item;
  }

  function renderReleases(print: Print, animate: boolean) {
    if (!releaseList) return;
    clearProbes();
    releaseList.replaceChildren(
      ...print.releases.map((_, index) => buildRelease(print, index)),
    );

    const rows = Array.from(releaseList.children) as HTMLElement[];
    const verified = print.releases.filter((release) => release.status === "live").length;

    if (printCount) printCount.textContent = `${print.releases.length} found`;
    if (readout) {
      readout.textContent = `${print.releases.length} prints · ${verified} verified`;
    }

    const settle = (row: HTMLElement, index: number) => {
      const release = print.releases[index];
      const status = row.querySelector<HTMLElement>(".release__status");
      if (!status) return;
      if (release.status === "live") {
        row.classList.add("is-live");
        status.textContent = "206 Seekable";
      } else {
        row.classList.add("is-dead");
        status.textContent = "Dead";
      }
    };

    if (!animate || prefersReducedMotion.matches) {
      rows.forEach(settle);
      return;
    }

    rows.forEach((row, index) => {
      const status = row.querySelector<HTMLElement>(".release__status");
      probeTimers.push(
        window.setTimeout(() => {
          row.classList.add("is-probing");
          if (status) status.textContent = "Probing";
        }, 260 + index * 340),
      );

      probeTimers.push(
        window.setTimeout(() => {
          row.classList.remove("is-probing");
          settle(row, index);
        }, 680 + index * 340),
      );
    });
  }

  function selectPrint(print: Print, animate: boolean) {
    if (still) {
      still.classList.add("is-swapping");
      window.setTimeout(() => {
        still.src = print.still;
        still.alt = print.alt;
        still.classList.remove("is-swapping");
      }, prefersReducedMotion.matches ? 0 : 220);
    }
    if (filmTitle) filmTitle.textContent = print.title;
    if (filmMeta) filmMeta.textContent = print.meta;
    renderReleases(print, animate);
  }

  const panel = inspector.querySelector<HTMLElement>(".inspector__panel");
  if (panel) {
    panel.id = "print-panel";
    panel.setAttribute("role", "tabpanel");
    panel.tabIndex = -1;
  }

  initTablist(tabs, (tab) => {
    tabs.forEach((other) => {
      const isActive = other === tab;
      other.classList.toggle("is-active", isActive);
      other.setAttribute("aria-selected", String(isActive));
    });
    const print = PRINTS[tabs.indexOf(tab)];
    if (print) selectPrint(print, true);
  });

  tabs.forEach((tab) => tab.setAttribute("aria-controls", "print-panel"));

  const initial = PRINTS[0];
  if (initial) selectPrint(initial, true);
}

/* ── 02 · Player demo ─────────────────────────────────────── */

const player = document.querySelector<HTMLElement>("[data-player]");

if (player) {
  const tracks = Array.from(player.querySelectorAll<HTMLButtonElement>("[data-track]"));
  const osd = player.querySelector<HTMLElement>("[data-player-osd]");
  const subtitle = player.querySelector<HTMLElement>("[data-subtitle]");
  const subtitleToggle = player.querySelector<HTMLButtonElement>("[data-subtitle-toggle]");

  tracks.forEach((track) => {
    track.addEventListener("click", () => {
      tracks.forEach((other) => {
        const isActive = other === track;
        other.classList.toggle("is-active", isActive);
        const state = other.querySelector<HTMLElement>(".track__state");
        if (state) state.textContent = isActive ? "Active" : "Select";
      });
      const next = track.dataset.trackOsd;
      if (next && osd) osd.textContent = next;
    });
  });

  subtitleToggle?.addEventListener("click", () => {
    const nextState = subtitleToggle.getAttribute("aria-pressed") !== "true";
    subtitleToggle.setAttribute("aria-pressed", String(nextState));
    subtitle?.classList.toggle("is-hidden", !nextState);
  });
}

/* ── 03 · TV D-pad demo ───────────────────────────────────── */

const room = document.querySelector<HTMLElement>("[data-room]");

if (room) {
  const tv = room.querySelector<HTMLElement>("[data-tv]");
  const actions = Array.from(room.querySelectorAll<HTMLButtonElement>("[data-tv-action]"));

  function focusAction(index: number) {
    actions.forEach((action, i) => action.classList.toggle("is-focused", i === index));
    actions[index]?.focus({ preventScroll: true });
  }

  function currentIndex() {
    return actions.findIndex((action) => action.classList.contains("is-focused"));
  }

  actions.forEach((action, index) => {
    action.addEventListener("click", () => focusAction(index));
  });

  room.querySelectorAll<HTMLButtonElement>("[data-dpad]").forEach((button) => {
    button.addEventListener("click", () => {
      const direction = button.dataset.dpad;
      if (direction === "ok") {
        const target = actions[currentIndex()];
        target?.click();
        return;
      }
      const step = direction === "right" || direction === "down" ? 1 : -1;
      const next = (Math.max(currentIndex(), 0) + step + actions.length) % actions.length;
      focusAction(next);
    });
  });

  tv?.addEventListener("keydown", (event) => {
    if (event.key !== "ArrowLeft" && event.key !== "ArrowRight") return;
    if (!actions.some((action) => action === document.activeElement)) return;
    event.preventDefault();
    const step = event.key === "ArrowRight" ? 1 : -1;
    const next =
      (Math.max(currentIndex(), 0) + step + actions.length) % actions.length;
    focusAction(next);
  });
}

/* ── 05 · Install tabs ────────────────────────────────────── */

const install = document.querySelector<HTMLElement>("[data-install]");

if (install) {
  const tabs = Array.from(install.querySelectorAll<HTMLButtonElement>("[data-install-tab]"));
  const panels = Array.from(install.querySelectorAll<HTMLElement>("[data-install-panel]"));

  panels.forEach((panel) => {
    const id = panel.dataset.installPanel;
    if (!id) return;
    panel.id = `install-panel-${id}`;
    panel.setAttribute("role", "tabpanel");
    panel.tabIndex = -1;
  });

  initTablist(tabs, (tab) => {
    const id = tab.dataset.installTab;
    tabs.forEach((other) => {
      const isActive = other === tab;
      other.classList.toggle("is-active", isActive);
      other.setAttribute("aria-selected", String(isActive));
      if (isActive) other.setAttribute("aria-controls", `install-panel-${id}`);
    });
    panels.forEach((panel) => {
      panel.hidden = panel.dataset.installPanel !== id;
    });
  });
}

/* ── Copy ADB command ─────────────────────────────────────── */

document.querySelectorAll<HTMLButtonElement>("[data-copy]").forEach((button) => {
  button.addEventListener("click", async () => {
    const code = button.closest(".code-block")?.querySelector("code")?.textContent;
    if (!code) return;
    try {
      await navigator.clipboard.writeText(code);
      button.textContent = "Copied";
      window.setTimeout(() => {
        button.textContent = "Copy";
      }, 1600);
    } catch {
      button.textContent = "Select";
    }
  });
});

/* ── 06 · FAQ ─────────────────────────────────────────────── */

const faq = document.querySelector<HTMLElement>("[data-faq]");

if (faq) {
  const tabs = Array.from(faq.querySelectorAll<HTMLButtonElement>("[data-faq-item]"));
  const panels = Array.from(faq.querySelectorAll<HTMLElement>("[data-faq-panel]"));

  panels.forEach((panel) => {
    const id = panel.dataset.faqPanel;
    if (!id) return;
    panel.id = `faq-panel-${id}`;
    panel.setAttribute("role", "tabpanel");
    panel.tabIndex = -1;
  });

  initTablist(tabs, (tab) => {
    const id = tab.dataset.faqItem;
    tabs.forEach((other) => {
      const isActive = other === tab;
      other.classList.toggle("is-active", isActive);
      other.setAttribute("aria-selected", String(isActive));
      if (isActive) other.setAttribute("aria-controls", `faq-panel-${id}`);
    });
    panels.forEach((panel) => {
      panel.classList.toggle("is-active", panel.dataset.faqPanel === id);
    });
  });
}

/* ── Release sync ─────────────────────────────────────────── */

async function syncRelease() {
  try {
    const response = await fetch(
      "https://api.github.com/repos/AyushBhagat151105/CineBox/releases/latest",
    );
    if (!response.ok) return;
    const release = (await response.json()) as GithubRelease;
    const asset =
      release.assets.find((file) => file.name.endsWith(".apk"));
    if (!asset) return;

    const version = release.tag_name;
    const sizeMb = Math.floor(asset.size / 1_000_000);

    document.querySelectorAll<HTMLElement>("[data-version]").forEach((node) => {
      node.textContent = version;
    });
    document.querySelectorAll<HTMLElement>("[data-release-version]").forEach((node) => {
      node.textContent = `Latest release ${version} · ${sizeMb} MB`;
    });
    document.querySelectorAll<HTMLAnchorElement>("[data-download]").forEach((link) => {
      link.href = asset.browser_download_url;
    });
    document.querySelectorAll<HTMLElement>("[data-adb]").forEach((node) => {
      node.textContent = `adb install ${asset.name}`;
    });
  } catch {
    const version = RELEASE_FALLBACK.version;
    document.querySelectorAll<HTMLElement>("[data-version]").forEach((node) => {
      node.textContent = version;
    });
  }
}

void syncRelease();

async function syncDesktop() {
  const panel = document.querySelector<HTMLElement>("[data-desktop]");
  if (!panel) return;
  const response = await fetch("https://api.github.com/repos/AyushBhagat151105/CineBox/releases");
  if (!response.ok) return;
  const downloads = desktopDownloads(await response.json());
  if (!downloads.length) return;
  for (const { label, href } of downloads) {
    const link = document.createElement("a");
    link.href = href;
    link.textContent = label;
    panel.append(link);
  }
  panel.hidden = false;
}

void syncDesktop().catch(() => {
  // Keep the Android links available when GitHub is offline.
});
}
