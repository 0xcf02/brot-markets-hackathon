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
import { closeRuns } from "./q-close";
import { dbcRuns } from "./q-dbc";
import { dbcCampaignRuns } from "./q-dbc-campaign";
import { touchRuns } from "./q-touch";
import { whenRuns } from "./q-when";
import type { QWorld } from "./world";

/** Runs whose money is SOL by the LiteSVM reference they reproduce (121m: its numbers are lamports). */
export const SOL_ONLY = new Set(["121m"]);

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
    ...dbcRuns,
    ...dbcCampaignRuns,
    ...stakeRuns,
    ...houseRuns,
    ...counterRuns,
    ...kindRuns,
  },
};
export const SLOT_MS: Record<string, number> = { ...SLOT_MS_OF, "76": 450, "90": 400, "93": 400 };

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
