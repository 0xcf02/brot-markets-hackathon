/**
 * Purpose: the mints whose icon the team hides (Sprint 43 §7.2, item 5; answer 5: any team role may ask, at once): a
 *          JSON array of base58 mint addresses in a file on the server, outside the repository and never served, named
 *          by `ICONS_HIDDEN`, as the leaderboard's `API_LEADERBOARD_HIDDEN` is (services/api/src/hidden.ts). Read again
 *          every minute by main.ts, so a change applies without a restart; a missing file is an empty list, and a file
 *          that does not parse keeps the last good list and reports the error's name. A hidden mint is answered as
 *          having no icon, and its cached file is deleted on its next request.
 * Version: 0.1.0
 * Sprint:  43 (the token beside its ticker)
 */
import { existsSync, readFileSync } from "node:fs";

const BASE58 = /^[1-9A-HJ-NP-Za-km-z]{32,44}$/;

export type Hidden = { current(): ReadonlySet<string>; lastError(): string | null; refresh(): void };

/** The mints in `text`, or a thrown error naming the first entry that is not one. */
export function parseHidden(text: string): string[] {
  const list: unknown = JSON.parse(text);
  if (!Array.isArray(list)) throw new Error("the hidden list must be a JSON array of mint addresses");
  return list.map((entry, i) => {
    if (typeof entry !== "string" || !BASE58.test(entry)) throw new Error(`hidden[${i}] is not a base58 address`);
    return entry;
  });
}

/** `file` null: nothing is hidden. */
export function createHidden(file: string | null): Hidden {
  let set: ReadonlySet<string> = new Set();
  let error: string | null = null;
  const hidden: Hidden = {
    current: () => set,
    lastError: () => error,
    refresh() {
      if (!file) return;
      try {
        set = new Set(existsSync(file) ? parseHidden(readFileSync(file, "utf8")) : []);
        error = null;
      } catch (caught) {
        error = caught instanceof Error ? caught.name : "Error";
      }
    },
  };
  hidden.refresh();
  return hidden;
}
