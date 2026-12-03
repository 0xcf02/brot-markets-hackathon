/**
 * Purpose: the question catalogue as data (Sprint 44's `qw` pass): one record per question type, the 22 that open on
 *          devnet today and the 20 mainnet-only and 24 blocked ones marked as not open, from
 *          docs/product/QUESTION-CATALOGUE.md and docs/technical/QUESTION-EXPANSION-INVENTORY.md (the orchestrator's
 *          documents, which stay the source of truth: this file follows them). With the SDK's `read` entry point, so the
 *          site, the app, the services and the scripts read one copy (A-6), checked against the per-cluster list.
 *          Later sprints add each D and H row of the new formats as its sprint opens it: Sprint 46 the three of kinds 9
 *          and 10 (50, 51 and 52, ./rows-clock-stake.ts); Sprint 47 the three of kind 19 (53, 54 and 55,
 *          ./rows-cake.ts), 54 not offered on devnet [FD 2026-11-24]; Sprint 48 kind 19's F2, 137 (the same file).
 * Version: 0.1.8 (Sprint 55: rows 26, 28, 31, 35, 56, 62, 67 and 100, ./rows-house-pools.ts, all hidden; 0.1.7, Sprint 54: row 27 and the eight of Sprint 54, ./rows-house.ts, all hidden; 0.1.6, Sprint 52: rows 79 and 81, the typed guess, ./rows-pot-guess.ts; 0.1.5, Sprint 51: rows 85 to 87, 90, 91, 93, 95, 97 and 98, the pot's F8 to F11, ./rows-pot-more.ts; 0.1.4, Sprint 50: rows 63, 68, 71 and 76, the pot's F4 and F5, ./rows-pot.ts; 0.1.3, Sprint 48: row 137; 0.1.2, Sprint 47: rows 53 to 55; 0.1.1, Sprint 46: rows 50 to 52)
 * Sprint:  44 (lane qw); 46; 47; 48; 50; 51; 54
 *
 * Nothing here is shown on a page yet: every new kind, format and word stays hidden while its switch is off. Every
 * Portuguese text, every template but the site's own English and every example after the first is a proposal [PROP]
 * for the founders (./templates.ts, the row files); the manipulable sentences and section 14's words are verbatim.
 */
import { Format, type ReaderKind } from "../../idl/generated/types";
import { clusterReadsKind } from "../clusters";
import { BLOCKED_ROWS } from "./rows-blocked";
import { CAKE_ROWS } from "./rows-cake";
import { POT_ROWS } from "./rows-pot";
import { POT_MORE_ROWS } from "./rows-pot-more";
import { POT_GUESS_ROWS } from "./rows-pot-guess";
import { CLOCK_STAKE_ROWS } from "./rows-clock-stake";
import { MORE_BLOCKED_ROWS } from "./rows-blocked-more";
import { LEDGER_ROWS } from "./rows-ledger";
import { LEDGER_DEVNET_ROWS } from "./rows-ledger-devnet";
import { MAINNET_ROWS } from "./rows-mainnet";
import { HOUSE_ROWS } from "./rows-house";
import { HOUSE_POOL_ROWS } from "./rows-house-pools";
import { OTHER_OPEN_ROWS } from "./rows-open";
import { PRICE_ROWS } from "./rows-price";
import type { CatalogueRow, CatalogueStatus } from "./types";

export type { CatalogueRow, FormatCode, CatalogueStatus } from "./types";
export type { Template, WordList } from "./templates";
export { FORMAT_TEMPLATES, KIND_TEMPLATES, WORDS as CATALOGUE_WORDS } from "./templates";
export { MANIPULABLE, SITE_WORDS, type Mover, type Words } from "./words";
export { LEDGER_SENTENCES, ledgerSentence, ledgerSentenceOfRule, type LedgerSentence } from "./ledger-words";
export { kindIsManipulable, manipulableSentence, MANIPULABLE_KINDS, type ManipulableKind } from "./manipulable";

/** Every row, by the census's number. */
export const CATALOGUE: readonly CatalogueRow[] = [
  ...PRICE_ROWS,
  ...OTHER_OPEN_ROWS,
  ...CLOCK_STAKE_ROWS,
  ...CAKE_ROWS,
  ...POT_ROWS,
  ...POT_MORE_ROWS,
  ...POT_GUESS_ROWS,
  ...HOUSE_ROWS,
  ...HOUSE_POOL_ROWS,
  ...MAINNET_ROWS,
  ...LEDGER_ROWS,
  ...LEDGER_DEVNET_ROWS,
  ...BLOCKED_ROWS,
  ...MORE_BLOCKED_ROWS,
].sort((a, b) => a.n - b.n);

/** The row of the census's number `n`, or `null`. */
export const catalogueRow = (n: number): CatalogueRow | null => CATALOGUE.find((row) => row.n === n) ?? null;

/** How many rows of each class the catalogue holds. */
export function catalogueCounts(): Record<CatalogueStatus, number> {
  const counts: Record<CatalogueStatus, number> = { D: 0, H: 0, M: 0, X: 0 };
  for (const row of CATALOGUE) counts[row.status] += 1;
  return counts;
}

/**
 * The rows a devnet client may offer now: built into the devnet build (`devnetBuildOpens`), read by one of its
 * readers, and switched on in the config's `kinds_enabled`. The rows describe devnet's accounts, so no mainnet list
 * is derived from them.
 */
export const rowsOpenOnDevnet = (kindsEnabled: number): CatalogueRow[] =>
  CATALOGUE.filter(
    (row) =>
      row.devnetBuildOpens &&
      row.kind !== null &&
      clusterReadsKind("devnet", row.kind) &&
      ((kindsEnabled >>> row.kind) & 1) === 1,
  );

/** The program's format of a pot row's census code (F4 and F5 of Sprint 50; F8 to F11 of Sprint 51; F7 of Sprint 52). */
const POT_FORMAT_OF: Partial<Record<CatalogueRow["format"], Format>> = {
  F4: Format.MultipleChoice,
  F5: Format.Ranges,
  F7: Format.Guess,
  F8: Format.Race,
  F9: Format.When,
  F10: Format.HowMany,
  F11: Format.Ranking,
};

/**
 * The pot rows (F4, F5, F7, F8 to F11) the devnet build opens and the config's `formats_enabled` switches on: a pot names no
 * kind, so `rowsOpenOnDevnet` never lists them, and no format bit is read from `kinds_enabled`.
 */
export const potRowsOpen = (formatsEnabled: number): CatalogueRow[] =>
  CATALOGUE.filter((row) => {
    const format = POT_FORMAT_OF[row.format];
    return row.devnetBuildOpens && row.kind === null && format !== undefined && ((formatsEnabled >>> format) & 1) === 1;
  });

/** The rows asked on a kind. */
export const rowsOfKind = (kind: ReaderKind): CatalogueRow[] => CATALOGUE.filter((row) => row.kind === kind);
