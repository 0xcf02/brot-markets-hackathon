/**
 * Purpose: a USDC pot pays every wallet it can and holds none up for another's account (Sprint 50, lane qs, split out of
 *          pot-keeper.test.ts; the fix round; Ronaldo, 2026-11-25): on LiteSVM with the binary, a frozen, a given-away and a closed
 *          account's payout goes to the wallet's escrow of the pot, remembered for its release, so the pot, its fee and its
 *          close never wait for a wallet; the closed account's owner opens it and the escrow is released to it. Needs the SBF
 *          build (the devnet one).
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
import { Backoff } from "../src/backoff";
import { releaseEscrows } from "../src/usdc-escrows";
import { potKeeperOn } from "./kit/pot-keeper";
import { PRICES, toReview, type Life } from "./kit/pot-life";

describe("a USDC pot pays every wallet it can", () => {
  test("a frozen, a given-away and a closed account's payout goes to its escrow: the pot closes, none waits, each is released", async () => {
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
    for (let run = 0; run < 6 && !gone(w, at.pot); run++) await k.cycle();
    // Nothing is held for the closed account: the pot, its Cake and its question marker are gone, every payout made.
    for (const account of [at.pot, at.vault, at.cake, at.question, at.tokenVault]) expect(gone(w, account)).toBe(true);
    expect(k.alerts.filter((a) => a.startsWith("payout_held"))).toEqual([]);
    const paid = tokenBalance(w, await ata(winner)) - (10_000n * USD - 10n * USD);
    expect(paid > 10n * USD).toBe(true);
    const escrows = await Promise.all([frozen, given, missing].map((who) => escrowPda(at.pot, who.address, w.mint)));
    expect(escrows.map((e) => tokenBalance(w, e))).toEqual([paid, paid, paid]);
    expect(k.usdc.escrows.size).toBe(3); // remembered for their release
    expect(k.logs.filter((e) => e.event === "pot-error")).toEqual([]);
    // The closed account's owner opens it: the keeper's release pays the escrow out; the frozen one still waits.
    await fundUsdc(w, missing.address, 0n);
    const ctx = { landing: k.landing, backoff: new Backoff(0), now: () => Date.now() } as never;
    expect((await releaseEscrows(ctx, k.usdc)).map((r) => r.outcome)).toEqual(["landed"]);
    expect(tokenBalance(w, await ata(missing))).toBe(paid);
    expect(tokenBalance(w, escrows[2]!)).toBe(0n);
  }, 180_000);
});
