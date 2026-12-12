/**
 * The bridge between the settings page on amasser.keyforge.cards and the
 * extension. It marks the page so that the page knows the extension is
 * there, and passes the requests of the page to the service worker. The
 * service worker accepts from this origin only the settings requests, and
 * its answers have no tokens.
 */

const version = chrome.runtime.getManifest().version;
document.documentElement.dataset["amasser"] = version;

interface PageMessage {
  source: "amasser-page";
  id: string;
  request: unknown;
}

const isPageMessage = (v: unknown): v is PageMessage => {
  const o = v as Partial<PageMessage> | null;
  return (
    o !== null && typeof o === "object" && o.source === "amasser-page" && typeof o.id === "string"
  );
};

window.addEventListener("message", (e: MessageEvent<unknown>) => {
  if (e.source !== window || e.origin !== location.origin || !isPageMessage(e.data)) {
    return;
  }
  const { id, request } = e.data;
  chrome.runtime.sendMessage(request).then(
    (result: unknown) => window.postMessage({ source: "amasser-ext", id, result }, location.origin),
    (err: unknown) =>
      window.postMessage(
        { source: "amasser-ext", id, result: { error: String(err) } },
        location.origin,
      ),
  );
});

window.postMessage({ source: "amasser-ext", type: "HELLO", version }, location.origin);
