/**
 * Purpose: what the Cake runner knows of a pot that the chain does not say, given to the pace (Sprint 53, lane qs; red team H1 of Sprint 52's
 *          delta and I2): the chain second until which the pot's own duties wait, so the cycle neither runs at 15 s for it nor reads its
 *          list every minute. Two cases, both from the keeper's memory and no read: a guess pot in its passes that has spent today's bound
 *          (guess-budget.ts) waits for the next UTC midnight; an open pot whose Cake is in a back-off (its try `cake:`, and, once the
 *          question is decidable, its resolution `resolve:` and its guess claim `claim:`) waits for that back-off to end. Pure apart from
 *          the memory it reads; never throws (a pot it cannot tell about is not waiting). A third case (L4): with no Pyth service key a due price
 *          record cannot be tried, so the pot waits for the window to end instead of holding the cycle hot for it.
 * Version: 0.1.0
 * Sprint:  53 (lane qs)
 */
import { CakeState, Status, type ChainTime } from "@brot/sdk/read";

import type { CakeDutyDeps } from "./cake-duty";
import { cakeDecidable, isPriceSource, missingRecords } from "./cake-rules";
import { atBound, nextDay } from "./guess-budget";
import type { PotAt } from "./pot-chain";
import type { Waiting } from "./pot-pace";

export function potWaiting(deps: Pick<CakeDutyDeps, "memory" | "price" | "backstopOnly">, nowMs: () => number): Waiting {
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
      // Without Pyth's service key a due price record cannot be tried (L4): the pot is not hot for it, it waits for the record's window to end.
      if (deps.price !== null || deps.backstopOnly === true || decidable) return null;
      const due = missingRecords(cake, now, chain.epoch, true).filter((m) => m.window === "due");
      return due.length > 0 && due.every((m) => isPriceSource(m.source) && m.lastAt !== undefined)
        ? due.map((m) => m.lastAt!).reduce((a, b) => (b < a ? b : a)) + 1n
        : null;
    } catch {
      return null;
    }
  };
}
