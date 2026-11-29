/**
 * Purpose: three SDK mirrors held to the program's order again (Sprint 53, the Sprint 52 delta red team L1, L2 and L10): `cakeVoidNow` names a
 *          typed guess's non-positive measure only AFTER the stale and exponent marks and the lapsed records, as `judge_pot` does (and a level
 *          format's baseline is not waited for); `radiusVerdict` answers `Confirmed` on a zero weighted total inside the function, as the
 *          program's `radius_verdict` does; `raceVoidNow` invents no void for a Cake passed without its records or its book's close.
 *          Needs no binary. Filter: `bun test tests/ -t "the mirrors of Sprint 53"`.
 * Version: 0.1.0
 * Sprint:  53 (lane qw)
 */
import { describe, expect, test } from "bun:test";

import * as R from "@brot/sdk/read";

import { cakeOf, OPENS } from "../site/pot-fixtures";

const E8 = 100_000_000n;
const DEADLINE = OPENS + 604_800n;

/** A typed guess's Cake with its measure recorded as `measure`, optionally marked. */
function guessCake(o: { measure: bigint; stale?: number; exponent?: number; recorded?: boolean }): R.Cake {
  const base = cakeOf({ format: R.Format.Guess, symbols: ["Crypto.SOL/USD"], answers: 0 });
  const reserved = Uint8Array.from(base.reserved);
  reserved.set([(o.stale ?? 0) & 255, 0, 0, 0], 0);
  reserved.set([(o.exponent ?? 0) & 255, 0, 0, 0], 4);
  return {
    ...base,
    reserved,
    priceGraceSecs: 600,
    recorded: o.recorded === false ? 0 : R.recordBit(0, "measure"),
    records: base.records.map((r, i) => (i === 0 ? { ...r, measure: o.measure } : r)),
    content: { ...base.content, deadlineAt: DEADLINE },
  };
}

describe("the mirrors of Sprint 53", () => {
  test("L1: a guess measured at or below zero is StaleFeed, but a stale mark, a changed exponent or a lapsed record outranks it", () => {
    const now = DEADLINE + 30n;
    expect(R.cakeVoidNow(guessCake({ measure: 0n }), now, 0n)).toBe(R.VoidReason.StaleFeed);
    expect(R.cakeVoidNow(guessCake({ measure: -5n * E8 }), now, 0n)).toBe(R.VoidReason.StaleFeed);
    expect(R.cakeVoidNow(guessCake({ measure: 120n * E8 }), now, 0n)).toBeNull();
    // The program's order: the changed exponent is named before a measure at zero (the old mirror said StaleFeed).
    expect(R.cakeVoidNow(guessCake({ measure: 0n, exponent: 1 }), now, 0n)).toBe(R.VoidReason.ExponentChanged);
    expect(R.cakeVoidNow(guessCake({ measure: 0n, stale: 1 }), now, 0n)).toBe(R.VoidReason.StaleFeed);
    expect(R.cakeVoidNow(guessCake({ measure: 0n, stale: 1, exponent: 1 }), now, 0n)).toBe(R.VoidReason.StaleFeed);
    // A measure never recorded is a wait inside the grace and a missed window after it, whatever the zero in its slot says; the missing
    // baseline of a level format is never waited for.
    const grace = BigInt(guessCake({ measure: 0n }).priceGraceSecs);
    const missing = guessCake({ measure: 0n, recorded: false });
    expect([R.cakeVoidNow(missing, DEADLINE + grace, 0n), R.cakeVoidNow(missing, DEADLINE + grace + 1n, 0n)]).toEqual([
      null,
      R.VoidReason.MissedWindow,
    ]);
    // Past the 30-day limit the backstop outranks everything.
    expect(R.cakeVoidNow(guessCake({ measure: 0n, exponent: 1 }), DEADLINE + R.CAKE_RESOLVE_LIMIT_SECS + 1n, 0n)).toBe(
      R.VoidReason.MissedWindow,
    );
  });

  test("L2: radiusVerdict on a zero total of counting wallets is Confirmed, with empty sums; a book that disagrees with itself still refuses", () => {
    const empty = R.emptyGuessSums();
    expect(R.radiusVerdict(empty, 0)).toBe("Confirmed");
    expect(() => R.radiusVerdict({ ...empty, countWithin: 1 }, 0)).toThrow();
    expect(R.radiusVerdict(empty, 5)).toBe("TooSmall");
  });

  test("L10: a race Cake passed without its records or its book's close has no void invented for it", () => {
    const plain = cakeOf({ format: R.Format.Race, symbols: ["Crypto.BTC/USD", "Crypto.SOL/USD"], answers: 3 });
    const base = {
      ...plain,
      priceGraceSecs: 600,
      recorded: 0,
      reserved: new Uint8Array(plain.reserved.length),
      content: { ...plain.content, deadlineAt: DEADLINE },
    };
    const bare = { ...base, records: undefined, bookClosesAt: undefined } as never;
    const late = DEADLINE + 3_600n;
    // The control: with its records and its book the same Cake, an hour past the deadline with no liveness recorded, is a missed window.
    expect(R.raceVoidNow({ ...base, bookClosesAt: DEADLINE - 1n } as never, late)).toBe(R.VoidReason.MissedWindow);
    expect(R.raceVoidNow(bare, late)).toBeNull();
    expect(R.raceVoidNow({ ...base, records: undefined } as never, late)).toBeNull();
    expect(R.raceVoidNow({ ...base, bookClosesAt: undefined } as never, late)).toBeNull();
    // The backstop needs neither.
    expect(
      R.raceVoidNow(
        { ...base, records: undefined, bookClosesAt: undefined } as never,
        DEADLINE + R.CAKE_RESOLVE_LIMIT_SECS + 1n,
      ),
    ).toBe(R.VoidReason.MissedWindow);
  });
});
