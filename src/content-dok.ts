/**
 * Decks of KeyForge: send the sign-in token of the page to the service
 * worker when the user is signed in. The token stays in the extension.
 */
import { normalize } from "./settings.ts";

const run = async (): Promise<void> => {
  const s = normalize((await chrome.storage.local.get("settings"))["settings"]);
  if (!s.targets.dok && !s.notes.sync) {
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
