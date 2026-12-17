# 0002: The location deck detail

Status: accepted (2026-12-17).

## Context

The user keeps the decks in boxes. Each letter is a column of boxes. Each
box has a number and a fixed size. The user wants Amasser to give each
scanned deck the next free slot, and to find a deck by its slot.

The Archivist (by jtrussell) did this with a free-text label and a position
counter. jtrussell asked the user to add its features to keyforge.cards
(kf.c).

kf.c has custom deck details (keyforge-decks `internal/tracking/fields.go`).
A detail is a number or one line of text of at most 32 characters. A person
has at most 12 details. The search reads a detail as `my.<name>`. A text
detail cannot keep a slot and a status apart.

## Decision

**Add a detail kind `location`. Its value on a deck is a list of copies.
Each copy has a slot, a status, an optional code hash, a clone flag and a
history. A layout in the Amasser settings makes the slots.**

### The kind

- A person has at most one `location` detail. Its default label is
  "Location". It counts toward the limit of 12 details.
- The value of a deck is a list of copies: the original and its clones.
- A copy has:
  - `slot`: a slot of the layout (`B215`), or free text (from an Archivist
    label without a box mapping, ADR 0004).
  - `status`: `pending`, `owned`, `claimed`, `invalid`, `error` or `clone`
    (ADR 0001).
  - `codeHash`: optional and hidden. ADR 0001 tells how it is made.
  - `clone`: true or false.
  - `history`: a list of (time, slot, status).
- A clone that is not linked to a deck is a copy without a deck. The Amasser
  sync page lists these clones with Link and Refile buttons.
- Two copies can have the same slot. kf.c does not check this. If the user
  finds a deck in the slot, the user refiles the new deck.

Store the copies in their own table, for example `deck_copies (user_id,
copy_id, deck_id null, slot, status, code_hash null, clone, updated_at)`
and `deck_copy_history`. The `location` detail is a view of the copies of
a deck.

### Search and display

- `my.location=B215` matches a deck with a copy in that slot.
- `my.location:B2` matches a deck with a copy in box B2. `my.location:B`
  matches column B.
- `my.location.status=claimed` matches a deck with a copy in that status.
- The deck page shows each copy: "B215 · claimed", "D312 · clone".
- The search tiles show the slot only.
- `owned` is the normal state, so the page does not show it.

Check that `deckindex.CustomFieldName` accepts the `.status` part. If not,
change the parser so that it does.

### The layout

The user writes the layout as text in the settings on
amasser.keyforge.cards/settings. The page shows a live preview of the boxes
and the slots. The layout syncs to the kf.c account with the other Amasser
settings.

```
# boxes   capacity  flags
A1-A2     60        reserved
B1-B2     100
B3        60        reserved
B4        100
C1-C5     100
D1-D6     100
E1-E6     100
```

- One line has a box or a box range, a capacity and optional flags.
- A box ID is letters and a number. `D1-D6` is the boxes D1 to D6.
- A `#` starts a comment.
- A slot is the box ID and the position, with leading zeros to the width
  of the capacity (at least 2 digits). Positions start at 0. Box A1 has
  the slots A100 to A159. Box B2 has the slots B200 to B299.
- The fill order is the order of the lines.
- The flag `reserved` keeps a box out of the automatic fill.

The layout above is an example. The syntax must work for any letters,
numbers and capacities.

### Fill rules

- **Append** (default): take the slot after the last slot that Amasser
  filled. Do not go back to gaps. If the box is full, go to the next box in
  the fill order, and skip the reserved boxes. After the last box, make a
  new box: the same letters, the next number, and the capacity of the last
  line (E6 → E7). Show the banner "Started new box E7".
- **Fill gaps** (a switch): take the lowest free slot in the fill order.
  Skip the reserved boxes.
- **Reserved box** (a picker): the user picks a reserved box. Amasser
  appends in that box. If the box is full, show an error.
- The device picks the slot from its local copy of the data, also when it
  is offline.

### Clones

- When the user scans a clone that has no link, the screen asks: "Clone:
  scan the original, search by name, or skip".
- Scan the original: the code of the original gives the deck (the hash map
  or `GET /api/decks/codes/{CODE}/`). The clone becomes a copy of that deck.
  This does not register the original again.
- Search by name: use the kf.c search.
- Skip: file the clone as a copy without a deck.

## Consequences

- Slots can collide when two devices file at the same time. The user fixes
  this with a refile.
- A new kind changes the detail form, the search parser and the deck page in
  keyforge-decks.
- The layout lives in the Amasser settings, not in keyforge-decks. The
  extension, the app and the scan page read it from there.
