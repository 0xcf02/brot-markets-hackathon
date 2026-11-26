/**
 * Purpose: where a USDC pot's payouts go when a wallet's token account cannot take them (QUESTION-FORMATS-SPEC 1.0.5
 *          section 5.1; Ronaldo, 2026-10-29: "não podemos travar a campanha por conta de uma wallet"; Sprint 29b's
 *          escrow), through the binary in LiteSVM: an ATA frozen or given away takes the wallet's escrow of the pot and
 *          the pot closes to the unit; a closed ATA takes the escrow too (Ronaldo, 2026-11-25); and the escrow is released to the wallet once its ATA can. Needs the SBF build. Filter:
 *          `bun test tests/ -t "pot routes"`.
 * Version: 0.1.0
 * Sprint:  50 (the pot's tally, snapshot, payments and close)
 */
import { describe, expect, test } from "bun:test";
import { lamports, type EncodedAccount } from "@solana/kit";

import { escrowPda, escrowReleaseIx, giveAway, lamportsOf } from "./escrow-kit";
import * as P from "./program";
import { readPot } from "./questions-pot-kit";
import { ready } from "./questions-pot-ready";
import {
  collectFeeIx,
  gone,
  potCloseIx,
  prizeIx,
  settleEntryIx,
  shareIx,
  sponsorPrizeIx,
} from "./questions-pot-settle-kit";
import { expectError, expectOk, rentFor, send } from "./setup";
import { ataOf, closeTokenAccount, setTokenAccount, setTokenState, tokenBalance, TOKEN_RENT } from "./usdc-kit";

/** The payments after the entries, then the close. */
async function finish(r: Awaited<ReturnType<typeof ready>>) {
  const pot = readPot(r.w, r.at.pot);
  expectOk(await send(r.w, [await collectFeeIx(r.w, r.at)]));
  if (pot.creator_share_settled === 0) expectOk(await send(r.w, [await shareIx(r.w, r.at, pot.creator)]));
  expectOk(await send(r.w, [await prizeIx(r.w, r.at, pot.creator)]));
  expectOk(await send(r.w, [await sponsorPrizeIx(r.w, r.at, r.sponsor.address)]));
  expectOk(await send(r.w, [await potCloseIx(r.w, r.at, pot.creator)]));
}

describe("pot routes", () => {
  test("a frozen ATA takes the wallet's escrow of the pot, and the pot closes to the unit", async () => {
    const r = await ready(true, "finalized");
    const winner = r.entries.find((e) => e.baker === r.b1.address)!;
    const ata = await ataOf(r.b1.address, r.w.mint);
    setTokenState(r.w, ata, 2);
    const escrow = await escrowPda(r.at.pot, r.b1.address, r.w.mint);
    // Without the escrow slots the payout is refused by name, with nothing paid.
    expectError(await send(r.w, [await settleEntryIx(r.w, r.at, winner.baker, winner.answer)]), "EscrowRequired");
    const slots = await settleEntryIx(r.w, r.at, winner.baker, winner.answer, [escrow]);
    const paid = expectOk(await send(r.w, [slots]));
    const owed = paid.events.find((e) => e.name === "PotEntrySettled")!.data.paid as bigint;
    expect(owed > 0n && tokenBalance(r.w, escrow) === owed).toBe(true);
    for (const e of r.entries.filter((e) => e !== winner)) {
      expectOk(await send(r.w, [await settleEntryIx(r.w, r.at, e.baker, e.answer)]));
    }
    await finish(r);
    expect(gone(r.w, r.at.pot) && gone(r.w, r.at.tokenVault)).toBe(true);
    // Thawed, the wallet's own ATA takes the escrow's units and the escrow is released.
    setTokenState(r.w, ata, 1);
    const before = tokenBalance(r.w, ata);
    expectOk(await send(r.w, [await escrowReleaseIx(r.at.pot, r.b1.address, r.w.mint)]));
    expect(tokenBalance(r.w, ata) - before).toBe(owed);
  });

  test("an ATA given away takes the escrow the same way", async () => {
    const r = await ready(true, "finalized");
    const winner = r.entries.find((e) => e.baker === r.b1.address)!;
    giveAway(r.w, await ataOf(r.b1.address, r.w.mint), r.b2.address);
    const escrow = await escrowPda(r.at.pot, r.b1.address, r.w.mint);
    expectOk(await send(r.w, [await settleEntryIx(r.w, r.at, winner.baker, winner.answer, [escrow])]));
    expect(tokenBalance(r.w, escrow) > 0n).toBe(true);
  });

  test("a closed ATA takes the escrow too: the entry settles, no book waits, and the wallet takes the units when its ATA exists", async () => {
    const r = await ready(true, "finalized");
    const winner = r.entries.find((e) => e.baker === r.b1.address)!;
    const ata = await ataOf(r.b1.address, r.w.mint);
    closeTokenAccount(r.w, ata);
    const escrow = await escrowPda(r.at.pot, r.b1.address, r.w.mint);
    const before = readPot(r.w, r.at.pot);
    expectError(await send(r.w, [await settleEntryIx(r.w, r.at, winner.baker, winner.answer)]), "EscrowRequired");
    expect(readPot(r.w, r.at.pot).entries_settled).toBe(before.entries_settled);
    const paid = expectOk(await send(r.w, [await settleEntryIx(r.w, r.at, winner.baker, winner.answer, [escrow])]));
    expect(paid.events.map((e) => e.name)).toEqual(["PotEntrySettled"]);
    const owed = paid.events[0]!.data.paid as bigint;
    expect(owed > 0n && tokenBalance(r.w, escrow) === owed).toBe(true);
    expect(readPot(r.w, r.at.pot).entries_settled).toBe(before.entries_settled + 1);
    for (const e of r.entries.filter((e) => e !== winner)) {
      expectOk(await send(r.w, [await settleEntryIx(r.w, r.at, e.baker, e.answer)]));
    }
    await finish(r);
    expect(gone(r.w, r.at.pot) && gone(r.w, r.at.tokenVault)).toBe(true);
    // The wallet opens its account again: the escrow is released into it.
    setTokenAccount(r.w.client, ata, r.w.mint, r.b1.address, 0n);
    expectOk(await send(r.w, [await escrowReleaseIx(r.at.pot, r.b1.address, r.w.mint)]));
    expect(tokenBalance(r.w, ata)).toBe(owed);
  });

  test("the creator's frozen ATA does not hold the pot: its share goes to its escrow, a prize with nothing to return needs none", async () => {
    const r = await ready(true, "entries");
    const pot = readPot(r.w, r.at.pot);
    expectOk(await send(r.w, [await collectFeeIx(r.w, r.at)]));
    setTokenState(r.w, await ataOf(pot.creator, r.w.mint), 2);
    const escrow = await escrowPda(r.at.pot, pot.creator, r.w.mint);
    expectError(await send(r.w, [await shareIx(r.w, r.at, pot.creator)]), "EscrowRequired");
    expectOk(await send(r.w, [await shareIx(r.w, r.at, pot.creator, [escrow])]));
    expectOk(await send(r.w, [await prizeIx(r.w, r.at, pot.creator)]));
    expect(tokenBalance(r.w, escrow) > 0n).toBe(true);
    expectOk(await send(r.w, [await sponsorPrizeIx(r.w, r.at, r.sponsor.address)]));
    expectOk(await send(r.w, [await potCloseIx(r.w, r.at, pot.creator)]));
    expect(gone(r.w, r.at.pot)).toBe(true);
  });

  test("a closed ATA's escrow needs the fee vault's own SOL: one lamport short and the pot waits, one more and it settles", async () => {
    const r = await ready(true, "finalized");
    const feeVault = await P.feeVaultPda();
    const pot = readPot(r.w, r.at.pot);
    const winner = r.entries.find((e) => e.baker === r.b1.address)!;
    closeTokenAccount(r.w, await ataOf(r.b1.address, r.w.mint));
    const escrow = await escrowPda(r.at.pot, r.b1.address, r.w.mint);
    const floor = BigInt(rentFor(r.w, 0));
    const setFeeVault = (value: bigint) => {
      const account = r.w.client.svm.getAccount(feeVault) as EncodedAccount;
      r.w.client.svm.setAccount({ ...account, address: feeVault, lamports: lamports(value) });
    };
    // The escrow's rent (a token account's, 2,039,280) is advanced from what the fee vault holds above its own minimum.
    setFeeVault(floor + TOKEN_RENT - 1n);
    const settle = async () => settleEntryIx(r.w, r.at, winner.baker, winner.answer, [escrow]);
    expectError(await send(r.w, [await settle()]), "EscrowRentUnavailable");
    for (const e of r.entries.filter((e) => e !== winner)) {
      expectOk(await send(r.w, [await settleEntryIx(r.w, r.at, e.baker, e.answer)]));
    }
    expectError(await send(r.w, [await collectFeeIx(r.w, r.at)]), "CampaignNotSettled");
    expectError(await send(r.w, [await potCloseIx(r.w, r.at, pot.creator)]), "CampaignNotSettled");
    expect(tokenBalance(r.w, r.at.tokenVault) > 0n).toBe(true);
    // Anyone sends the fee vault the missing lamport and the pot settles; the fee vault ends at its floor.
    setFeeVault(floor + TOKEN_RENT);
    expectOk(await send(r.w, [await settle()]));
    expectOk(await send(r.w, [await collectFeeIx(r.w, r.at)]));
    expect(lamportsOf(r.w, feeVault)).toBe(floor);
    expect(lamportsOf(r.w, escrow)).toBe(TOKEN_RENT);
  });
});
