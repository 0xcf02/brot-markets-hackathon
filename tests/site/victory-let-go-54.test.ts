/**
 * Purpose: two leftovers of the let-go closed (Sprint 54, the Sprint 53 delta red team's L5 and L6). L6 (live code): the campaigns' lookup
 *          (`closedLookup`) sends no second GET, the one naming the campaign, once the look was let go of while the first list was on its
 *          way; counted with `fetch` replaced by a counter, so nothing leaves this process. L5: a pots' look cut by the let-go while its LAST
 *          entry was looked up judges nothing and remembers nothing for the tab, so a hedge (an entry on a losing answer and one on the
 *          winner, which "never scores") is not announced as a win at the next whole look in the same tab. Needs no binary.
 *          Filter: `bun test tests/ -t "the let-go leftovers"`.
 * Version: 0.1.0
 * Sprint:  54 (lane qw)
 */
import { afterEach, describe, expect, test } from "bun:test";

import { closedLookup } from "../../app/features/victory/find-wins";
import { findPotWins, forgetNoWins, type PotPaid } from "../../app/features/victory/pot-wins";
import { PotSummarySchema } from "@brot/sdk/schemas";
import { ADDR, OTHER, summary } from "./pot-list-fixtures";

const realFetch = globalThis.fetch;
afterEach(() => {
  globalThis.fetch = realFetch;
  forgetNoWins();
});

describe("the let-go leftovers", () => {
  /** `fetch` replaced: records every GET of the read API, answers an empty page after `delayMs`, and lets `onFirst` run when the first is on its way. */
  function fakeApi(delayMs: number, onFirst: () => void = () => undefined) {
    const urls: string[] = [];
    globalThis.fetch = (async (url: unknown) => {
      urls.push(String(url).replace(/^https?:\/\/[^/]+/, ""));
      if (urls.length === 1) onFirst();
      await new Promise((r) => setTimeout(r, delayMs));
      return new Response(JSON.stringify({ items: [], next_offset: null }), {
        status: 200,
        headers: { "content-type": "application/json" },
      });
    }) as typeof fetch;
    return urls;
  }

  test("L6: the campaigns' lookup asks the campaign's own list only while the look is held", async () => {
    // The control: nobody let go, the first list holds no such campaign, so the lookup asks for the campaign's own list: two GETs.
    let urls = fakeApi(5);
    expect(await closedLookup()(OTHER)).toBeNull();
    expect(urls).toHaveLength(2);
    expect(urls[1]).toContain(`campaign=${OTHER}`);
    // The wallet leaves while the first list is on its way: the second GET is not sent.
    let gone = false;
    urls = fakeApi(30, () => void (gone = true));
    expect(await closedLookup(() => gone)(OTHER)).toBeNull();
    expect(urls).toHaveLength(1);
    expect(urls[0]).not.toContain(`campaign=${OTHER}`);
    // A look held to its end (the default `gone`) is unchanged.
    urls = fakeApi(5);
    await closedLookup(() => false)(OTHER);
    expect(urls).toHaveLength(2);
  });

  test("L5: a look let go on its LAST entry judges nothing and remembers no 'no win'; the next whole look finds a hedge no win", async () => {
    const pot = PotSummarySchema.parse(
      summary({
        phase: "closed",
        settle_mode: "Split",
        winners: [0],
        house_demo: false,
        closed_slot: "900",
        closed_at: "1800700000",
      }),
    );
    // A hedge: one wallet, one opening, an entry on a losing answer (nothing back) and one on the winning answer (+100): never a win.
    const entry = (answer: number, back: bigint, net: bigint) =>
      ({
        id: `sig${answer}:${pot.pot}:800:${answer}`,
        pot: pot.pot,
        answer,
        back,
        net,
        slot: 800n,
        blockTime: 1_800_650_000,
        key: { signature: `s${answer}`, ix: 0, inner: 0 },
      }) as unknown as PotPaid;
    const paid = [entry(1, 0n, -50n), entry(0, 200n, 100n)];
    const whole = (async () => pot) as never;
    expect((await findPotWins({ paid, missed: 0 }, ADDR, whole, () => true)).wins).toHaveLength(0);
    forgetNoWins();
    let gone = false;
    let n = 0;
    // `sharedPotLookup`'s shape since Sprint 53: once the look is gone a lookup answers null.
    const cut = (async () => {
      n += 1;
      if (n === 2) {
        gone = true;
        return null;
      }
      return pot;
    }) as never;
    const first = await findPotWins(
      { paid, missed: 0 },
      ADDR,
      cut,
      () => true,
      () => gone,
    );
    expect(first).toEqual({ wins: [], complete: false });
    // The wallet connects again in the same tab: the opening was not judged, so a whole look is the rule's: a hedge is no win.
    const second = await findPotWins({ paid, missed: 0 }, ADDR, whole, () => true);
    expect([second.wins, second.complete]).toEqual([[], true]);
  });
});
