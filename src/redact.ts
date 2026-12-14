/**
 * Redact removes what could be a credential from a log line: bearer
 * tokens, JSON web tokens, query strings and long opaque strings. A log
 * line is for the user to copy, so it must never hold a token.
 */
export const redact = (text: string): string =>
  text
    .replace(/Bearer\s+\S+/gi, "Bearer [hidden]")
    .replace(/eyJ[\w-]+\.[\w-]+\.[\w-]+/g, "[hidden]")
    .replace(/(https?:\/\/[^\s?#]+)[?#]\S*/g, "$1?[hidden]")
    .replace(
      /\b(token|auth|key|secret|password|session)(["']?\s*[:=]\s*["']?)[^\s"',;]+/gi,
      "$1$2[hidden]",
    )
    .replace(/[A-Za-z0-9+/_-]{32,}={0,2}/g, (m) => (/^[0-9a-f-]{36}$/i.test(m) ? m : "[hidden]"));
