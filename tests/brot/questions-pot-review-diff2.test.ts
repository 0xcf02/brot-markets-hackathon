/**
 * Purpose: the differential auditor's second proof file (Sprint 50 lane qp): refusals the lane's tests never reach
 *          through the binary: the close with one prize still open, the tally of a pot that split, an empty page and a
 *          page longer than the entry's joins, the share of a one-sided pot.
 */
import { describe, expect, test } from "bun:test";

import { readPot, readPotEntry } from "./questions-pot-kit";
import { ready } from "./questions-pot-ready";
import { potCloseIx, potTallyIx, prizeIx, shareIx, sponsorPrizeIx } from "./questions-pot-settle-kit";
import { balance, expectError, expectOk, send } from "./setup";

describe("diff audit proofs 2", () => {
  for (const usdc of [false, true]) {
    test(`P5 ${usdc ? "USDC" : "SOL"}: the close waits for a sponsor's prize alone (SponsorPrizesOpen), and the prize is not swept`, async () => {
      const r = await ready(usdc, "fee");
      const pot = readPot(r.w, r.at.pot);
      expectOk(await send(r.w, [await shareIx(r.w, r.at, pot.creator)]));
      expectOk(await send(r.w, [await prizeIx(r.w, r.at, pot.creator)]));
      expectError(await send(r.w, [await potCloseIx(r.w, r.at, pot.payer)]), "SponsorPrizesOpen");
      expectOk(await send(r.w, [await sponsorPrizeIx(r.w, r.at, r.sponsor.address)]));
      expectOk(await send(r.w, [await potCloseIx(r.w, r.at, pot.payer)]));
    });
  }

  test("P6 the tally's page: none, too long, and a pot that split takes no tally", async () => {
    const r = await ready(false, "final");
    const mine = r.entries[0]!;
    const joins = Number(readPotEntry(r.w, mine.entry).join_count);
    expectError(await send(r.w, [await potTallyIx(r.at, mine.entry, mine.baker, 0, 0)]), "JoinAccountsMismatch");
    const before = balance(r.w, mine.entry);
    const long = await send(r.w, [await potTallyIx(r.at, mine.entry, mine.baker, 0, joins + 1)]);
    console.log(
      "P6 long page",
      long.ok ? "ok" : JSON.stringify(long, (_, v) => (typeof v === "bigint" ? `${v}` : v)).slice(0, 300),
    );
    expect(long.ok).toBe(false);
    expect(balance(r.w, mine.entry)).toBe(before);
    const split = await ready(false, "finalized");
    const e = split.entries[0]!;
    expectError(await send(split.w, [await potTallyIx(split.at, e.entry, e.baker, 0, 1)]), "TallyNotReady");
  });
});
