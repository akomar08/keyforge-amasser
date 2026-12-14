import { dokBase } from "./sites/dok.ts";
import { amasserBase } from "./sites/kfc.ts";
import { mvBase } from "./sites/mv.ts";
import { tcoBase } from "./sites/tco.ts";
import {
  type AccountView,
  accountKey,
  type Request,
  type Settings,
  type Site,
  type State,
  type Status,
  type Target,
} from "./types.ts";

const quotes = [
  "“Always clear your search history.” -Dr. Escotera",
  "“As far as oblivions go, it's in my bottom three.” -Dr. Escotera",
  "“Do you want imps? This is how you get imps.”",
  "“Enjoy your survival bonus of an extra quarter portion.”",
  "“History repeats itself.” -Human Proverb",
  "“I told you to stay off the furniture!”",
  "“I've explored thousands of possible futures. Somehow they all end up here.” -Qincan, Alliance outcast",
  "“If you had seen what I have seen, you'd be mad too.” -the Mad Prophet Gizelhart",
  "“Ingram, put that down! We're surrounded!” -Lieutenant Khrkhar",
  "“Was that you, or the cave?” -Captain Val Jericho",
  "“We can learn so much from our animal friends.”",
  "“You! Æmber lover. You're next.”",
  "Abolish ICE, defund police",
  "Abortion access is a community responsibility",
  "ACAB",
  "Black lives matter",
  "Chinga la migra",
  "Free Palestine",
  "Trans rights are human rights",
];

const syncText = "Syncing... ";

const signIn: Record<Site, string> = {
  mv: `${mvBase}/my-decks`,
  dok: dokBase,
  tco: tcoBase,
  kfc: `${amasserBase}/settings`,
};

const send = <T>(r: Request): Promise<T> => chrome.runtime.sendMessage(r) as Promise<T>;

const el = <T extends HTMLElement>(id: string): T => document.getElementById(id) as T;

let state: State | null = null;

/** Turning is true while a sync runs: the gradients spin. */
let turning = false;

/** Spin is the turn of the sync in degrees per second. */
const spinSpeed = 120;

const still = window.matchMedia("(prefers-reduced-motion: reduce)").matches;

/** The mouse angle follows the pointer around the middle of the popup, with easing. */
const mouse = { target: 0, now: 0 };
let spun = 0;
let lastFrame = 0;

/**
 * Turn moves the two gradients each frame: the page with the mouse and the
 * spin, and the panel the other way.
 */
const turn = (t: number): void => {
  const dt = lastFrame === 0 ? 0 : Math.min(t - lastFrame, 100) / 1000;
  lastFrame = t;
  if (turning && !still) {
    spun = (spun + spinSpeed * dt) % 360;
  }
  // Ease along the shorter way round, so the angle never jumps at 180.
  const gap = ((mouse.target - mouse.now + 540) % 360) - 180;
  mouse.now += gap * Math.min(1, dt * 6);
  const a = mouse.now + spun;
  document.body.style.setProperty("--gradient-angle-body", `${a}deg`);
  document.querySelector("main")?.style.setProperty("--gradient-angle-main", `${222 - a}deg`);
  requestAnimationFrame(turn);
};
let frame = 0;
let spin: ReturnType<typeof setInterval> | null = null;

const link = (site: Site, text: string): HTMLAnchorElement => {
  const a = document.createElement("a");
  a.href = signIn[site];
  a.target = "_blank";
  a.rel = "noopener";
  a.textContent = text;
  return a;
};

/** Name is an account name with its deck count, or a link to sign in again. */
const name = (a: AccountView): HTMLElement | string => {
  const count = a.synced === undefined ? "" : ` (${a.synced.toLocaleString()})`;
  return a.signedOut ? link(a.site, `${a.username} (sign in again)`) : `${a.username}${count}`;
};

/** Save sends changed settings to the service worker and shows the answer. */
const save = (change: (s: Settings) => void): void => {
  if (state === null) {
    return;
  }
  const s = structuredClone(state.settings);
  change(s);
  void send<State>({ type: "SET_SETTINGS", settings: s }).then((st) => {
    state = st;
    render();
  });
};

/** AccountRow is the switch of one account of a target site. */
const accountRow = (t: Target, a: AccountView, running: boolean): HTMLLabelElement => {
  const key = accountKey(a);
  const row = document.createElement("label");
  row.className = "toggle";
  const box = document.createElement("input");
  box.type = "checkbox";
  box.checked = state?.settings.off.includes(key) !== true;
  box.disabled = running || state?.settings.targets[t] !== true;
  box.addEventListener("change", () =>
    save((s) => {
      s.off = s.off.filter((k) => k !== key);
      if (!box.checked) {
        s.off.push(key);
      }
    }),
  );
  const slider = document.createElement("span");
  slider.className = "toggle-slider";
  const label = document.createElement("span");
  label.className = "toggle-label";
  label.append(name(a));
  row.append(box, slider, label);
  return row;
};

/**
 * Users shows the accounts of a site: a sign-in link if it has none, the
 * name after the site if it has one, and a switch on its own line for each
 * account if it has more.
 */
const users = (site: Site): void => {
  const box = el<HTMLSpanElement>(`${site}-username`);
  box.replaceChildren();
  box.style.display = "inline";
  const list = site === "mv" ? null : el<HTMLDivElement>(`${site}-accounts`);
  list?.replaceChildren();
  const accounts = state?.accounts.filter((a) => a.site === site) ?? [];
  if (accounts.length === 0) {
    box.append(": ", link(site, "Login"));
    return;
  }
  if (site === "mv" || list === null || accounts.length === 1) {
    box.append(": ");
    accounts.forEach((a, i) => {
      if (i > 0) {
        box.append(", ");
      }
      box.append(name(a));
    });
    return;
  }
  const running = state?.status.state === "running";
  for (const a of accounts) {
    list.append(accountRow(site, a, running));
  }
};

/** Target turns a site on or off. On, every account of the site syncs again. */
const target = (s: Settings, t: Target, on: boolean): void => {
  s.targets[t] = on;
  if (on) {
    s.off = s.off.filter((k) => !k.startsWith(`${t}:`));
  }
};

const toggles: [string, (s: Settings) => boolean, (s: Settings, v: boolean) => void][] = [
  ["sync-dok-toggle", (s) => s.targets.dok, (s, v) => target(s, "dok", v)],
  ["sync-tco-toggle", (s) => s.targets.tco, (s, v) => target(s, "tco", v)],
  ["sync-kfc-toggle", (s) => s.targets.kfc, (s, v) => target(s, "kfc", v)],
  ["sync-auto-toggle", (s) => s.auto, (s, v) => (s.auto = v)],
  ["link-dok-toggle", (s) => s.links.dok, (s, v) => (s.links.dok = v)],
];

const showStatus = (s: Status): void => {
  const running = s.state === "running";
  el<HTMLSpanElement>("deck-count").textContent = s.decks.toLocaleString();
  for (const [id] of toggles) {
    el<HTMLInputElement>(id).disabled = running;
  }
  const sync = el<HTMLButtonElement>("sync-decks");
  const clear = el<HTMLButtonElement>("clear-data");
  sync.disabled = running;
  clear.textContent = running ? "Cancel Sync" : "Clear Data";
  turning = running;
  const line = running ? s.stage : s.error;
  el<HTMLParagraphElement>("status").textContent = line;
  if (running && spin === null) {
    spin = setInterval(() => {
      frame = (frame + 1) % syncText.length;
      sync.textContent = syncText.slice(frame) + syncText.slice(0, frame);
    }, 500);
  } else if (!running && spin !== null) {
    clearInterval(spin);
    spin = null;
    sync.textContent = "Sync Decks";
  }
};

const render = (): void => {
  if (state === null) {
    return;
  }
  for (const [id, get] of toggles) {
    el<HTMLInputElement>(id).checked = get(state.settings);
  }
  for (const site of ["mv", "dok", "tco", "kfc"] as const) {
    users(site);
  }
  showStatus(state.status);
};

const load = async (): Promise<void> => {
  state = await send<State>({ type: "GET_STATE" });
  render();
};

const setup = (): void => {
  el<HTMLLabelElement>("quote").textContent =
    quotes[Math.floor(Math.random() * quotes.length)] ?? "";
  for (const [id, , set] of toggles) {
    el<HTMLInputElement>(id).addEventListener("change", (e) => {
      save((s) => set(s, (e.target as HTMLInputElement).checked));
    });
  }
  el<HTMLButtonElement>("sync-decks").addEventListener("click", () => {
    void send({ type: "SYNC_START", reason: "button" }).then(load);
  });
  el<HTMLButtonElement>("clear-data").addEventListener("click", () => {
    if (state?.status.state === "running") {
      void send({ type: "SYNC_CANCEL" });
      return;
    }
    if (
      window.confirm("Clear the decks that Amasser has synced? The sign-ins and settings stay.")
    ) {
      void chrome.storage.local.get(null).then(async (all) => {
        await chrome.storage.local.remove(
          Object.keys(all).filter((k) => /^(decks|gone|done|ids|meta)\./.test(k)),
        );
        await load();
      });
    }
  });
  // During a sync, the counts of the sites change: read them again at most
  // once a second.
  let reread = 0;
  chrome.runtime.onMessage.addListener((m: { type: string; status?: Status }) => {
    if (m.type === "STATUS" && m.status !== undefined && state !== null) {
      state.status = m.status;
      if (m.status.state === "idle") {
        void load();
      } else {
        showStatus(m.status);
        if (Date.now() - reread > 1_000) {
          reread = Date.now();
          void load();
        }
      }
    }
  });
  document.addEventListener("mousemove", (e: MouseEvent) => {
    const x = e.clientX - window.innerWidth / 2;
    const y = e.clientY - window.innerHeight / 2;
    mouse.target = (Math.atan2(y, x) * 180) / Math.PI;
  });
  requestAnimationFrame(turn);
};

document.addEventListener("DOMContentLoaded", () => {
  setup();
  void load();
});
