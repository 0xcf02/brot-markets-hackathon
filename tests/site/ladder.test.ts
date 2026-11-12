/**
 * Purpose: a campaign's ladder (catalogue V2 and P5): two further targets on its side and the other way, each a link the
 *          creation box's prefill reads back into the same draft (asset or pool, direction, target, deadline), with no
 *          amount; and the campaigns that ask the same question at another target. Filter:
 *          `bun test tests/ -t "a campaign's ladder"`.
 * Version: 0.1.0
 * Sprint:  catalogue V2 and P5
 */
import { describe, expect, test } from "bun:test";

import { siblingsOf, rungsOf, priceInput } from "../../app/features/ladder/rungs";
import { prefillOf } from "../../app/features/open-campaign/prefill";
import { EMPTY_DRAFT } from "../../app/features/open-campaign/draft";

const BTC = "e62df6c8b4a85fe1a67db44dc12de5db330f7ac66b72dc658afedf0f4a415b43";
const POOL = "FJk9sajdc2Q4heRPPu3yLzkmf2ZByZkpiHQLv9e2bn5A";
const query = (href: string) => Object.fromEntries(new URL(href, "https://v5.brot.markets").searchParams);

describe("a campaign's ladder", () => {
  test("a price campaign: two further targets, then the other way around the price now", () => {
    // BTC/USD at exponent -8: target $110,000, price now $100,000, above.
    const rungs = rungsOf({
      kind: "price",
      above: true,
      target: 11_000_000_000_000n,
      exponent: -8,
      subject: BTC,
      now: 10_000_000_000_000n,
      deadlineAt: 1_800_000_000n,
    });
    expect(rungs.map((r) => [r.kind, r.above, r.text])).toEqual([
      ["further", true, "115500"],
      ["further", true, "121000"],
      ["other-way", false, "90000"],
    ]);
    const draft = prefillOf(query(rungs[2].href)).draft;
    expect(draft).toEqual({
      ...EMPTY_DRAFT,
      kind: "price",
      feedHex: BTC,
      direction: "below",
      target: "90000",
      deadline: { at: 1_800_000_000n },
    });
    expect(draft.usd).toBe(EMPTY_DRAFT.usd); // a link never names the amount
  });

  test("a pool-average campaign: rungs per token in the pool's quote, none before its unit is read", () => {
    const base = {
      kind: "average" as const,
      above: false,
      target: 1n << 31n, // 0.0005 SOL per token of 6 decimals
      exponent: 0,
      subject: POOL,
      now: null,
      deadlineAt: 1_800_000_000n,
    };
    expect(rungsOf(base)).toEqual([]);
    const rungs = rungsOf({ ...base, unit: { quote: "SOL", quoteDecimals: 9, baseDecimals: 6 } });
    expect(rungs.map((r) => r.text)).toEqual(["0.000475", "0.00045"]);
    expect(prefillOf(query(rungs[0].href)).draft).toMatchObject({ kind: "average", account: POOL, direction: "below" });
  });

  test("a small price keeps six significant digits, never an exponent", () => {
    expect(priceInput(1_234_567n, -13)).toBe("0.000000123457");
    expect(priceInput(12_345_678n, -2)).toBe("123456.78");
  });

  test("siblings ask the same question: same kind, account and deadline, not itself", () => {
    const card = (address: string, deadlineAt: bigint, kind = "PriceTouch", metricAccount = "A") => ({
      address,
      kind,
      metricAccount,
      deadlineAt,
    });
    const cards = [
      card("self", 10n),
      card("x", 10n),
      card("y", 11n),
      card("z", 10n, "SupplyAtMost"),
      card("w", 10n, "PriceTouch", "B"),
    ];
    expect(siblingsOf(cards, card("self", 10n)).map((c) => c.address)).toEqual(["x"]);
  });
});
