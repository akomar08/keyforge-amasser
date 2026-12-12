import { arr, call, type Fetch, obj, str } from "../http.ts";

export const tcoBase = "https://thecrucible.online";

/** The result of a deck import on The Crucible Online. */
export type TcoImport = "ok" | "exists" | "rate limit" | "import error" | "invalid id" | "unknown";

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
    const r = obj(
      await call(
        this.f,
        `${tcoBase}/api/account/token`,
        this.init("POST", null, signal, { token: parsed }),
      ),
    );
    const user = obj(r["user"]);
    return { token: str(r["token"]), id: str(user["id"]), username: str(user["username"]) };
  }

  /** Library returns the decks of the user: Master Vault ID to TCO ID. */
  async library(token: string, signal?: AbortSignal): Promise<Record<string, string>> {
    const r = obj(
      await call(
        this.f,
        `${tcoBase}/api/decks?pageSize=100000&page=1`,
        this.init("GET", token, signal),
      ),
    );
    const out: Record<string, string> = {};
    for (const d of arr(r["decks"])) {
      const o = obj(d);
      const id = str(o["uuid"]);
      if (id !== "") {
        out[id] = str(o["id"]);
      }
    }
    return out;
  }

  async import(
    token: string,
    deckId: string,
    signal?: AbortSignal,
  ): Promise<{ result: TcoImport; id: string }> {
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
      return { result: "ok", id };
    }
    if (msg === "Deck already exists.") {
      return { result: "exists", id };
    }
    if (
      msg.includes("Cannot read properties of undefined (reading 'house')") ||
      msg.includes("This deck is from a future expansion")
    ) {
      return { result: "import error", id };
    }
    if (msg === "Invalid response from Api. Please try again later.") {
      return { result: uuid.test(deckId) ? "rate limit" : "invalid id", id };
    }
    return { result: "unknown", id };
  }

  async remove(token: string, tcoId: string, signal?: AbortSignal): Promise<void> {
    await call(
      this.f,
      `${tcoBase}/api/decks/${encodeURIComponent(tcoId)}`,
      this.init("DELETE", token, signal),
    );
  }
}
