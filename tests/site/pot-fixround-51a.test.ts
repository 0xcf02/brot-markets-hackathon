/**
 * Purpose: fix round item 1 of Sprint 51 (lane qw): an F9 question on the Clock is open from its birth and locks when the Clock
 *          reaches its own target (the slot or the epoch N), by the SDK's one rule; F5's epoch-end lock stays for ranges only. The
 *          page and `checkPotJoin` read the same function.
 *          Filter: `bun test tests/ -t "an F9 Clock question"`.
 * Version: 0.1.0
 * Sprint:  51 (lane qw, the fix round)
 */
import { describe, expect, test } from "bun:test";

import * as R from "@brot/sdk/read";

import { closeOf } from "../../app/features/pot/model-parts";
import { potPageModel } from "../../app/features/pot/model";
import { POT_COPY } from "../../app/features/pot/copy";
import { potOf, OPENS } from "./pot-fixtures";
import { cakeOfNew } from "./pot-new-fixtures";

const when = (field: number): R.Cake => {
  // The program stores epoch_end 0 for every F9 question (`shape_values::when`); the fixture's sample bytes do not.
  const cake = whenBase(field);
  return { ...cake, content: { ...cake.content, epochEnd: 0n } };
};
const whenBase = (field: number) =>
  cakeOfNew({
    format: R.Format.When,
    symbols: ["Crypto.SOL/USD"],
    clock: true,
    field,
    answers: 3,
    bounds: [OPENS + 86_400n],
    threshold: field === 0 ? 530_000_000n : 0n,
    epochStart: field === 1 ? 1_124n : 0n,
  });
const chain = (slot: bigint, epoch: bigint): R.ChainTime => ({ slot, epoch, unixTimestamp: OPENS + 100n });
const pageAt = (cake: R.Cake, c: R.ChainTime) =>
  potPageModel({ pot: potOf({ money: [0n, 0n, 0n] }), cake, chain: c });

describe("an F9 Clock question's page", () => {
  test("a slot question is open before its slot and locked at it (the SDK's rule)", () => {
    const cake = when(0);
    const before = pageAt(cake, chain(529_999_999n, 1_000n));
    expect(before.state.state).toBe("Open");
    expect(before.answers[0]!.join).not.toBeNull();
    expect(before.closeLine).toContain(POT_COPY.closeLock);
    const at = pageAt(cake, chain(530_000_000n, 1_000n));
    expect(at.state.state).toBe("Closed");
    expect(at.state.closedBecause).toBe("locked");
    expect(at.closeLine).toBe(POT_COPY.locked);
    // The same rule the SDK refuses a join by.
    expect(R.clockLockReached(cake, chain(529_999_999n, 1_000n))).toBe(false);
    expect(R.clockLockReached(cake, chain(530_000_000n, 1_000n))).toBe(true);
  });

  test("an epoch question is open before its epoch (with epoch_end 0) and locked at it", () => {
    const cake = when(1);
    expect(cake.content.epochEnd).toBe(0n);
    const before = pageAt(cake, chain(1n, 1_123n));
    expect(before.state.state).toBe("Open");
    expect(before.answers[0]!.join).not.toBeNull();
    const at = pageAt(cake, chain(1n, 1_124n));
    expect(at.state.state).toBe("Closed");
    expect(at.answers[0]!.join).toBeNull();
  });

  test("an F5 question keeps its epoch-end lock and nothing else locks", () => {
    const ranges = cakeOfNew({
      format: R.Format.Ranges,
      symbols: ["Crypto.SOL/USD"],
      clock: true,
      answers: 3,
      bounds: [1n, 2n],
    });
    const f5 = { ...ranges, content: { ...ranges.content, epochEnd: 705n } };
    expect(R.clockLockReached(f5, chain(1n, 704n))).toBe(false);
    expect(R.clockLockReached(f5, chain(1n, 705n))).toBe(true);
    const price = cakeOfNew({ format: R.Format.MultipleChoice, answers: 3 });
    expect(R.clockLockReached(price, chain(10n ** 12n, 10n ** 6n))).toBe(false);
  });

  test("an F9 epoch question's close line projects its own epoch, a slot question's names the lock", () => {
    const pace: R.EpochPace = { epochStartTimestamp: OPENS - 40_000n, epochSchedule: R.MAINNET_EPOCH_SCHEDULE };
    const now = chain(432_000n * 1_000n + 100n, 1_000n);
    // A slot question: no projection, the lock named.
    expect(closeOf(when(0), OPENS + 5_000n, now, pace)).toContain(POT_COPY.closeLock);
    // An epoch question not yet at its epoch: the earlier of the pot's close and the projected start of the epoch.
    const projected = R.projectedStart(1_124n, now, pace);
    const early = projected < OPENS + 5_000n ? projected : OPENS + 5_000n;
    expect(closeOf(when(1), OPENS + 5_000n, now, pace)).toBe(`${POT_COPY.closeLabel}: ${R.formatUtc(early)}`);
    expect(closeOf(when(1), OPENS + 5_000n, chain(1n, 1_124n), pace)).toBe(POT_COPY.locked);
  });
});
