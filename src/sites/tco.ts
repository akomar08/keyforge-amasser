import { arr, AuthError, call, type Fetch, obj, str } from "../http.ts";

export const tcoBase = "https://thecrucible.online";

/** The result of a deck import on The Crucible Online. */
export type TcoImport = "ok" | "exists" | "rate limit" | "import error" | "invalid id" | "unknown";

/** TcoPageSize is the largest page of the deck list that TCO serves. */
export const tcoPageSize = 50;

/** TcoTokenAge is how long Amasser uses an access token. TCO tokens last 5 minutes. */
export const tcoTokenAge = 4 * 60_000;

const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

/**
 * Tco calls The Crucible Online API. The routes are from the keyteki source
 * (github.com/keyteki/keyteki, server/api).
 */
export class Tco {
  private readonly f: Fetch;

  constructor(f: Fetch) {
    this.f = f;
  }

  private init(
    method: string,
    token: string | null,
    signal?: AbortSignal,
    body?: unknown,
  ): RequestInit {
    const headers: Record<string, string> = {
      accept: "application/json",
      "content-type": "application/json",
      "x-requested-with": "XMLHttpRequest",
    };
    if (token !== null) {
      headers["authorization"] = `Bearer ${token}`;
    }
    return {
      method,
      credentials: "include",
      headers,
      body: body === undefined ? null : JSON.stringify(body),
      signal: signal ?? null,
    };
  }

  /** Access trades the refresh token for an access token and the user. */
  async access(
    refresh: string,
    signal?: AbortSignal,
  ): Promise<{ token: string; id: string; username: string }> {
    let parsed: unknown = refresh;
    try {
      parsed = JSON.parse(refresh) as unknown;
    } catch {
      // The token is a plain string.
    }
    const url = `${tcoBase}/api/account/token`;
    const r = obj(await call(this.f, url, this.init("POST", null, signal, { token: parsed })));
    // TCO answers a refresh token that ended with a 200 and success false.
    if (r["success"] === false || str(r["token"]) === "") {
      throw new AuthError(401, url, r);
    }
    const user = obj(r["user"]);
    return { token: str(r["token"]), id: str(user["id"]), username: str(user["username"]) };
  }

  /**
   * Library returns the decks of the user: Master Vault ID to TCO ID, and the
   * count that TCO gives. TCO pages with an offset on a sort key that is not
   * unique, so a deck can move between two pages. The read sorts by the
   * oldest change first, so a deck that changes during the read goes to the
   * end. If the read finds fewer decks than the count, it reads again by name.
   */
  async library(
    token: string,
    signal?: AbortSignal,
  ): Promise<{ decks: Record<string, string>; total: number }> {
    const out: Record<string, string> = {};
    let total = 0;
    for (const sort of ["lastUpdated", "name"]) {
      total = await this.libraryPass(token, sort, out, signal);
      if (Object.keys(out).length >= total) {
        break;
      }
    }
    return { decks: out, total };
  }

  private async libraryPass(
    token: string,
    sort: string,
    out: Record<string, string>,
    signal?: AbortSignal,
  ): Promise<number> {
    let total = 0;
    for (let page = 1; page <= 1000; page++) {
      const q = new URLSearchParams({
        filter: "[]",
        page: String(page),
        pageSize: String(tcoPageSize),
        sort,
        sortDir: "asc",
      });
      const r = obj(
        await call(this.f, `${tcoBase}/api/decks?${q}`, this.init("GET", token, signal)),
      );
      const decks = arr(r["decks"]);
      for (const d of decks) {
        const o = obj(d);
        const id = str(o["uuid"]);
        if (id !== "") {
          out[id] = str(o["id"]);
        }
      }
      // TCO sends numDecks as a string since its 2026-12 update.
      total = Number(r["numDecks"]) || 0;
      if (decks.length === 0 || page * tcoPageSize >= total) {
        break;
      }
    }
    return total;
  }

  async import(
    token: string,
    deckId: string,
    signal?: AbortSignal,
  ): Promise<{ result: TcoImport; id: string; message: string }> {
    const r = obj(
      await call(
        this.f,
        `${tcoBase}/api/decks/`,
        this.init("POST", token, signal, { uuid: deckId }),
      ),
    );
    const msg = str(r["message"]);
    const id = str(obj(r["deck"])["id"]);
    if (r["success"] === true) {
      return { result: "ok", id, message: msg };
    }
    if (msg === "Deck already exists.") {
      return { result: "exists", id, message: msg };
    }
    if (
      msg.includes("Cannot read properties of undefined (reading 'house')") ||
      msg.includes("This deck is from a future expansion")
    ) {
      return { result: "import error", id, message: msg };
    }
    if (msg === "Invalid response from Api. Please try again later.") {
      return { result: uuid.test(deckId) ? "rate limit" : "invalid id", id, message: msg };
    }
    // Keep the whole answer of an unknown result for the log.
    return { result: "unknown", id, message: msg === "" ? JSON.stringify(r).slice(0, 300) : msg };
  }

  async remove(token: string, tcoId: string, signal?: AbortSignal): Promise<void> {
    await call(
      this.f,
      `${tcoBase}/api/decks/${encodeURIComponent(tcoId)}`,
      this.init("DELETE", token, signal),
    );
  }
}
