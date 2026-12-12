/**
 * The Crucible Online: send the refresh token that the TCO client keeps in
 * localStorage to the service worker. The token stays in the extension.
 */
import { normalize } from "./settings.ts";

const run = async (): Promise<void> => {
  const s = normalize((await chrome.storage.local.get("settings"))["settings"]);
  if (!s.targets.tco) {
    return;
  }
  let last = "";
  const check = (): void => {
    const token = window.localStorage.getItem("refreshToken");
    if (token !== null && token !== "" && token !== last) {
      last = token;
      chrome.runtime.sendMessage({ type: "AUTH_TCO", token }).catch(() => {});
    }
  };
  check();
  setInterval(check, 5_000);
};

void run();
