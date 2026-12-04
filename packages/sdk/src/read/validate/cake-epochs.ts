/**
 * Purpose: the birth rows of a Cake's price and stake-pool subjects that read the clock (QUESTION-FORMATS-SPEC 1.0.3 sections 3.4 and
 *          6.3; programs/brot-markets/src/instructions/cakes/subjects.rs `market_open`, `projected_start`, `epochs_at_birth`), split
 *          from ./cake-create.ts (Sprint 55) to keep it under 200 lines: a feed outside the around-the-clock class open at both
 *          moments, the pace at which an epoch starts, and E0 and E1 of a stake-pool question. Re-exported by ./cake-create.ts.
 * Version: 0.1.0
 * Sprint:  47 (lane qw); split in 55
 */
import { clusterSchedule } from "../chain/clock";
import { firstSlotOfEpoch, type EpochSchedule } from "../chain/epoch";
import type { Cluster } from "../clusters";
import { refuse } from "../errors";
import { feedHoursOf, insideWindow, windowOf } from "../feed-hours";
import type { CakeQuestion } from "../cake-key";
import type { ChainTime } from "../rpc";

/** The program's constants these rules read, each held to its Rust source by contract-cake-constants (red team M7). */
export const CAKE_LIMITS = {
  groupMax: 5,
  poolSizeMax: 7,
  lineBpsFloor: -10_000n,
  lineBpsCeil: 1_000_000n,
  firstSlotPaceMs: 400n,
  clockMinSlotMs: 200n,
  clockMaxSlotMs: 1_000n,
  questionGridSecs: 300n,
} as const;
const L = CAKE_LIMITS;

/** `market_open`: a feed outside the around-the-clock class is open at both moments, inside its window. */
export function marketOpen(cluster: Cluster, feedHex: string, opensAt: bigint, deadlineAt: bigint) {
  const hours = feedHoursOf(cluster, feedHex);
  if (hours === null) refuse("OutsideMarketWindow");
  if (hours === "AroundTheClock") return;
  const window = windowOf(hours) ?? refuse("OutsideMarketWindow");
  if (!insideWindow(window, opensAt) || !insideWindow(window, deadlineAt)) refuse("MarketClosedAtBirth");
}

/** What the pace check of `epochs_at_birth` reads: the Clock sysvar's epoch start and the EpochSchedule sysvar. */
export type EpochPace = { epochStartTimestamp: bigint; epochSchedule: EpochSchedule };

/** `projected_start`: when `epoch` starts at the current epoch's measured pace (200 to 1,000 ms; 400 at its start). */
export function projectedStart(epoch: bigint, chain: ChainTime, pace: EpochPace): bigint {
  const schedule = clusterSchedule(pace.epochSchedule, chain);
  const currentFirst = firstSlotOfEpoch(schedule, chain.epoch);
  const elapsedSlots = chain.slot > currentFirst ? chain.slot - currentFirst : 0n;
  const elapsed = chain.unixTimestamp - pace.epochStartTimestamp;
  const elapsedMs = (elapsed > 0n ? elapsed : 0n) * 1_000n;
  const raw = elapsedSlots === 0n ? L.firstSlotPaceMs : elapsedMs / elapsedSlots;
  const clamped = raw < L.clockMinSlotMs ? L.clockMinSlotMs : raw > L.clockMaxSlotMs ? L.clockMaxSlotMs : raw;
  const ms = elapsedSlots === 0n ? raw : clamped;
  const ahead = firstSlotOfEpoch(schedule, epoch) - currentFirst;
  if (ahead < 0n) refuse("WindowOutOfRange");
  return pace.epochStartTimestamp + (ahead * ms) / 1_000n;
}

/** `epochs_at_birth`: E0 the next epoch, E1 at least E0 + 2, E1 the last epoch that starts before the deadline. */
export function epochsAtBirth(q: CakeQuestion, chain: ChainTime, pace: EpochPace) {
  const [e0, e1] = [q.epochStart ?? 0n, q.epochEnd ?? 0n];
  if (chain.epoch + 1n !== e0) refuse("WindowOutOfRange");
  if (e1 < e0 + 2n) refuse("TooFewEpochTurns");
  const before = projectedStart(e1, chain, pace) < q.deadlineAt;
  const last = projectedStart(e1 + 1n, chain, pace) >= q.deadlineAt;
  if (!before || !last) refuse("WindowOutOfRange");
}
