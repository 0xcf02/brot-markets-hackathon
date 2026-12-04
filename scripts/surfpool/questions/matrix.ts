/**
 * Purpose: the matrix of the question runs (Sprint 56, lane qp): every covered question by number, its kind or format, its
 *          source, the bytes it runs on, whether its kind or format is compiled into the MAINNET build today and what gates it,
 *          its LiteSVM reference and its run's name; the runner reads it (`--list`, `--only`) and MATRIX.md's table is printed
 *          from it (`--markdown`). Founder's order of 2026-12-04: nothing devnet-specific is built; captured MAINNET bytes
 *          are used where tests/fixtures holds them.
 * Version: 0.2.0
 * Sprint:  56 (lane qp, Part A)
 */
import { ROWS_A } from "./matrix-rows-a";
import { ROWS_B } from "./matrix-rows-b";
import { ROWS_C } from "./matrix-rows-c";
import { ROWS_D } from "./matrix-rows-d";
import { ROWS_E } from "./matrix-rows-e";

export type Row = {
  q: string;
  name: string;
  /** The reader kind (a number) or format (F2 to F11) it runs on. */
  on: string;
  source: string;
  /** What the run writes on the surfnet: mainnet captures, the surfnet's own sysvars, or devnet bytes (marked). */
  bytes: string;
  /** Compiled into the mainnet build today, and the feature that gates it. */
  mainnet: string;
  /** The LiteSVM test that is its reference: what it asserts is what the surfnet settles to. */
  reference: string;
  part: "A" | "B";
  /** The run's names when they are not just the question's number (`79 79h 79b`). */
  run?: string;
  /** What it stands for, what is not run and why, how the review ends. */
  note?: string;
};

const CONTEST_PRICE =
  "SOL: a stage 1 contest re-proven by the records' proofs in order; USDC: the 12-hour window crossed";
const CONTEST_STAGE2 =
  "SOL: a contest sent to stage 2 (nothing a later read can prove), the admin confirms; USDC: the 12-hour window crossed";
/** What each row adds to its table line: its run names and what it stands for or leaves out. */
const NOTES: Record<string, Pick<Row, "run" | "note">> = {
  "50": { note: CONTEST_STAGE2 },
  "51": { note: CONTEST_STAGE2 },
  "52": {
    note: "Surfpool answers 0 to epoch stake: the NO path runs here (SOL: contest); the YES, a lamport short, past the epoch and a closed vote account are Mollusk's (programs/brot-markets/tests/stake_share_mollusk.rs)",
  },
  "53": { note: "SOL: a stage 1 contest re-proven by the duel's four proofs; USDC: window" },
  "54": {
    note: "EXCEPTION: the devnet build refuses BONK and WIF in a Cake (`FeedNotOnList`); the run checks the refusal, the settlement is the host test values_cake_bounds.rs on mainnet bytes",
  },
  "55": { note: "SOL: contest to stage 2, the admin confirms; USDC: window" },
  "63": { note: CONTEST_PRICE },
  "71": { note: CONTEST_PRICE },
  "76": { note: CONTEST_STAGE2 },
  "79": {
    run: "`79` `79h` `79b`",
    note:
      "`79h`: a hostile first claim (US$100) recounted in 5 passes, bound 6; `79b`: a failed pass left half-recounted, refused 1 s before the backstop and refunded at it, every entry whole. " +
      CONTEST_PRICE,
  },
  "85": {
    run: "`85` `85n` `85v`",
    note:
      "`85n`: a no-touch race, every liveness record, resolved none; `85v`: the same race without them, void MissedWindow, everything back. " +
      CONTEST_PRICE,
  },
  "86": { note: CONTEST_PRICE },
  "90": { note: CONTEST_STAGE2 },
  "93": { note: CONTEST_STAGE2 },
  "97": { note: CONTEST_PRICE },
  "98": { note: CONTEST_PRICE },
  "107": { note: "house-only; admin_set_ledger, the Clock record, ledger_post, 24-hour review" },
  "108": { note: "as 107" },
  "112": { note: "as 107, crossed at the line" },
  "121": {
    run: "`121` `121v`",
    note: "as 112; `121v`: nobody posts, the Cake voids MissedWindow and everyone is paid back",
  },
};
export const MATRIX: Row[] = [...ROWS_A, ...ROWS_B, ...ROWS_C, ...ROWS_D, ...ROWS_E].map((r) => ({
  ...r,
  ...NOTES[r.q],
}));

export function matrixMarkdown(): string {
  const head =
    "| Q | Question | On | Source | Bytes | In the mainnet build today | LiteSVM reference | Run | Note |\n|---|---|---|---|---|---|---|---|---|";
  const rows = MATRIX.map(
    (r) =>
      `| ${r.q} | ${r.name} | ${r.on} | ${r.source} | ${r.bytes} | ${r.mainnet} | ${r.reference} | ${r.run ?? `\`${r.q}\``} | ${r.note ?? ""} |`,
  );
  return [head, ...rows].join("\n");
}
