/**
 * Master Vault: start a sync on a page load and on a deck scan (if the
 * automatic sync is on), and add links to DoK and keyforge.cards on the
 * deck pages and the deck list rows.
 */
import { normalize } from "./settings.ts";

interface LinkSite {
  cls: string;
  title: string;
  label: string;
  icon: string;
  url: (id: string) => string;
}

const linkSites: Record<"dok" | "kfc", LinkSite> = {
  dok: {
    cls: "dok-badge-link",
    title: "Open in Decks of KeyForge",
    label: "Decks of KeyForge",
    icon: "icons/dok.png",
    url: (id) => `https://decksofkeyforge.com/decks/${id}`,
  },
  kfc: {
    cls: "kfc-badge-link",
    title: "Open in keyforge.cards",
    label: "keyforge.cards",
    icon: "icons/kfc.svg",
    url: (id) => `https://decks.keyforge.cards/d/${id}`,
  },
};

const deckIdOf = (href: string | null): string | null =>
  href?.match(/\/deck-details\/([a-zA-Z0-9-]+)/)?.[1] ?? null;

// The icon has a fixed square size, so the Master Vault CSS cannot stretch
// it or push it out of its box.
const icon = (site: LinkSite, size: string): HTMLImageElement => {
  const img = document.createElement("img");
  img.src = chrome.runtime.getURL(site.icon);
  img.alt = "";
  img.width = 32;
  img.height = 32;
  Object.assign(img.style, {
    width: size,
    height: size,
    flex: "none",
    objectFit: "contain",
    borderRadius: "22%",
    verticalAlign: "middle",
  });
  return img;
};

/** DetailsLink adds the link button of a site to the deck page. */
const detailsLink = (site: LinkSite): void => {
  const id = deckIdOf(window.location.pathname);
  const box = document.querySelector(".deck-details__action-btns");
  if (id === null || box === null) {
    return;
  }
  const old = box.querySelector<HTMLAnchorElement>(`.${site.cls}`);
  if (old !== null) {
    if (old.href === site.url(id)) {
      return;
    }
    old.remove();
  }
  const a = document.createElement("a");
  a.href = site.url(id);
  a.target = "_blank";
  a.rel = "noopener noreferrer";
  a.className = `deck-details__toggle-btn ${site.cls}`;
  Object.assign(a.style, {
    display: "flex",
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: "0.4em",
  });
  a.title = site.title;
  const text = document.createElement("span");
  text.textContent = site.label;
  text.className = "icon-checkbox__label";
  a.append(icon(site, "1.5em"), text);
  box.append(a);
};

/**
 * RowLinks adds the link badge of a site to each deck list row, after the
 * deck name. The house list has a fixed width, so a badge there can go
 * out of the row.
 */
const rowLinks = (site: LinkSite): void => {
  for (const row of document.querySelectorAll(".deck-list__data-row")) {
    const name = row.querySelector(".deck-list__deck-name");
    const id = deckIdOf(name?.querySelector("a")?.getAttribute("href") ?? null);
    if (id === null || name === null) {
      continue;
    }
    // A badge of an older version can be in the house list: move it.
    const old = row.querySelector<HTMLAnchorElement>(`.${site.cls}`);
    if (old !== null) {
      if (old.href === site.url(id) && old.parentElement === name) {
        continue;
      }
      old.remove();
    }
    const a = document.createElement("a");
    a.className = site.cls;
    a.href = site.url(id);
    a.rel = "noopener noreferrer";
    a.target = "_blank";
    a.title = site.title;
    a.setAttribute("aria-label", site.title);
    Object.assign(a.style, { marginLeft: "0.4em", display: "inline-block", lineHeight: "0" });
    name.append(a);
    a.append(icon(site, "1.25em"));
  }
};

/** WatchScans starts a sync when the scan dialog shows a new added deck. */
const watchScans = (): void => {
  let last: string | null = null;
  let timer: ReturnType<typeof setTimeout> | null = null;
  new MutationObserver(() => {
    if (document.querySelector(".add-deck-modal__header-image--success") === null) {
      return;
    }
    const scan = document.querySelector(".add-deck-modal__status")?.textContent ?? "";
    if (timer !== null) {
      clearTimeout(timer);
    }
    timer = setTimeout(() => {
      if (scan !== last) {
        last = scan;
        chrome.runtime.sendMessage({ type: "SYNC_START", reason: "scan" }).catch(() => {});
      }
    }, 500);
  }).observe(document.body, { childList: true, subtree: true });
};

const run = async (): Promise<void> => {
  const s = normalize((await chrome.storage.local.get("settings"))["settings"]);
  if (s.auto) {
    chrome.runtime.sendMessage({ type: "SYNC_START", reason: "mv-page" }).catch(() => {});
    watchScans();
  }
  const sites = [s.links.dok ? linkSites.dok : null, s.links.kfc ? linkSites.kfc : null].filter(
    (x): x is LinkSite => x !== null,
  );
  if (sites.length === 0) {
    return;
  }
  const update = (): void => {
    for (const site of sites) {
      detailsLink(site);
      rowLinks(site);
    }
  };
  update();
  new MutationObserver(update).observe(document.body, {
    childList: true,
    subtree: true,
    attributes: true,
    attributeFilter: ["href"],
  });
};

void run();
