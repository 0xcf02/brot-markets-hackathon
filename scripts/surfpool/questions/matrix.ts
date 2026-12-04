/**
 * Purpose: the matrix of the question runs (Sprint 56, lane qp): every covered question by number, its kind or format, its
 *          source, the bytes it runs on, whether its kind or format is compiled into the MAINNET build today and what gates it,
 *          its LiteSVM reference and its run's name; the runner reads it (`--list`, `--only`) and MATRIX.md's table is printed
 *          from it (`--markdown`). Founder's order of 2026-12-04: nothing devnet-specific is built; captured MAINNET bytes
 *          are used where tests/fixtures holds them.
 * Version: 0.2.0
 * Sprint:  56 (lane qp, Part A)
 */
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

const NO_QF = "no: `question-formats` (refused by `mainnet` at compile time)";
const PRICE = "pyth-{btc,eth,sol}-usd-mainnet (mainnet)";

export const MATRIX: Row[] = [
  {
    q: "50",
    name: "devnet reaches slot N before a date",
    on: "kind 9",
    source: "Clock sysvar",
    bytes: "surfnet's own Clock (no capture)",
    mainnet: NO_QF,
    reference: "questions-clock.test.ts",
    part: "A",
  },
  {
    q: "51",
    name: "epoch N starts before a date",
    on: "kind 9",
    source: "EpochSchedule + Clock",
    bytes: "surfnet's own sysvars; Clock.epoch_start_timestamp is 0 on Surfpool 1.5.0",
    mainnet: NO_QF,
    reference: "questions-clock.test.ts",
    part: "A",
  },
  {
    q: "52",
    name: "a validator passes 3% of the stake",
    on: "kind 10",
    source: "vote account + epoch stake",
    bytes: "vote-mainnet-top (mainnet), on Mollusk",
    mainnet: NO_QF,
    reference: "questions-stake-share.test.ts, Mollusk",
    part: "B",
  },
  {
    q: "53",
    name: "SOL rises more than ETH over a week",
    on: "kind 19, F3",
    source: "Pyth prices (K8 proofs)",
    bytes: PRICE,
    mainnet: NO_QF,
    reference: "questions-cake-price.test.ts",
    part: "A",
  },
  {
    q: "54",
    name: "BONK rises more than WIF",
    on: "kind 19, F3",
    source: "Pyth prices",
    bytes: "pyth-{bonk,wif}-usd-mainnet, on the host (values_cake_bounds.rs); the surfnet runs the refusal",
    mainnet: NO_QF,
    reference: "questions-cake-guards.test.ts",
    part: "A",
  },
  {
    q: "55",
    name: "whose stake pool's yield grows more",
    on: "kind 19, F3",
    source: "stake pools",
    bytes: "stakepool-{jitosol,bsol} (mainnet)",
    mainnet: NO_QF,
    reference: "questions-cake-pools.test.ts",
    part: "A",
  },
  {
    q: "63",
    name: "which rises most this week",
    on: "pot F4",
    source: "Pyth prices",
    bytes: PRICE,
    mainnet: NO_QF,
    reference: "questions-pot-cycle.test.ts",
    part: "A",
  },
  {
    q: "71",
    name: "where SOL closes on a date, in ranges",
    on: "pot F5",
    source: "Pyth price level",
    bytes: PRICE,
    mainnet: NO_QF,
    reference: "questions-pot-ranges.test.ts",
    part: "A",
  },
  {
    q: "76",
    name: "a devnet epoch's average slot time",
    on: "pot F5",
    source: "Clock",
    bytes: "surfnet's own Clock; epoch_start_timestamp is 0 on Surfpool 1.5.0",
    mainnet: NO_QF,
    reference: "questions-pot-clock.test.ts",
    part: "A",
  },
  {
    q: "79",
    name: "guess SOL's close",
    on: "pot F7",
    source: "Pyth price",
    bytes: PRICE,
    mainnet: NO_QF,
    reference: "questions-guess.test.ts",
    part: "A",
  },
  {
    q: "85",
    name: "SOL reaches a price before BTC",
    on: "pot F8",
    source: "Pyth prices (touch proofs)",
    bytes: PRICE,
    mainnet: NO_QF,
    reference: "questions-race.test.ts",
    part: "A",
  },
  {
    q: "86",
    name: "which rises 10% first",
    on: "pot F8",
    source: "Pyth prices (touch proofs)",
    bytes: PRICE,
    mainnet: NO_QF,
    reference: "questions-race.test.ts",
    part: "A",
  },
  {
    q: "90",
    name: "in which period devnet passes slot N",
    on: "pot F9",
    source: "Clock",
    bytes: "surfnet's own Clock",
    mainnet: NO_QF,
    reference: "questions-when.test.ts",
    part: "A",
  },
  {
    q: "93",
    name: "which day epoch N starts",
    on: "pot F9",
    source: "Clock",
    bytes: "surfnet's own Clock; epoch_start_timestamp is 0 on Surfpool 1.5.0",
    mainnet: NO_QF,
    reference: "questions-when-epoch.test.ts",
    part: "A",
  },
  {
    q: "97",
    name: "how many end higher",
    on: "pot F10",
    source: "Pyth prices",
    bytes: PRICE,
    mainnet: NO_QF,
    reference: "questions-new-formats.test.ts",
    part: "A",
  },
  {
    q: "98",
    name: "the order of the changes",
    on: "pot F11",
    source: "Pyth prices",
    bytes: PRICE,
    mainnet: NO_QF,
    reference: "questions-new-formats.test.ts",
    part: "A",
  },
  {
    q: "107",
    name: "program A collects more fees than B",
    on: "kind 19, R3",
    source: "LedgerRules + poster",
    bytes: "none captured; the poster writes",
    mainnet: "no: `ledger-post` (compiled out of mainnet)",
    reference: "questions-ledger*.test.ts",
    part: "B",
  },
  {
    q: "108",
    name: "program A burns the most fees",
    on: "kind 19, R3",
    source: "LedgerRules + poster",
    bytes: "none captured",
    mainnet: "no: `ledger-post`",
    reference: "questions-ledger*.test.ts",
    part: "B",
  },
  {
    q: "112",
    name: "burned fees over or under N",
    on: "kind 19, R3",
    source: "LedgerRules + poster",
    bytes: "none captured",
    mainnet: "no: `ledger-post`",
    reference: "questions-ledger*.test.ts",
    part: "B",
  },
  {
    q: "121",
    name: "successful non-vote transactions at least N",
    on: "kind 19, R3",
    source: "LedgerRules + poster",
    bytes: "none captured",
    mainnet: "no: `ledger-post`",
    reference: "questions-ledger*.test.ts",
    part: "B",
  },
];

export function matrixMarkdown(): string {
  const head =
    "| Q | Question | On | Source | Bytes | In the mainnet build today | LiteSVM reference | Run | Part |\n|---|---|---|---|---|---|---|---|---|";
  const rows = MATRIX.map(
    (r) =>
      `| ${r.q} | ${r.name} | ${r.on} | ${r.source} | ${r.bytes} | ${r.mainnet} | ${r.reference} | \`--only ${r.q}\` | ${r.part} |`,
  );
  return [head, ...rows].join("\n");
}
