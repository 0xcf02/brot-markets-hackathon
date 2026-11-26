/**
 * Purpose: a USDC pot pays every wallet it can and holds none up for another's account (Sprint 50, lane qs, split out of
 *          pot-keeper.test.ts; the fix round): on LiteSVM with the binary, a frozen and a given-away account's payout goes to
 *          its escrow of the pot, remembered for its release, and a closed account's payout is held until the wallet opens
 *          it; the others are paid at once. Today's program holds a closed account's payout (`PayoutReserved`); the
 *          escrow route Ronaldo chose for it on 2026-11-25 (lane qp's 29876f01) is followed by the keeper (pot-usdc.ts),
 *          and this test is rewritten to it when that program is merged here. Needs the SBF build (the devnet one).
 * Version: 0.2.0
 * Sprint:  50 (lane qs)
 */
import { describe, expect, test } from "bun:test";

import { escrowPda, giveAway } from "../../../tests/brot/escrow-kit";
import { minuteOf } from "../../../tests/brot/questions-cake-flow";
import { potJoinIx } from "../../../tests/brot/questions-pot-flow";
import { ask, openPot, potWorld, readPot } from "../../../tests/brot/questions-pot-kit";
import { gone } from "../../../tests/brot/questions-pot-settle-kit";
import { expectOk, fundedWallet, send, setTime } from "../../../tests/brot/setup";
import { ataOf, closeTokenAccount, setTokenState, tokenBalance } from "../../../tests/brot/usdc-kit";
import { fundUsdc, USD, usdcBaker } from "../../../tests/brot/usdc-support";
import { potKeeperOn } from "./kit/pot-keeper";
import { PRICES, toReview, type Life } from "./kit/pot-life";

describe("a USDC pot pays every wallet it can", () => {
  test("a frozen and a given-away account's payout goes to its escrow, a missing account's is held until it is opened", async () => {
    const w = await potWorld();
    const [winner, frozen, given, missing, loser] = [
      ...[await usdcBaker(w), await usdcBaker(w), await usdcBaker(w), await usdcBaker(w), await usdcBaker(w)],
    ];
    const at = await openPot(w, ask(w, { usdc: true }));
    expectOk(at.sent);
    for (const baker of [winner, frozen, given, missing])
      expectOk(await send(w, [await potJoinIx(w, baker, at, 0, 10n * USD)]));
    expectOk(await send(w, [await potJoinIx(w, loser, at, 1, 10n * USD)]));
    const ata = (who: { address: string }) => ataOf(who.address as never, w.mint);
    setTokenState(w, await ata(frozen), 2);
    giveAway(w, await ata(given), (await fundedWallet(w)).address);
    closeTokenAccount(w, await ata(missing));
    const opens = minuteOf(readPot(w, at.pot).opens_at as bigint);
    const k = await potKeeperOn(w, { prices: PRICES, what: (t: bigint) => (t === opens ? 0 : 1) });
    const l = { w, at, k } as Life;
    await toReview(l);
    setTime(w.client, (readPot(w, at.pot).review_ends_at as bigint) + 1n);
    for (let run = 0; run < 3; run++) await k.cycle();
    // The missing account holds its entry and so the pot's close; every other payout is made.
    expect(gone(w, at.pot)).toBe(false);
    expect(k.alerts.filter((a) => a === `payout_held:${at.pot}`).length).toBeGreaterThanOrEqual(1);
    expect(tokenBalance(w, await ata(missing))).toBe(0n);
    const paid = tokenBalance(w, await ata(winner)) - (10_000n * USD - 10n * USD);
    expect(paid > 10n * USD).toBe(true);
    expect([
      tokenBalance(w, await escrowPda(at.pot, frozen.address, w.mint)),
      tokenBalance(w, await escrowPda(at.pot, given.address, w.mint)),
    ]).toEqual([paid, paid]);
    expect(k.usdc.escrows.size).toBe(2); // remembered for their release
    // Its owner opens the account: the next runs pay it and close the pot.
    await fundUsdc(w, missing.address, 0n);
    for (let run = 0; run < 4 && !gone(w, at.pot); run++) await k.cycle();
    for (const account of [at.pot, at.vault, at.cake, at.question, at.tokenVault]) expect(gone(w, account)).toBe(true);
    expect(tokenBalance(w, await ata(missing))).toBe(paid);
    expect(k.logs.filter((e) => e.event === "pot-error")).toEqual([]);
  }, 180_000);
});
