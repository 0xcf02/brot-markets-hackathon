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
};

export const MATRIX: Row[] = [...ROWS_A, ...ROWS_B];

export function matrixMarkdown(): string {
  const head =
    "| Q | Question | On | Source | Bytes | In the mainnet build today | LiteSVM reference | Run | Part |\n|---|---|---|---|---|---|---|---|---|";
  const rows = MATRIX.map(
    (r) =>
      `| ${r.q} | ${r.name} | ${r.on} | ${r.source} | ${r.bytes} | ${r.mainnet} | ${r.reference} | \`--only ${r.q}\` | ${r.part} |`,
  );
  return [head, ...rows].join("\n");
}
