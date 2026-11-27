/**
 * Purpose: when a pot has something for the keeper to do, so that a pot waiting for its deadline does not hold the cycle at 15 s
 *          (Sprint 52's fix round, red team H2, decision 2; QUESTION-FORMATS-SPEC 1.0.5 section 3.4), pure, from the pot and its Cake as
 *          the cycle read them and the chain's time. The merge of `main` kept ANY known pot hot for its whole life: one 30-day guess pot
 *          waiting for its deadline cost 5,760 cycles a day, each with the head batch and the pots' batch, 11,520 reads of the free plan's
 *          13,600 [PROP: the windows below come from the pot's own times]. Now a pot is HOT only while a step is due or near:
 *          - an Open pot of a question that reads prices alone (a guess, a range, any non-race, non-Clock format whose subjects are all
 *            Pyth prices): its records are due at their own moments (a measure at the deadline, a baseline at the opening), so it is
 *            quiet until `NEAR_SECS` (120 s) before the first, and that moment is its turn on the clock (`dueInSecs`); due, lapsed, decidable
 *            or with nothing missing it is hot;
 *          - an Open pot of any other kind of question (a race's book and its scan, F9's crossing, a pool's epoch, a curve's stamp, a counter): hot
 *            as before, because its duties follow no moment the plan can name here;
 *          - an InReview or Contested pot whose question is not final: nothing to do until it is (the review's end is its turn); once final, and
 *            in Settling or Settled, it has WORK, which holds the cadence only while the last run of the pots sent something (pace.ts) and
 *            otherwise takes the idle cadence, so a pot waiting in its own back-off or for a held payout is not read every 15 s;
 *          - a pot whose Cake is not read: hot (nothing can be told).
 *          A quiet cluster of pots is also not read every cycle (`potsReadDue`): the cached list is kept `QUIET_REREAD_MS` (10 minutes, so a
 *          cancel or an act of the team is seen inside it) and read again at once when a pot turns hot or has work, or a discovery is due.
 * Version: 0.1.0
 * Sprint:  52 (lane qs: the fix round)
 */
import { CakeState, Format, Status, type ChainTime, type GlobalConfig } from "@brot/sdk/read";

import { cakeDecidable, isPriceSource, missingRecords } from "./cake-rules";
import { readPots, type PotAt, type PotObserve, type PotScan } from "./pot-chain";
import { finalMoment } from "./pot-plan";

/** A pot's price records are near this many seconds before their moment [PROP]: one cycle's worth, twice over, and the program's own slack. */
export const NEAR_SECS = 120n;
/** A cached list of quiet pots is read again after this long, whatever the clock says (a cancel, an act of the team) [PROP]. */
export const QUIET_REREAD_MS = 600_000;

export type PotTurn = {
  /** A step is due or near: the cycle keeps its cadence. */
  hot: boolean;
  /** The pot has work (final, settling) but may be waiting: the cadence follows the last run (pace.ts). */
  work: boolean;
  /** Chain seconds of the next turn on the clock, when one is ahead. */
  turn: bigint | null;
};

const HOT: PotTurn = { hot: true, work: false, turn: null };

/** Whether an Open pot's whole question reads Pyth prices and nothing else (so its duties are its records' moments). */
function pricesOnly(at: PotAt): boolean {
  const cake = at.cake!;
  if (cake.format === Format.Race || cake.format === Format.When) return false;
  const count = Math.min(cake.subjectCount, cake.subjects.length);
  return count > 0 && cake.subjects.slice(0, count).every((s) => isPriceSource(s.source));
}

/** One pot's turn at `chain`'s time. Never throws: whatever cannot be told is hot. */
export function potTurn(at: PotAt, chain: ChainTime): PotTurn {
  try {
    const now = chain.unixTimestamp;
    const { pot, cake } = at;
    if (cake === null || cake === undefined || pot === undefined) return HOT;
    if (pot.status === Status.Open) {
      if (cake.state !== CakeState.Open || !pricesOnly(at)) return HOT;
      if (cakeDecidable(cake, now, chain.epoch, true, chain.slot)) return HOT;
      const missing = missingRecords(cake, now, chain.epoch, true);
      if (missing.length === 0) return HOT;
      let next: bigint | null = null;
      for (const m of missing) {
        if (m.at === undefined || m.window !== "later") return HOT; // due, lapsed or with no moment of its own: work now
        const turn = m.at - NEAR_SECS;
        if (turn <= now) return HOT;
        next = next === null || turn < next ? turn : next;
      }
      return { hot: false, work: false, turn: next };
    }
    if (pot.status === Status.InReview || pot.status === Status.Contested) {
      if (finalMoment(at, chain) !== null) return { hot: false, work: true, turn: null };
      const ends = pot.status === Status.InReview ? pot.reviewEndsAt : 0n;
      return { hot: false, work: false, turn: ends > now ? ends : null };
    }
    return { hot: false, work: true, turn: null }; // Settling or Settled: the payments, the close
  } catch {
    return HOT;
  }
}

/** What the pots ask of the pace: whether one is hot, whether one has work, and the clock's next turns. */
export function potsPace(pots: readonly PotAt[] | null | undefined, chain: ChainTime) {
  const turns = (pots ?? []).map((at) => potTurn(at, chain));
  return {
    hot: turns.some((t) => t.hot),
    work: turns.some((t) => t.work),
    turns: turns.flatMap((t) => (t.turn === null ? [] : [t.turn])),
  };
}

export type PotsCache = { pots: PotAt[]; atMs: number } | null;

/**
 * Whether the cycle reads the pots' batch (and discovery) now: always when nothing is cached, a discovery is due, a pot is hot or has
 * work, or the cache is `QUIET_REREAD_MS` old; otherwise the cached list stands. A cycle in which nothing is due reads no pot.
 */
export function potsReadDue(cache: PotsCache, o: { nowMs: number; discoverAtMs: number; chain: ChainTime }): boolean {
  if (cache === null || o.nowMs >= o.discoverAtMs || o.nowMs - cache.atMs >= QUIET_REREAD_MS) return true;
  const { hot, work } = potsPace(cache.pots, o.chain);
  return hot || work || cache.pots.length === 0;
}

/** The cycle's pots: the cached list while `potsReadDue` says nothing is due, else a read (discovery included) that refreshes it. */
export async function readPotsCached(
  rpc: Parameters<typeof readPots>[0],
  scan: PotScan,
  config: GlobalConfig | null,
  nowMs: number,
  chain: ChainTime,
  observe?: PotObserve,
): Promise<PotAt[]> {
  if (!potsReadDue(scan.quiet ?? null, { nowMs, discoverAtMs: scan.nextAt, chain })) return scan.quiet!.pots;
  const pots = await readPots(rpc, scan, config, nowMs, observe);
  scan.quiet = { pots, atMs: nowMs };
  return pots;
}
