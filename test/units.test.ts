import { describe, expect, it } from "vite-plus/test";

import { sleep } from "../src/http.ts";
import { mergeNote, mergeTags } from "../src/merge.ts";
import { defaults, fromV1, newer, normalize, sources } from "../src/settings.ts";
import { legacy, Store } from "../src/store.ts";
import { kfcTag } from "../src/sync.ts";
import { MemoryKV } from "./fakes.ts";

describe("settings", () => {
  it("fills the gaps with defaults", () => {
    const s = normalize({
      targets: { tco: true },
      notes: { winner: "dok" },
      mapping: { "kfc:1": ["u1", 5] },
    });
    expect(s.targets).toEqual({ dok: true, tco: true, kfc: false });
    expect(s.notes).toEqual({ sync: false, winner: "dok" });
    expect(s.mapping).toEqual({ "kfc:1": ["u1"] });
    expect(s.remove).toEqual({ dok: false, tco: false, kfc: false });
  });

  it("reads the settings of Amasser 1", () => {
    const s = fromV1({ linkDok: true, syncAuto: true, syncDok: false, syncTco: true });
    expect([s.links.dok, s.auto, s.targets.dok, s.targets.tco]).toEqual([true, true, false, true]);
  });

  it("keeps the later change", () => {
    const a = { ...defaults(), updatedAt: 5 };
    const b = { ...defaults(), updatedAt: 6 };
    expect(newer(a, b)).toBe(b);
    expect(newer(b, a)).toBe(b);
  });

  it("maps all Master Vault accounts to a target without an entry", () => {
    const s = defaults();
    expect(sources(s, "dok:1", ["u1", "u2"])).toEqual(["u1", "u2"]);
    s.mapping["dok:1"] = ["u2"];
    expect(sources(s, "dok:1", ["u1", "u2"])).toEqual(["u2"]);
  });
});

describe("merge", () => {
  it("takes the side that changed, and the winner if both did", () => {
    expect(mergeNote("a", "a", "b", "dok")).toBe("b");
    expect(mergeNote("a", "c", "a", "kfc")).toBe("c");
    expect(mergeNote("a", "c", "b", "kfc")).toBe("b");
    expect(mergeNote("a", "c", "b", "dok")).toBe("c");
    expect(mergeNote("", "x", "x", "dok")).toBe("x");
  });

  it("merges tags as a union with removals", () => {
    expect(mergeTags(["a", "b"], ["a", "b", "c"], ["b", "d"])).toEqual(["b", "c", "d"]);
    expect(mergeTags([], ["a"], ["b"])).toEqual(["a", "b"]);
  });

  it("makes keyforge.cards tags from DoK tag names", () => {
    expect(kfcTag("Box 3 / Shelf!")).toBe("box-3-shelf");
    expect(kfcTag("???")).toBe("");
  });
});

describe("store", () => {
  it("moves the storage of Amasser 1", async () => {
    const kv = new MemoryKV();
    await kv.set({
      "zmv.a": true,
      "zdok.a": "import error",
      "ztco.b": true,
      authDok: "d",
      syncingMv: 1,
    });
    const s = new Store(kv);
    expect(await s.migrate({ syncTco: true })).toEqual({ dok: "d" });
    expect(await s.mvDecks(legacy)).toEqual(["a"]);
    expect(await s.done("dok", legacy)).toEqual({ a: "import error" });
    expect((await s.settings()).targets.tco).toBe(true);
    expect(kv.data["zmv.a"]).toBeUndefined();
    expect(kv.data["syncingMv"]).toBeUndefined();
    expect(await s.migrate({})).toEqual({});
  });

  it("records gone decks", async () => {
    const s = new Store(new MemoryKV());
    await s.addMvDecks("u", ["a", "b", "c"]);
    expect(await s.setMvDecks("u", ["a", "d"])).toEqual(["b", "c"]);
    expect(await s.gone("u")).toEqual(["b", "c"]);
  });

  it("removes an account and its data", async () => {
    const s = new Store(new MemoryKV());
    await s.putAccount({
      site: "dok",
      id: "1",
      username: "a",
      token: "t",
      signedOut: false,
      seen: 0,
    });
    await s.markDone("dok", "1", { x: "ok" });
    await s.removeAccount("dok", "1");
    expect(await s.accounts()).toEqual([]);
    expect(await s.done("dok", "1")).toEqual({});
  });
});

describe("sleep", () => {
  it("stops on abort", async () => {
    const c = new AbortController();
    const p = sleep(10_000, c.signal);
    c.abort(new Error("stop"));
    await expect(p).rejects.toThrow("stop");
  });
});
