/**
 * Decks of KeyForge: send the sign-in token of the page to the service
 * worker when the user is signed in, and add a keyforge.cards link to the
 * deck pages (if the link setting is on). The token stays in the extension.
 */
import { normalize } from "./settings.ts";

const linkId = "amasser-kfc-link";

const deckIdOf = (path: string): string | null =>
  path.match(/^\/decks\/([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})/i)?.[1] ??
  null;

// DoK is a single-page app with no known slot for the link, so the link
// floats at the bottom left of the deck page.
const kfcLink = (): void => {
  const id = deckIdOf(window.location.pathname);
  const old = document.getElementById(linkId);
  const href = id === null ? "" : `https://decks.keyforge.cards/d/${id}`;
  if (old instanceof HTMLAnchorElement && old.href === href) {
    return;
  }
  old?.remove();
  if (id === null) {
    return;
  }
  const a = document.createElement("a");
  a.id = linkId;
  a.href = href;
  a.target = "_blank";
  a.rel = "noopener noreferrer";
  a.title = "Open in keyforge.cards";
  Object.assign(a.style, {
    position: "fixed",
    left: "16px",
    bottom: "16px",
    zIndex: "1200",
    display: "flex",
    alignItems: "center",
    gap: "8px",
    padding: "6px 12px 6px 6px",
    borderRadius: "20px",
    background: "#fff",
    color: "#1a1a1a",
    font: "500 14px/1.2 system-ui, sans-serif",
    textDecoration: "none",
    boxShadow: "0 2px 8px rgba(0, 0, 0, 0.3)",
  });
  const img = document.createElement("img");
  img.src = chrome.runtime.getURL("icons/kfc.svg");
  img.alt = "";
  img.width = 28;
  img.height = 28;
  img.style.borderRadius = "22%";
  const text = document.createElement("span");
  text.textContent = "keyforge.cards";
  a.append(img, text);
  document.body.append(a);
};

const run = async (): Promise<void> => {
  const s = normalize((await chrome.storage.local.get("settings"))["settings"]);
  if (s.links.dokKfc) {
    kfcLink();
    setInterval(kfcLink, 1_000);
  }
  if (!s.targets.dok && !s.notes.sync && !s.notes.tags) {
    return;
  }
  let last = "";
  const check = (): void => {
    const token = window.localStorage.getItem("AUTH");
    if (token !== null && token !== "" && token !== last) {
      last = token;
      chrome.runtime.sendMessage({ type: "AUTH_DOK", token }).catch(() => {});
    }
  };
  check();
  setInterval(check, 5_000);
};

void run();
