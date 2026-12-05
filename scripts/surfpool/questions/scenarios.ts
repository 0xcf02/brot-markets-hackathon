/**
 * Purpose: the runs by question number (Sprint 56, lane qp): each takes a world and a currency and returns its report line;
 *          `SLOT_MS` names the slot time of a run whose pace is not devnet's.
 * Version: 0.1.0
 * Sprint:  56 (lane qp, Part A)
 */
import { clockRuns } from "./q-clock";
import { duelRuns, SLOT_MS_OF } from "./q-duel";
import { clockPotRuns } from "./q-clock-pot";
import { countRuns } from "./q-count";
import { counterRuns } from "./q-counters";
import { houseRuns } from "./q-house";
import { kindRuns } from "./q-kinds";
import { ledgerMoneyRuns } from "./q-ledger-money";
import { ledgerRuns } from "./q-ledger";
import { guessRuns } from "./q-guess";
import { guessSpecialRuns } from "./q-guess-special";
import { potRuns } from "./q-pot";
import { raceRuns } from "./q-race";
import { raceSpecialRuns } from "./q-race-special";
import { stakeRuns } from "./q-stake";
import { poolRuns } from "./q-pool";
import { closeRuns } from "./q-close";
import { contestRuns } from "./q-contest";
import { dbcRuns } from "./q-dbc";
import { dbcCampaignRuns } from "./q-dbc-campaign";
import { touchRuns } from "./q-touch";
import { whenRuns } from "./q-when";
import { yieldLineRuns } from "./q-yield-line";
import type { QWorld } from "./world";

/**
 * The runs of kinds 0 to 3 and 7 (the kinds the mainnet build compiles without `question-formats`): `--binary mainnet` runs these on
 * target/mainnet/brot_markets.so with the mainnet init file. 15 to 17 (USDE, TRUMP, HYPE) are on the mainnet feed list only, 9 is gold's window.
 */
export const MAINNET_RUNS = [
  "1",
  "2",
  "3",
  "4",
  "9",
  "9s",
  "10",
  "11",
  "12",
  "13",
  "14",
  "15",
  "16",
  "17",
  "18",
  "19",
  "20",
  "21",
  "75",
];

/** Runs on the mainnet feed list only (USDE, TRUMP and HYPE are not on the devnet build's): `--binary mainnet` runs them, the devnet `--all` does not. */
export const MAINNET_ONLY = ["15", "16", "17"];

/** Runs whose money is SOL by the LiteSVM reference they reproduce (121m: its numbers are lamports). */
export const SOL_ONLY = new Set(["121m"]);

/** Runs that only check the program's REFUSAL and settle nothing (54 while the devnet build refuses BONK and WIF in a Cake): counted apart in the summary. */
export const REFUSAL_ONLY = new Set(["54"]);

export type Scenario = (w: QWorld, usdc: boolean) => Promise<string>;
export const SCENARIOS: Record<string, Scenario> = {
  ...{ ...clockRuns, ...duelRuns, ...potRuns, ...clockPotRuns },
  ...{
    ...raceRuns,
    ...whenRuns,
    ...countRuns,
    ...guessRuns,
    ...guessSpecialRuns,
    ...raceSpecialRuns,
    ...ledgerRuns,
    ...ledgerMoneyRuns,
    ...touchRuns,
    ...closeRuns,
    ...contestRuns,
    ...dbcRuns,
    ...dbcCampaignRuns,
    ...stakeRuns,
    ...poolRuns,
    ...houseRuns,
    ...counterRuns,
    ...kindRuns,
    ...yieldLineRuns,
  },
};
export const SLOT_MS: Record<string, number> = { ...SLOT_MS_OF, "76": 450, "90": 400, "93": 400, "137": 400 };

/**
 * A run's slot time. `51n` needs its deadline within 250 s before the epoch's start on the 300 s grid: the start is
 * `boot + (slot - 36) x slot time`, so the slot time is picked (235 to 250 ms) so that the start falls where the grid leaves room.
 */
export function slotMsOf(q: string): number | undefined {
  if (q !== "51n") return SLOT_MS[q];
  const boot = Math.floor(Date.now() / 1000) + 8;
  for (let ms = 235; ms <= 250; ms++) {
    const start = boot + ((1_213 * 432_000 - 36) * ms) / 1000;
    const r = (Math.floor(start) - 1) % 300;
    if (r >= 60 && r <= 180) return ms;
  }
  return 235;
}
