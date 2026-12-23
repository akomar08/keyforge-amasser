import { arr, call, type Fetch, obj, str } from "../http.ts";

export const mvBase = "https://www.keyforgegame.com";
export const mvPageSize = 25;

export interface MvUser {
  id: string;
  username: string;
}

/** A deck transfer from the Master Vault deck transfers page. */
export interface Transfer {
  id: string;
  status: string;
  date: string;
  deckId: string;
  from: string;
  to: string;
}

/** Mv calls the Master Vault API with the token of an account. */
export class Mv {
  private readonly f: Fetch;

  constructor(f: Fetch) {
    this.f = f;
  }

  private init(token: string, signal?: AbortSignal): RequestInit {
    return {
      credentials: "include",
      headers: { accept: "application/json", authorization: `Token ${token}` },
      signal: signal ?? null,
    };
  }

  async whoami(token: string, signal?: AbortSignal): Promise<MvUser> {
    const r = obj(
      obj(await call(this.f, `${mvBase}/api/users/self/`, this.init(token, signal)))["data"],
    );
    return { id: str(r["id"]), username: str(r["username"]) };
  }

  /** DecksPage returns a page of the decks of the user, newest first. */
  async decksPage(
    token: string,
    userId: string,
    page: number,
    signal?: AbortSignal,
  ): Promise<{ count: number; ids: string[]; accolades: Map<string, number> }> {
    const url =
      `${mvBase}/api/users/v2/${encodeURIComponent(userId)}/decks/` +
      `?page=${page}&page_size=${mvPageSize}&search=&ordering=-date`;
    const r = obj(await call(this.f, url, this.init(token, signal)));
    const ids: string[] = [];
    const accolades = new Map<string, number>();
    for (const d of arr(r["data"])) {
      const o = obj(d);
      const id = str(o["id"]);
      if (id === "") {
        continue;
      }
      ids.push(id);
      // Each deck links its accolades by link IDs, so only the count is sure.
      const n = arr(obj(o["_links"])["accolades"]).length;
      if (n > 0) {
        accolades.set(id, n);
      }
    }
    return { count: typeof r["count"] === "number" ? r["count"] : 0, ids, accolades };
  }

  /** Transfers returns a page of the deck transfers of the user, newest first. */
  async transfers(token: string, page: number, signal?: AbortSignal): Promise<Transfer[]> {
    const url = `${mvBase}/api/decks/transfers?status=&type=&ordering=-date&page_size=25&page=${page}`;
    const r = obj(await call(this.f, url, this.init(token, signal)));
    return arr(r["data"]).map((t) => {
      const o = obj(t);
      const deck = obj(o["deck"]);
      return {
        id: str(o["id"]),
        status: str(o["status"]).toLowerCase(),
        date: str(o["date"] ?? o["created"]),
        deckId: str(deck["id"] ?? o["deck_id"]),
        from: str(obj(o["from_user"])["username"]),
        to: str(obj(o["to_user"])["username"]),
      };
    });
  }
}
