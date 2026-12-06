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
import { ROWS_F } from "./matrix-rows-f";
import { ROWS_G } from "./matrix-rows-g";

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
  "a stage 1 contest re-proven by the records' proofs in order, in both currencies (asserted at stage 1)";
const CONTEST_STAGE2 =
  "SOL: a contest sent to stage 2 (nothing a later read can prove, asserted), the admin confirms; USDC: the 12-hour window crossed";
/** What each row adds to its table line: its run names and what it stands for or leaves out. */
const NOTES: Record<string, Pick<Row, "run" | "note">> = {
  "4": {
    run: "`4` `4c` `4x`",
    note: "the mainnet binary runs it too (`--binary mainnet`); `4c`: a stage 1 contest re-proven by a fresh proof, asserted at stage 1; `4x`: the contest goes to the admin who voids it (TeamOutsideCause), every wallet paid back",
  },
  "21": { run: "`21` `21c`", note: "`21c`: a stage 1 contest of the stake pool kind, asserted at stage 1" },
  "26": {
    run: "`26` `26c`",
    note: "stands for 26 and 27 (the same reader, a target from the opening); `26c`: a house contest at stage 1",
  },
  "50": { note: CONTEST_STAGE2 },
  "51": {
    run: "`51` `51n`",
    note: "`51`: YES (the epoch starts before the deadline, read inside the 300 s grace), `51n`: NO (it starts after); SOL: a stage 1 contest, the epoch's start re-read (asserted at stage 1); USDC: the 12-hour window crossed",
  },
  "52": {
    note: "Surfpool answers 0 to epoch stake, so this run's NO comes from that zero, a guard and not a real NO (no validator is measured below the line); the NO path runs here (SOL: contest); the YES, a lamport short, past the epoch and a closed vote account are Mollusk's (programs/brot-markets/tests/stake_share_mollusk.rs)",
  },
  "53": {
    run: "`53` `53x`",
    note: "a stage 1 contest re-proven by the duel's four proofs, in both currencies (asserted at stage 1); `53x`: the team sends it to the admin who VOIDS it (TeamOutsideCause), every wallet paid back to the unit",
  },
  "54": {
    note: "EXCEPTION: the devnet build refuses BONK and WIF in a Cake (`FeedNotOnList`); the run checks the refusal, the settlement is the host test values_cake_bounds.rs on mainnet bytes; it never reaches its golden check, so the summary counts it apart (`refusal checked`), never among the passes (as `9s`)",
  },
  "9s": {
    note: "settles nothing: on the devnet binary only the refusal is checked, on the mainnet binary the gold campaign opens and the run returns (no window there yet); it never reaches its golden check, so the summary counts it apart (`refusal checked`) on both",
  },
  "55": { note: "a contest to stage 2 (asserted), the admin confirms, in both currencies" },
  "137": {
    run: "`137` `137b`",
    note: "a line of 15 bps and a pool rising 20 from E0 to E1: Above wins; `137b`: a rise of 10, Below wins (NO), so the line itself is held; a contest to stage 2 (asserted), the admin confirms, in both currencies (not a census question: Sprint 48's row)",
  },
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
    run: "`121` `121m` `121v` `121c`",
    note: "as 112; `121m`: the LiteSVM reference's absolute numbers (SOL); `121c`: a contest of a ledger post goes to the admin (stage 2, asserted); `121v`: nobody posts, the Cake voids MissedWindow and everyone is paid back",
  },
};
export const MATRIX: Row[] = [...ROWS_A, ...ROWS_B, ...ROWS_C, ...ROWS_D, ...ROWS_E, ...ROWS_G, ...ROWS_F].map((r) => ({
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
