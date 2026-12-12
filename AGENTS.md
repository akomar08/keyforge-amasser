# keyforge-amasser

Amasser is a Manifest V3 browser extension. It syncs the decks of a user
between Master Vault (MV), Decks of KeyForge (DoK), The Crucible Online (TCO)
and keyforge.cards (kf.c).

## Personal data stays in the extension

- Keep the personal data of a user in the extension storage only. Personal
  data is site tokens, session cookies, passwords, and the notes of a user.
- Do not send personal data to kf.c or to a site other than its own. For
  example, send the DoK token only to DoK.
- Send kf.c only the data that it needs to sync: the account names on each
  site, the mapping between the accounts, and the deck IDs.
- Do not write personal data to logs, error reports or analytics.
- If a new feature needs personal data on the server, stop and ask the user.

## Sync behavior

- Keep each account in its own sign-in. If one account signs out, continue the
  sync of the other accounts and show "Sign in again" for that account.
- Do not open a popup or a tab without a user action.
- Use the MV deck transfers (`GET /api/decks/transfers`) to find changed
  decks. Crawl MV only for the decks that changed, at the normal MV pace.
- Keep the delete options off by default.
