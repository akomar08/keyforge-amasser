import type { LogFields } from "./log.ts";
import { redact } from "./redact.ts";
import { defaults, fromV1, normalize } from "./settings.ts";
import type { Account, LogEntry, Settings, Site, Status, Target } from "./types.ts";

/** KV is the part of chrome.storage.StorageArea that the store uses. */
export interface KV {
  get(keys?: string | string[] | null): Promise<Record<string, unknown>>;
  set(items: Record<string, unknown>): Promise<void>;
  remove(keys: string | string[]): Promise<void>;
}

/** The account ID of the decks that Amasser 1 kept before it knew accounts. */
export const legacy = "_legacy";

export const idleStatus = (): Status => ({
  state: "idle",
  stage: "",
  started: 0,
  heartbeat: 0,
  finished: 0,
  error: "",
  decks: 0,
  account: "",
});

const strings = (v: unknown): string[] =>
  Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : [];

const record = <T>(v: unknown): Record<string, T> =>
  v !== null && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, T>) : {};

/**
 * Store keeps the state of Amasser in chrome.storage.local:
 *
 *   - settings, accounts and status
 *   - decks.mv.<account>: the deck IDs of a Master Vault account
 *   - gone.mv.<account>: the deck IDs that left a Master Vault account
 *   - done.<target>.<account>: deck ID to import result on a target account
 *   - ids.<target>.<account>: deck ID to the ID of the deck on the target
 *   - meta.<name>: small values, such as the last transfer seen
 */
export class Store {
  private readonly kv: KV;
  /** The last account write: each write waits for it, so none is lost. */
  private accountWrite: Promise<unknown> = Promise.resolve();
  /** The last log write, for the same reason. */
  private logWrite: Promise<unknown> = Promise.resolve();

  constructor(kv: KV) {
    this.kv = kv;
  }

  async settings(): Promise<Settings> {
    const { settings } = await this.kv.get("settings");
    return settings === undefined ? defaults() : normalize(settings);
  }

  async setSettings(s: Settings): Promise<void> {
    await this.kv.set({ settings: normalize(s) });
  }

  async accounts(site?: Site): Promise<Account[]> {
    const { accounts } = await this.kv.get("accounts");
    const all = Array.isArray(accounts) ? (accounts as Account[]) : [];
    return site === undefined ? all : all.filter((a) => a.site === site);
  }

  /**
   * Accounts change one at a time. A sign-in during a sync would else read
   * the list at the same time as the sync and lose one of the two writes.
   */
  private editAccounts<T>(f: () => Promise<T>): Promise<T> {
    const run = this.accountWrite.then(f, f);
    this.accountWrite = run.catch(() => {});
    return run;
  }

  /** PutAccount adds or replaces the account with the same site and ID. */
  putAccount(a: Account): Promise<void> {
    return this.editAccounts(async () => {
      const all = (await this.accounts()).filter((x) => !(x.site === a.site && x.id === a.id));
      all.push(a);
      await this.kv.set({ accounts: all });
    });
  }

  async removeAccount(site: Site, id: string): Promise<void> {
    await this.editAccounts(async () => {
      const all = (await this.accounts()).filter((x) => !(x.site === site && x.id === id));
      await this.kv.set({ accounts: all });
    });
    const keys =
      site === "mv"
        ? [`decks.mv.${id}`, `gone.mv.${id}`, `meta.transfer.${id}`]
        : [`done.${site}.${id}`, `ids.${site}.${id}`, `meta.library.${site}.${id}`];
    await this.kv.remove(keys);
  }

  /**
   * SignOut marks the account as signed out, if it still has the token that
   * failed. A new sign-in during the sync keeps its new token.
   */
  signOut(site: Site, id: string, token: string): Promise<void> {
    return this.editAccounts(async () => {
      const all = await this.accounts();
      const a = all.find((x) => x.site === site && x.id === id);
      if (a !== undefined && !a.signedOut && a.token === token) {
        a.signedOut = true;
        await this.kv.set({ accounts: all });
      }
    });
  }

  async status(): Promise<Status> {
    const { status } = await this.kv.get("status");
    return { ...idleStatus(), ...record<unknown>(status) } as Status;
  }

  async setStatus(p: Partial<Status>): Promise<Status> {
    const s = { ...(await this.status()), ...p };
    await this.kv.set({ status: s });
    return s;
  }

  async mvDecks(account: string): Promise<string[]> {
    const k = `decks.mv.${account}`;
    return strings((await this.kv.get(k))[k]);
  }

  async addMvDecks(account: string, ids: string[]): Promise<number> {
    const have = new Set(await this.mvDecks(account));
    const before = have.size;
    for (const id of ids) {
      have.add(id);
    }
    if (have.size !== before) {
      await this.kv.set({ [`decks.mv.${account}`]: [...have] });
    }
    return have.size - before;
  }

  /** SetMvDecks replaces the decks of an account and returns the IDs that left. */
  async setMvDecks(account: string, ids: string[]): Promise<string[]> {
    const now = new Set(ids);
    const left = (await this.mvDecks(account)).filter((id) => !now.has(id));
    await this.kv.set({ [`decks.mv.${account}`]: [...now] });
    if (left.length > 0) {
      await this.addGone(account, left);
    }
    return left;
  }

  async gone(account: string): Promise<string[]> {
    const k = `gone.mv.${account}`;
    return strings((await this.kv.get(k))[k]);
  }

  /** AddGone records decks that left a Master Vault account. */
  async addGone(account: string, ids: string[]): Promise<void> {
    const gone = new Set(await this.gone(account));
    for (const id of ids) {
      gone.add(id);
    }
    const have = (await this.mvDecks(account)).filter((id) => !gone.has(id));
    await this.kv.set({ [`gone.mv.${account}`]: [...gone], [`decks.mv.${account}`]: have });
  }

  async done(target: Target, account: string): Promise<Record<string, string>> {
    const k = `done.${target}.${account}`;
    return record<string>((await this.kv.get(k))[k]);
  }

  async markDone(target: Target, account: string, results: Record<string, string>): Promise<void> {
    const done = { ...(await this.done(target, account)), ...results };
    await this.kv.set({ [`done.${target}.${account}`]: done });
  }

  async unmarkDone(target: Target, account: string, ids: string[]): Promise<void> {
    const done = await this.done(target, account);
    for (const id of ids) {
      delete done[id];
    }
    await this.kv.set({ [`done.${target}.${account}`]: done });
  }

  async siteIds(target: Target, account: string): Promise<Record<string, string>> {
    const k = `ids.${target}.${account}`;
    return record<string>((await this.kv.get(k))[k]);
  }

  async addSiteIds(target: Target, account: string, ids: Record<string, string>): Promise<void> {
    const all = { ...(await this.siteIds(target, account)), ...ids };
    await this.kv.set({ [`ids.${target}.${account}`]: all });
  }

  /** Log returns the sync log, the newest line first. */
  async log(): Promise<LogEntry[]> {
    const v = (await this.kv.get("log"))["log"];
    return Array.isArray(v) ? (v as LogEntry[]) : [];
  }

  /** AddLog keeps the errors of a sync, with their credentials taken out. */
  addLog(at: number, errors: (LogFields & { text: string })[]): Promise<void> {
    return this.append(errors.map((e) => ({ ...e, at, level: "error", error: true })));
  }

  /** Note keeps one line of what a sync does, with its credentials taken out. */
  note(at: number, text: string, fields: LogFields = {}): Promise<void> {
    return this.append([{ level: "info", ...fields, at, text }]);
  }

  /** Append keeps the newest 500 lines of the log. */
  private append(entries: LogEntry[]): Promise<void> {
    if (entries.length === 0) {
      return Promise.resolve();
    }
    const fresh = entries
      .map((e) => ({
        ...e,
        text: redact(e.text),
        ...(e.route === undefined ? {} : { route: redact(e.route) }),
      }))
      .reverse();
    const write = this.logWrite.then(async () => {
      await this.kv.set({ log: [...fresh, ...(await this.log())].slice(0, 500) });
    });
    this.logWrite = write.catch(() => {});
    return write;
  }

  /** Clear removes all the data of Amasser: accounts, settings and sync records. */
  async clear(): Promise<void> {
    await this.kv.remove(Object.keys(await this.kv.get(null)));
  }

  async clearLog(): Promise<void> {
    await this.kv.remove("log");
  }

  async meta<T>(name: string): Promise<T | undefined> {
    const k = `meta.${name}`;
    return (await this.kv.get(k))[k] as T | undefined;
  }

  async setMeta(name: string, value: unknown): Promise<void> {
    await this.kv.set({ [`meta.${name}`]: value });
  }

  async removeMeta(name: string): Promise<void> {
    await this.kv.remove(`meta.${name}`);
  }

  /**
   * AdoptLegacy gives the decks that Amasser 1 kept to the first account of
   * the site, if that account has none yet.
   */
  async adoptLegacy(site: Site, id: string): Promise<void> {
    if (id === legacy) {
      return;
    }
    if (site === "mv") {
      const old = await this.mvDecks(legacy);
      if (old.length > 0 && (await this.mvDecks(id)).length === 0) {
        await this.kv.set({ [`decks.mv.${id}`]: old });
        await this.kv.remove(`decks.mv.${legacy}`);
      }
      return;
    }
    const old = await this.done(site, legacy);
    if (Object.keys(old).length > 0 && Object.keys(await this.done(site, id)).length === 0) {
      await this.kv.set({ [`done.${site}.${id}`]: old });
      await this.kv.remove(`done.${site}.${legacy}`);
    }
  }

  /**
   * Migrate moves the storage of Amasser 1 (zmv.<id>, zdok.<id>, ztco.<id>,
   * authDok, authTco and the chrome.storage.sync settings) to this layout.
   * It returns the old DoK and TCO tokens, which need a sign-in check.
   */
  async migrate(syncArea: Record<string, unknown>): Promise<{ dok?: string; tco?: string }> {
    const all = await this.kv.get(null);
    if (all["settings"] !== undefined) {
      return {};
    }
    const mv: string[] = [];
    const dok: Record<string, string> = {};
    const tco: Record<string, string> = {};
    const old: string[] = [];
    for (const [k, v] of Object.entries(all)) {
      const res = v === true ? "ok" : String(v);
      if (k.startsWith("zmv.")) {
        mv.push(k.slice(4));
      } else if (k.startsWith("zdok.")) {
        dok[k.slice(5)] = res;
      } else if (k.startsWith("ztco.")) {
        tco[k.slice(5)] = res;
      } else {
        continue;
      }
      old.push(k);
    }
    const tokens: { dok?: string; tco?: string } = {};
    if (typeof all["authDok"] === "string") {
      tokens.dok = all["authDok"];
    }
    if (typeof all["authTco"] === "string") {
      tokens.tco = all["authTco"];
    }
    await this.kv.set({
      // A person who used Amasser 1 keeps how it worked, even with no setting
      // changed. Only a new install gets the defaults of Amasser 2.
      settings:
        Object.keys(syncArea).length > 0 ||
        old.length > 0 ||
        tokens.dok !== undefined ||
        tokens.tco !== undefined
          ? fromV1(syncArea)
          : defaults(),
      [`decks.mv.${legacy}`]: mv,
      [`done.dok.${legacy}`]: dok,
      [`done.tco.${legacy}`]: tco,
    });
    await this.kv.remove([
      ...old,
      "authDok",
      "authTco",
      "backoffTco",
      "libraryDok",
      "libraryTco",
      "syncingDok",
      "syncingMv",
      "syncingTco",
    ]);
    return tokens;
  }
}
