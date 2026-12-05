/**
 * Purpose: the keeper records a race's LIVENESS at its deadline, on LiteSVM against lane qp's program (Sprint 52's fix round, decision 10;
 *          interface PART B `afc776c3`): a race on BTC and SOL that nobody touched is, after its deadline, given one `cake_record` of `what` 5
 *          for each price subject by the keeper (the first update at or after the deadline, posted, then recorded), is not decidable before
 *          its book closes, and then resolves "none" and pays to the last unit. Without the records (a keeper with no Pyth service key) it
 *          is NOT resolved at the book's close (`NotResolvableYet`, the keeper does not even try: it alerts the missing key) and, once the
 *          price grace is over, resolves as a technical failure (`MissedWindow`: everything back, the opening fee included).
 *          Needs the SBF build (the devnet one).
 * Version: 0.1.0
 * Sprint:  52 (lane qs: the fix round)
 */
import { describe, expect, test } from "bun:test";
import { Status, VoidReason } from "@brot/sdk/read";

import { readCake, cakeLive } from "../../../tests/brot/questions-cake-read";
import { minuteOf } from "../../../tests/brot/questions-cake-flow";
import { FEEDS } from "../../../tests/brot/questions-cake-kit";
import { book, clockAt, E8, installLive, raceAsk } from "../../../tests/brot/questions-new-kit";
import { joinPot } from "../../../tests/brot/questions-pot-flow";
import { ask, FIXTURE, openPot, PotFormat, potWorld, readPot } from "../../../tests/brot/questions-pot-kit";
import { gone, total } from "../../../tests/brot/questions-pot-settle-kit";
import { expectOk, fundedWallet } from "../../../tests/brot/setup";
import { potKeeperOn } from "./kit/pot-keeper";
import { hermesByHex } from "./kit/race-fixture";

const FORMATS = (1 << 2) | (1 << PotFormat.Race);
const LOW = 119n * E8; // SOL's target is US$140: never touched
const PRICE = { BTC: 85_000n * E8, SOL: LOW } as const;

async function opened() {
  const w = await potWorld({ formats: FORMATS });
  const name = (is: (f: "BTC") => boolean) => (is("BTC") ? "BTC" : "SOL");
  const k = await potKeeperOn(w, { priceAt: (fixture) => PRICE[name((f) => fixture === FIXTURE[f])] });
  const service = hermesByHex((hex) => PRICE[name((f) => hex === FEEDS[f].id)]);
  k.deps.price = { hermes: service.client } as never;
  const live = await installLive(w, ["BTC", "SOL"]);
  const people = [await fundedWallet(w, 1_000n), await fundedWallet(w, 1_000n)];
  const wallets = [w.creator.address, ...people.map((p) => p.address)];
  const before = await total(w, wallets, [], false);
  const a = raceAsk(ask(w).deadlineAt, { feeds: ["BTC", "SOL"], targets: [100_000n * E8, 140n * E8], percent: false, usdc: false });
  const at = await openPot(w, a, "paid", { extra: live });
  expectOk(at.sent);
  const pot = readPot(w, at.pot);
  expectOk(await joinPot(w, people[0]!, at, 0, 1_000_000_000n, { live }));
  expectOk(await joinPot(w, people[1]!, at, 1, 2_000_000_000n, { live }));
  return { w, k, at, wallets, before, accounts: [at.pot, at.vault, at.cake, at.question], deadline: pot.deadline_at as bigint, opens: minuteOf(pot.opens_at as bigint) };
}

describe("the keeper records a race's liveness", () => {
  test("a race nobody touched: both subjects proven alive after the deadline, resolved \"none\" at the book's close, paid to the last unit", async () => {
    const o = await opened();
    const { w, k, at } = o;
    clockAt(w, o.deadline - 120n);
    await k.cycle(); // the scan reads the minutes; nothing is due before the deadline
    expect(cakeLive(w, at.cake).made).toBe(0);
    clockAt(w, o.deadline + 10n);
    await k.cycle();
    const live = cakeLive(w, at.cake);
    expect([live.made, live.stale, live.exponentChanged]).toEqual([0b11, 0, 0]); // one record each, nothing else in the reserve's masks
    expect(book(w, at).info).toBe(0n); // no touch: the book was never written
    expect(readPot(w, at.pot).status).toBe(Status.Open); // the book is still open: not resolved yet
    clockAt(w, book(w, at).closes);
    expect((await k.cycle()).report.resolved).toBe(1);
    expect(readPot(w, at.pot)).toMatchObject({ status: Status.InReview, void_reason: VoidReason.None });
    clockAt(w, (readPot(w, at.pot).review_ends_at as bigint) + 1n);
    for (let run = 0; run < 8 && !gone(w, at.pot); run++) await k.cycle();
    for (const account of o.accounts) expect(gone(w, account)).toBe(true);
    expect(await total(w, o.wallets, o.accounts, false)).toEqual(o.before);
    expect(k.alerts.filter((a) => a.startsWith("pot_step_spent") || a.startsWith("cake_grace"))).toEqual([]);
  }, 180_000);

  test("without the records (no Pyth service key) the race is not resolved at its book's close, and voids MissedWindow once the grace is over", async () => {
    const o = await opened();
    const { w, k, at } = o;
    k.deps.price = null; // the keeper cannot read the service
    clockAt(w, book(w, at).closes);
    expect((await k.cycle()).report.resolved).toBe(0); // the program would say NotResolvableYet: the keeper does not even send it
    expect(readPot(w, at.pot).status).toBe(Status.Open);
    expect(k.alerts.some((a) => a.startsWith("cake_feed_unfetchable"))).toBe(true); // a person is told the key is missing
    const grace = BigInt(readCake(w, at.cake).price_grace_secs as number | bigint);
    clockAt(w, o.deadline + grace);
    expect((await k.cycle()).report.resolved).toBe(0); // the grace's last second is still inside the window
    clockAt(w, o.deadline + grace + 1n);
    expect((await k.cycle()).report.resolved).toBe(1);
    expect(readPot(w, at.pot)).toMatchObject({ status: Status.InReview, void_reason: VoidReason.MissedWindow });
  }, 180_000);
});
