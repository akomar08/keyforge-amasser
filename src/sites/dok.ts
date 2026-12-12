import { arr, call, type Fetch, HttpError, obj, str } from "../http.ts";

export const dokBase = "https://decksofkeyforge.com";
const pageSize = 1000;

/** The result of a deck import on Decks of KeyForge. */
export type DokImport = "ok" | "retry" | "not found" | "server error";

/** A deck of the DoK library: the Master Vault ID and the DoK ID. */
export interface DokDeck {
  keyforgeId: string;
  id: string;
}

export interface DokNote {
  dokId: string;
  notes: string;
}

/**
 * Dok calls the Decks of KeyForge API. The routes are from the DoK source
 * (github.com/Novalaina/decks-of-keyforge).
 */
export class Dok {
  private readonly f: Fetch;

  constructor(f: Fetch) {
    this.f = f;
  }

  private init(token: string, method: string, signal?: AbortSignal, body?: unknown): RequestInit {
    return {
      method,
      credentials: "include",
      headers: {
        accept: "application/json",
        "accept-language": "en-US",
        authorization: token,
        "content-type": "application/json",
        timezone: "0",
      },
      body: body === undefined ? null : JSON.stringify(body),
      signal: signal ?? null,
    };
  }

  async whoami(token: string, signal?: AbortSignal): Promise<{ id: string; username: string }> {
    const r = obj(
      await call(this.f, `${dokBase}/api/users/secured/your-user`, this.init(token, "GET", signal)),
    );
    const username = str(r["username"]);
    return { id: str(r["id"]) || username, username };
  }

  /** Library returns the decks that the user owns on DoK. */
  async library(token: string, username: string, signal?: AbortSignal): Promise<DokDeck[]> {
    const out: DokDeck[] = [];
    for (let page = 0; ; page++) {
      const r = obj(
        await call(
          this.f,
          `${dokBase}/api/decks/filter`,
          this.init(token, "POST", signal, {
            page,
            pageSize,
            sort: "ADDED_DATE",
            sortDirection: "DESC",
            owner: username,
          }),
        ),
      );
      const decks = arr(r["decks"]).map((d) => {
        const o = obj(d);
        return { keyforgeId: str(o["keyforgeId"]), id: str(o["id"]) };
      });
      out.push(...decks.filter((d) => d.keyforgeId !== ""));
      if (decks.length < pageSize) {
        return out;
      }
    }
  }

  /** Import adds a Master Vault deck to DoK and marks it owned. */
  async import(token: string, deckId: string, signal?: AbortSignal): Promise<DokImport> {
    try {
      await call(
        this.f,
        `${dokBase}/api/decks/${encodeURIComponent(deckId)}/import-and-add`,
        this.init(token, "POST", signal),
      );
      return "ok";
    } catch (e) {
      if (!(e instanceof HttpError) || e.name === "AuthError") {
        throw e;
      }
      const msg = str(obj(e.body)["message"]);
      if (e.status === 417 && msg.startsWith("No deck found with Master Vault Deck Id")) {
        return "not found";
      }
      if (e.status === 417 && msg.startsWith("DoK limits requests to Master Vault")) {
        return "retry";
      }
      if (e.status === 500) {
        return "server error";
      }
      throw e;
    }
  }

  /** Unown marks a deck as not owned, by its DoK ID. */
  async unown(token: string, dokId: string, signal?: AbortSignal): Promise<void> {
    await call(
      this.f,
      `${dokBase}/api/userdeck/secured/${encodeURIComponent(dokId)}/unowned`,
      this.init(token, "POST", signal),
    );
  }

  /** Notes returns the deck notes of the user, by DoK deck ID. DoK keeps no edit time. */
  async notes(token: string, signal?: AbortSignal): Promise<DokNote[]> {
    const r = await call(
      this.f,
      `${dokBase}/api/userdeck/secured/notes`,
      this.init(token, "GET", signal),
    );
    return arr(r).map((n) => {
      const o = obj(n);
      return { dokId: str(o["deckId"]), notes: str(o["notes"]) };
    });
  }

  /** Tags returns the tags of the user by DoK tag ID. DoK tags need a DoK Patreon tier. */
  async tags(token: string, signal?: AbortSignal): Promise<Record<string, string>> {
    const r = await call(
      this.f,
      `${dokBase}/api/tags/secured/my-tags`,
      this.init(token, "GET", signal),
    );
    const out: Record<string, string> = {};
    for (const t of arr(r)) {
      const o = obj(t);
      if (o["archived"] !== true) {
        out[str(o["id"])] = str(o["name"]);
      }
    }
    return out;
  }

  /** DeckTags returns the DoK tag IDs of each DoK deck ID. */
  async deckTags(token: string, signal?: AbortSignal): Promise<Record<string, string[]>> {
    const r = await call(
      this.f,
      `${dokBase}/api/tags/secured/my-deck-tags`,
      this.init(token, "GET", signal),
    );
    const out: Record<string, string[]> = {};
    for (const t of arr(r)) {
      const o = obj(t);
      const deck = str(o["deckId"]);
      (out[deck] ??= []).push(str(o["tagId"]));
    }
    return out;
  }

  /** CreateTag makes a private tag and returns its DoK tag ID. */
  async createTag(token: string, name: string, signal?: AbortSignal): Promise<string> {
    const r = obj(
      await call(
        this.f,
        `${dokBase}/api/tags/secured`,
        this.init(token, "POST", signal, { name, public: "PRIVATE" }),
      ),
    );
    return str(r["id"]);
  }

  async tagDeck(
    token: string,
    tagId: string,
    dokId: string,
    add: boolean,
    signal?: AbortSignal,
  ): Promise<void> {
    const url = `${dokBase}/api/tags/secured/tag/${encodeURIComponent(tagId)}/deck/${encodeURIComponent(dokId)}`;
    await call(this.f, url, this.init(token, add ? "POST" : "DELETE", signal));
  }

  async setNotes(token: string, dokId: string, notes: string, signal?: AbortSignal): Promise<void> {
    await call(
      this.f,
      `${dokBase}/api/userdeck/secured/${encodeURIComponent(dokId)}/notes`,
      this.init(token, "POST", signal, { notes }),
    );
  }
}
