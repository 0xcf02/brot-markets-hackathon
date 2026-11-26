/**
 * Purpose: what the keeper reads and sends of the pots (Sprint 50, lane qs, split out of pot-keeper.test.ts): with the
 *          settlement off the Cake is recorded and resolved and nothing is paid; an idle chain costs no pot read between two
 *          discoveries and a chain with no pot format none; one pot whose reads fail never stops another. On LiteSVM with
 *          the binary.
 * Version: 0.1.0
 * Sprint:  50 (lane qs)
 */
import { describe, expect, test } from "bun:test";
import { Status } from "@brot/sdk/read";

import { later } from "../../../tests/brot/questions-cake-flow";
import { ask, openPot, potWorld, readPot } from "../../../tests/brot/questions-pot-kit";
import { gone } from "../../../tests/brot/questions-pot-settle-kit";
import { expectOk, setTime } from "../../../tests/brot/setup";
import { potKeeperOn } from "./kit/pot-keeper";
import { opened, toReview } from "./kit/pot-life";

describe("what the keeper reads and sends", () => {
  test("with the settlement off the Cake is recorded and resolved, and nothing of the pot is paid", async () => {
    const l = await opened(false, { settle: false });
    await toReview(l);
    setTime(l.w.client, (readPot(l.w, l.at.pot).review_ends_at as bigint) + 1n);
    const { pots } = await l.k.cycle();
    expect(pots).toBeNull();
    expect(readPot(l.w, l.at.pot)).toMatchObject({ status: Status.InReview, joins_tallied: 0 });
  }, 120_000);

  test("an idle chain costs no pot read between two discoveries, and a chain with no pot format none at all", async () => {
    const on = await potWorld();
    const busy = await potKeeperOn(on, { stepMs: 60_000 });
    const programReads = (k: typeof busy) => k.chain.calls.filter((c) => c === "getProgramAccounts").length;
    await busy.cycle();
    const afterFirst = programReads(busy);
    for (let i = 0; i < 5; i++) await busy.cycle();
    // The campaigns' listing every cycle, the pots' discovery once for the first hour.
    expect(programReads(busy) - afterFirst).toBe(5);
    expect(busy.chain.calls.filter((c) => c === "getMultipleAccounts").length).toBeLessThanOrEqual(6);
    const off = await potKeeperOn(await potWorld({ formats: 0b11 }), { stepMs: 60_000 });
    for (let i = 0; i < 3; i++) await off.cycle();
    expect(programReads(off)).toBe(3);
  }, 120_000);

  test("one pot whose reads fail never stops another, and the failed one is tried again", async () => {
    const l = await opened(false);
    // A second pot, in USDC (another question), with no entry: nothing of it needs a listing.
    const second = await openPot(l.w, ask(l.w, { usdc: true }));
    expectOk(second.sent);
    later(l.w, 10n);
    await l.k.cycle();
    setTime(l.w.client, (readPot(l.w, l.at.pot).deadline_at as bigint) + 30n);
    await l.k.cycle();
    expect((await l.k.cycle()).report.resolved).toBe(2);
    setTime(l.w.client, (readPot(l.w, l.at.pot).review_ends_at as bigint) + 1n);
    // The first pot's entries cannot be listed (a rate limit that outlasts the retries).
    let failing = true;
    l.k.chain.answer("getProgramAccounts", (params) => {
      const filters = JSON.stringify(params[1] ?? {}, (_, v) => (typeof v === "bigint" ? v.toString() : v));
      if (failing && filters.includes(l.at.pot)) throw new Error("429 too many requests");
      return undefined;
    });
    for (let i = 0; i < 4 && !gone(l.w, second.pot); i++) await l.k.cycle();
    expect(gone(l.w, second.pot)).toBe(true);
    expect(gone(l.w, l.at.pot)).toBe(false);
    expect(l.k.logs.some((e) => e.event === "pot-error" && e.fields.pot === l.at.pot)).toBe(true);
    failing = false;
    for (let i = 0; i < 6 && !gone(l.w, l.at.pot); i++) await l.k.cycle();
    expect(gone(l.w, l.at.pot)).toBe(true);
  }, 180_000);
});
