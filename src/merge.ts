import type { NotesWinner } from "./types.ts";

/**
 * MergeNote merges the note of one deck on DoK and on keyforge.cards. base
 * is the note of the last sync. DoK keeps no edit time, so a change is a
 * difference from base: if one side changed, its note wins. If both changed,
 * the winner setting picks the note. With no winner it returns null, and
 * each side keeps its own note.
 */
export const mergeNote = (
  base: string,
  dok: string,
  kfc: string,
  winner: NotesWinner,
): string | null => {
  if (dok === kfc) {
    return dok;
  }
  const dokChanged = dok !== base;
  const kfcChanged = kfc !== base;
  if (dokChanged && !kfcChanged) {
    return dok;
  }
  if (kfcChanged && !dokChanged) {
    return kfc;
  }
  if (winner === "none") {
    return null;
  }
  return winner === "dok" ? dok : kfc;
};

/**
 * MergeTags merges the tags of one deck as a union with removals. base is
 * the tag list of the last sync: a tag that one side removed since then
 * goes, and a tag that one side added comes.
 */
export const mergeTags = (base: string[], dok: string[], kfc: string[]): string[] => {
  const b = new Set(base);
  const d = new Set(dok);
  const k = new Set(kfc);
  const out = new Set<string>();
  for (const t of [...d, ...k]) {
    const removed = b.has(t) && (!d.has(t) || !k.has(t));
    if (!removed) {
      out.add(t);
    }
  }
  return [...out].sort();
};
