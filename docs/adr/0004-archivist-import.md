# 0004: Import The Archivist scans

Status: accepted (2026-12-17).

## Context

The Archivist (github.com/jtrussell/the-archivist) records where each deck
is kept. jtrussell asked the user to add its features to keyforge.cards
(kf.c). Its users need a way to move their data.

The Archivist exports one CSV (`archivist-scans-YYYY-MM-DD.csv`):

```
scanned_at,label,position,deck_name,deck_id,deck_code,deck_uuid,mv_id,set_id,is_clone,name_source
```

- One row is one scan. The rows are oldest first. The file holds the full
  history.
- `deck_id` is the UUID for a URL scan, else the code. A clone keeps its
  `C-` code.
- `deck_code` is set for a code scan. `deck_uuid` is set for a URL scan.
- `mv_id` is set when The Archivist linked the deck (or a clone) to an MV
  deck.
- A field with `"`, `,` or a line break is in double quotes, with `""`
  for a quote. Lines end with `\r\n`.
- The export has no notes and no removals.

## Decision

**The import runs on the device (the extension or the app), because the
rows hold deck codes. kf.c gets only UUIDs, code hashes, slots and
history.**

### Steps

1. Read the CSV.
2. Show a mapping table: each Archivist label to a box of the layout
   (ADR 0002), or to "keep as text". A mapped row gets the slot box +
   position with leading zeros. An unmapped row gets the slot
   "label / position". Show a preview of the slots before the import.
3. For each `deck_id`, find the deck UUID:
   - Use `mv_id`, then `deck_uuid`.
   - For a row with only a code, call `GET /api/decks/codes/{CODE}/` at the
     MV pace (ADR 0001).
   - For a clone, make the code hash. If `mv_id` is set, link the clone to
     that deck. Else make a copy without a deck.
4. Compute the code hash of each code (ADR 0001).
5. Write the rows as copy history in time order. The last row of a
   `deck_id` is its current slot.
6. A switch "Mark these decks as mine" is on by default.

The import does not register decks in MV.

### Credit

- Add The Archivist and jtrussell to the kf.c credits page.

## Consequences

- A clone that The Archivist did not link becomes a copy without a deck.
  The user can link it later (ADR 0002).
- Notes and removals do not come across until The Archivist exports them.
  The user asked jtrussell to add them.
- If The Archivist changes its columns, the import breaks. Keep a test with
  the header above.
