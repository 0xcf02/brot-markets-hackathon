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
import { ledgerRuns } from "./q-ledger";
import { guessRuns } from "./q-guess";
import { guessSpecialRuns } from "./q-guess-special";
import { potRuns } from "./q-pot";
import { raceRuns } from "./q-race";
import { raceSpecialRuns } from "./q-race-special";
import { stakeRuns } from "./q-stake";
import { whenRuns } from "./q-when";
import type { QWorld } from "./world";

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
    ...stakeRuns,
    ...houseRuns,
    ...counterRuns,
    ...kindRuns,
  },
};
export const SLOT_MS: Record<string, number> = { ...SLOT_MS_OF, "76": 450, "90": 400, "93": 400 };
