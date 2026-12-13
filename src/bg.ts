import { type Fetch, sleep } from "./http.ts";
import { normalize } from "./settings.ts";
import { Dok } from "./sites/dok.ts";
import { amasserBase, Kfc } from "./sites/kfc.ts";
import { Mv, mvBase } from "./sites/mv.ts";
import { Tco } from "./sites/tco.ts";
import { type KV, Store } from "./store.ts";
import { Engine, pace } from "./sync.ts";
import { type Account, type Request, type State, type SyncReason, view } from "./types.ts";

const icons = [0, 30, 60, 90, 120, 150, 180, 210, 240, 270, 300, 330].map(
  (d) => `icons/amasser-128-${d}.png`,
);
let spin: ReturnType<typeof setInterval> | null = null;

/** SpinIcon turns the toolbar icon while a sync runs. */
const spinIcon = (on: boolean): void => {
  if (on && spin === null) {
    let i = 0;
    spin = setInterval(() => {
      i = (i + 1) % icons.length;
      void chrome.action.setIcon({ path: icons[i] ?? "icons/amasser-128.png" });
    }, 500);
  } else if (!on && spin !== null) {
    clearInterval(spin);
    spin = null;
    void chrome.action.setIcon({ path: "icons/amasser-128-0.png" });
  }
};

const store = new Store(chrome.storage.local as unknown as KV);
const f: Fetch = (url, init) => fetch(url, init);
const kfc = new Kfc(f);
const dok = new Dok(f);
const tco = new Tco(f);

const engine = new Engine({
  store,
  mv: new Mv(f),
  dok,
  tco,
  kfc,
  mvToken: async () => {
    try {
      return (await chrome.cookies.get({ url: mvBase, name: "auth" }))?.value ?? null;
    } catch {
      return null;
    }
  },
  now: Date.now,
  sleep,
  log: (msg) => console.debug(`KFA: ${msg}`),
  notify: (status) => {
    chrome.runtime.sendMessage({ type: "STATUS", status }).catch(() => {});
    spinIcon(status.state === "running");
  },
});

/** The Master Vault page load starts at most one sync in this time. */
const autoEveryMs = 30 * 60_000;

const updateAlarm = async (): Promise<void> => {
  if ((await store.settings()).auto) {
    await chrome.alarms.create("DAILY_SYNC", { periodInMinutes: 24 * 60 });
  } else {
    await chrome.alarms.clear("DAILY_SYNC");
  }
};

/**
 * SignedIn keeps the account of a sign-in. A new or renewed account during
 * a sync gets a sync after it, because the sync read the accounts at its
 * start.
 */
const signedIn = async (a: Account): Promise<void> => {
  const old = (await store.accounts(a.site)).find((x) => x.id === a.id);
  await store.putAccount(a);
  await store.adoptLegacy(a.site, a.id);
  if ((old === undefined || old.signedOut) && engine.busy()) {
    engine.again("signin");
  }
};

const authDok = async (token: string): Promise<void> => {
  const u = await dok.whoami(token);
  await signedIn({
    site: "dok",
    id: u.id,
    username: u.username,
    token,
    signedOut: false,
    seen: Date.now(),
  });
};

const authTco = async (token: string): Promise<void> => {
  const u = await tco.access(token);
  await signedIn({
    site: "tco",
    id: u.id,
    username: u.username,
    token,
    signedOut: false,
    seen: Date.now(),
  });
};

/**
 * Init moves the storage of Amasser 1, and ends a running status that a
 * stopped service worker left.
 */
const init = async (): Promise<void> => {
  const tokens = await store.migrate(await chrome.storage.sync.get(null));
  if (tokens.dok !== undefined) {
    await authDok(tokens.dok).catch(() => {});
  }
  if (tokens.tco !== undefined) {
    await authTco(tokens.tco).catch(() => {});
  }
  const s = await store.status();
  if (s.state === "running" && !engine.busy() && Date.now() - s.heartbeat > pace.stale) {
    await store.setStatus({ state: "idle", stage: "", error: "The sync stopped. Start it again." });
  }
  await updateAlarm();
};

const ready = init();

const state = async (): Promise<State> => ({
  version: chrome.runtime.getManifest().version,
  settings: await store.settings(),
  accounts: (await store.accounts()).map(view),
  status: await store.status(),
});

const start = async (reason: SyncReason): Promise<boolean> => {
  const settings = await store.settings();
  if ((reason === "scan" || reason === "mv-page") && !settings.auto) {
    return false;
  }
  if (reason === "mv-page") {
    const last = (await store.meta<number>("auto")) ?? 0;
    if (Date.now() - last < autoEveryMs) {
      return false;
    }
    await store.setMeta("auto", Date.now());
  }
  return engine.start(reason);
};

const host = (url: string | undefined): string => {
  try {
    return url === undefined ? "" : new URL(url).hostname;
  } catch {
    return "";
  }
};

/**
 * Allowed checks a request against its sender. The popup can send all of
 * them. A content script can send only the requests of its site: the
 * settings page on amasser.keyforge.cards, the sign-in of DoK and TCO, and
 * the sync start of a Master Vault page.
 */
const allowed = (r: Request, sender: chrome.runtime.MessageSender): boolean => {
  if (sender.id !== chrome.runtime.id) {
    return false;
  }
  if (sender.tab === undefined) {
    return true;
  }
  const h = host(sender.url);
  switch (r.type) {
    case "AUTH_DOK":
      return h === "decksofkeyforge.com" || h === "www.decksofkeyforge.com";
    case "AUTH_TCO":
      return h === "thecrucible.online" || h.endsWith(".thecrucible.online");
    case "SYNC_START":
      return (
        h === new URL(amasserBase).hostname ||
        (h.endsWith("keyforgegame.com") && (r.reason === "scan" || r.reason === "mv-page"))
      );
    default:
      return h === new URL(amasserBase).hostname;
  }
};

const handle = async (r: Request): Promise<unknown> => {
  await ready;
  switch (r.type) {
    case "GET_STATE":
      return state();
    case "SET_SETTINGS": {
      await store.setSettings({ ...normalize(r.settings), updatedAt: Date.now() });
      await updateAlarm();
      if (!engine.busy()) {
        await engine.settingsSync().catch(() => {});
      }
      return state();
    }
    case "SYNC_START":
      return { started: await start(r.reason) };
    case "SYNC_CANCEL":
      engine.cancel();
      return { cancelled: true };
    case "REMOVE_ACCOUNT": {
      if (r.site === "kfc") {
        const a = (await store.accounts("kfc")).find((x) => x.id === r.id);
        if (a !== undefined) {
          // A failed revoke still forgets the token. The account page can end the session.
          await kfc.revoke(a.token).catch(() => {});
        }
      }
      await store.removeAccount(r.site, r.id);
      return state();
    }
    case "CONNECT_KFC": {
      const u = await kfc.connect(r.token);
      for (const a of await store.accounts("kfc")) {
        if (a.id !== u.id || a.token !== r.token) {
          await kfc.revoke(a.token).catch(() => {});
        }
        if (a.id !== u.id) {
          await store.removeAccount("kfc", a.id);
        }
      }
      await store.putAccount({
        site: "kfc",
        id: u.id,
        username: u.username || u.name,
        token: r.token,
        signedOut: false,
        seen: Date.now(),
      });
      await engine.settingsSync().catch(() => {});
      return state();
    }
    case "AUTH_DOK":
      await authDok(r.token);
      return { ok: true };
    case "AUTH_TCO":
      await authTco(r.token);
      return { ok: true };
  }
};

chrome.runtime.onMessage.addListener((r: Request, sender, respond) => {
  if (!allowed(r, sender)) {
    respond({ error: "not allowed" });
    return false;
  }
  handle(r).then(respond, (e: unknown) =>
    respond({ error: e instanceof Error ? e.message : String(e) }),
  );
  return true;
});

chrome.alarms.onAlarm.addListener((alarm) => {
  if (alarm.name === "DAILY_SYNC") {
    void ready.then(() => engine.start("alarm"));
  }
});

chrome.runtime.onInstalled.addListener(() => {
  void ready;
});
