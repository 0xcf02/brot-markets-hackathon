/**
 * Purpose: what the Cake runner knows of a pot that the chain does not say, given to the pace (Sprint 53, lane qs; red team H1 of Sprint 52's
 *          delta and I2; the fix round's H1, decision D27): the chain second until which the pot's own duties wait, so the cycle neither runs at
 *          15 s for it nor reads its list every minute. From the keeper's memory and no read, never throwing (a pot it cannot tell about is not
 *          waiting):
 *          - a guess pot in its passes that spent today's bound, or that the day's call budget holds (guess-budget.ts), waits for the next UTC
 *            midnight;
 *          - an open pot whose Cake is in a back-off (its try `cake:`, and, once the question is decidable, its resolution `resolve:` and its
 *            guess claim `claim:`) waits for that back-off to end;
 *          - an open pot whose every DUE record cannot be tried waits too (the fix round: before it, a record that kept failing held the pot hot
 *            for the whole price grace, 24 hours by default, 11,908 calls a day for one pot): a record is in its own back-off (`price:`, `stamprec:`,
 *            `clockrec:`, `poolrec:`: the keys the duties set), which it waits out; or it can never be tried (no Pyth service key, KEEPER_CAKE=off, a
 *            feed the devnet build does not record), which it waits out to the end of the record's window. A due record with no back-off, or of a
 *            kind whose key is not known here, is a try due: the pot is not waiting. A curve that did not graduate is the by-design case: the
 *            program refuses its stamp, the stamp's try backs off (1 minute doubling to 30), and the pot costs the idle day plus about 50 tries.
 * Version: 0.2.0 (the fix round: the records' own back-offs and the liveness records; 0.1.0)
 * Sprint:  53 (lane qs)
 */
import { CakeState, Format, Status, type ChainTime } from "@brot/sdk/read";

import { isCounterSource } from "./cake-counters";
import { counterKey } from "./cake-counter-duty";
import type { CakeDutyDeps } from "./cake-duty";
import {
  cakeDecidable,
  feedHex,
  isClockSource,
  isPoolSource,
  isPriceSource,
  isStampSource,
  missingRecords,
  type Missing,
} from "./cake-rules";
import { atBound, nextDay } from "./guess-budget";
import type { PotAt } from "./pot-chain";
import type { Waiting } from "./pot-pace";
import { liveMissing } from "./race-live";

type Deps = Pick<CakeDutyDeps, "memory" | "price" | "backstopOnly" | "recordable">;

/** The key of the duty's own back-off for a due record, or null for a kind whose key this file does not know (never waited for). */
function recordKey(at: PotAt, m: Missing): string | null {
  const [cake, tail] = [at.cakeAt, `${m.subject}:${m.what}`];
  if (isPriceSource(m.source)) return `price:${cake}:${tail}`; // cake-moments.ts's itemKey, a liveness record's too
  if (isStampSource(m.source)) return at.cake!.format === Format.Race ? null : `stamprec:${cake}:${m.subject}`;
  if (isClockSource(m.source)) return `clockrec:${cake}:${tail}`;
  if (isCounterSource(m.source)) return counterKey(cake); // Sprint 55: one record of every counter subject
  return isPoolSource(m.source) ? `poolrec:${cake}:${tail}` : null;
}

/** Whether a due price record can never be tried: no service key, the duties off, or a feed the devnet build does not record. */
const untriable = (deps: Deps, m: Missing): boolean =>
  isPriceSource(m.source) &&
  (deps.price === null || deps.backstopOnly === true || (deps.recordable != null && !deps.recordable.has(feedHex(m.feedId!))));

/**
 * The chain second until which every due record of the open pot waits, or null when one is to be tried (or there is none). `here`: this
 * machine's clock, in which the back-offs are kept.
 */
function recordsWait(deps: Deps, at: PotAt, now: bigint, epoch: bigint, here: number): bigint | null {
  const cake = at.cake!;
  const due = [...missingRecords(cake, now, epoch, true), ...liveMissing(cake, now, true)].filter((m) => m.window === "due");
  let until: bigint | null = null;
  for (const m of due) {
    let end: bigint;
    if (untriable(deps, m)) {
      if (m.lastAt === undefined) return null;
      end = m.lastAt + 1n; // the window's end: nothing can be done before it
    } else {
      const key = recordKey(at, m);
      const retry = key === null ? null : deps.memory.retryAt(key);
      if (retry === null || retry <= here) return null; // a try is due
      end = now + BigInt(Math.ceil((retry - here) / 1_000));
    }
    until = until === null || end < until ? end : until;
  }
  return until;
}

export function potWaiting(deps: Deps, nowMs: () => number): Waiting {
  const memory = deps.memory;
  return (at: PotAt, chain: ChainTime): bigint | null => {
    try {
      const now = chain.unixTimestamp;
      if (atBound(memory, at, chain)) return nextDay(now);
      const cake = at.cake;
      if (at.pot.status !== Status.Open || cake === null || cake.state !== CakeState.Open) return null;
      const decidable = cakeDecidable(cake, now, chain.epoch, true, chain.slot);
      const keys = [`cake:${at.cakeAt}`, ...(decidable ? [`resolve:${at.cakeAt}`, `claim:${at.cakeAt}`] : [])];
      const [here, ends] = [nowMs(), keys.map((k) => memory.retryAt(k))];
      const last = Math.max(...ends.map((e) => e ?? 0));
      if (last > here) return now + BigInt(Math.ceil((last - here) / 1_000));
      return decidable ? null : recordsWait(deps, at, now, chain.epoch, here);
    } catch {
      return null;
    }
  };
}
