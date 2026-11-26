/**
 * Purpose: the security red team's proofs for Sprint 50 lane qp (the pot's settlement), through the binary in LiteSVM.
 *          Written outside the repository; imports the review worktree by absolute path. Run from the worktree root:
 *          ~/.cache/bt-orch/heavy.sh bun test ~/.cache/bt-orch/reviews-s50-qp/red-team-work/red-team.test.ts
 */
import { describe, expect, test } from "bun:test";

import { place } from "./checks-support";
import { escrowPda, escrowReleaseIx } from "./escrow-kit";
import { data, eventSlots, ix, ro, rw, withSlot } from "./instructions";
import * as P from "./program";
import { cakeResolveIx } from "./questions-cake-flow";
import { joinPot, potConfirmIx, recordAll } from "./questions-pot-flow";
import {
  ask,
  E8,
  openPot,
  potWorld,
  readPot,
  readPotEntry,
} from "./questions-pot-kit";
import { ready } from "./questions-pot-ready";
import {
  collectFeeIx,
  gone,
  potCloseIx,
  potFinalizeIx,
  potTallyIx,
  prizeIx,
  settleEntryIx,
  shareIx,
  sponsorPrizeIx,
} from "./questions-pot-settle-kit";
import { booksEqualVaultAfter } from "./questions-pot-settle-oracle";
import {
  balance,
  expectError,
  expectOk,
  fundedWallet,
  rentFor,
  send,
  setTime,
} from "./setup";
import {
  ataOf,
  closeTokenAccount,
  feeVaultTokenPda,
  setTokenAccount,
  tokenBalance,
  TOKEN_RENT,
} from "./usdc-kit";

const FROM = [60_000n * E8, 100n * E8, 3_000n * E8];
const TO = [(FROM[0]! * 98n) / 100n, (FROM[1]! * 110n) / 100n, (FROM[2]! * 98n) / 100n];
const failed = (sent: { ok: boolean }) => expect(sent.ok).toBe(false);
const addLamports = (w: any, at: any, extra: bigint) => {
  const account = w.client.svm.getAccount(at);
  w.client.svm.setAccount({ ...account, address: at, lamports: BigInt(account.lamports) + extra });
};
const text = (value: unknown) => JSON.stringify(value, (_, v) => (typeof v === "bigint" ? v.toString() : v));

describe("red team: griefing", () => {
  test("G1 USDC: one winner that closed its ATA holds nothing: its payout goes to its escrow, the fee and the close follow", async () => {
    const r = await ready(true, "finalized");
    const pot0 = readPot(r.w, r.at.pot);
    const winner = r.entries.find((e) => e.baker === r.b1.address)!;
    const ata = await ataOf(r.b1.address, r.w.mint);
    closeTokenAccount(r.w, ata);
    const escrow = await escrowPda(r.at.pot, r.b1.address, r.w.mint);
    // Without the escrow slots the payout is refused by name, nothing moves (Ronaldo, 2026-11-25: the escrow, not a hold).
    expectError(await send(r.w, [await settleEntryIx(r.w, r.at, winner.baker, winner.answer)]), "EscrowRequired");
    const paid = expectOk(await send(r.w, [await settleEntryIx(r.w, r.at, winner.baker, winner.answer, [escrow])]));
    const owed = paid.events.find((e) => e.name === "PotEntrySettled")!.data.paid as bigint;
    expect(owed > 0n && tokenBalance(r.w, escrow) === owed).toBe(true);
    for (const e of r.entries.filter((e) => e !== winner)) {
      expectOk(await send(r.w, [await settleEntryIx(r.w, r.at, e.baker, e.answer)]));
    }
    expectOk(await send(r.w, [await collectFeeIx(r.w, r.at)]));
    expectOk(await send(r.w, [await shareIx(r.w, r.at, pot0.creator)]));
    expectOk(await send(r.w, [await prizeIx(r.w, r.at, pot0.creator)]));
    expectOk(await send(r.w, [await sponsorPrizeIx(r.w, r.at, r.sponsor.address)]));
    expectOk(await send(r.w, [await potCloseIx(r.w, r.at, pot0.creator)]));
    // Nothing stays held: the pot, its Cake, its marker, its vaults and its token vault are gone, in units and lamports.
    for (const a of [r.at.pot, r.at.cake, r.at.question, r.at.vault, r.at.tokenVault]) expect(gone(r.w, a)).toBe(true);
    // The escrow holds the winner's units until its ATA exists again; then anyone releases them.
    setTokenAccount(r.w.client, ata, r.w.mint, r.b1.address, 0n);
    expectOk(await send(r.w, [await escrowReleaseIx(r.at.pot, r.b1.address, r.w.mint)]));
    expect(tokenBalance(r.w, ata)).toBe(owed);
    expect(TOKEN_RENT).toBe(2_039_280n);
  });

  test("G2 SOL: a creator with an empty wallet and a share under the rent minimum: the share is reserved, the close pays it with the rents", async () => {
    const w = await potWorld();
    const bakers = [await fundedWallet(w, 10n), await fundedWallet(w, 10n), await fundedWallet(w, 10n)];
    const at = await openPot(w, ask(w, {}));
    expectOk(at.sent);
    const min = readPot(w, at.pot).min_entry_lamports as bigint;
    expectOk((await recordAll(w, at, 0, FROM)).sent);
    for (let i = 0; i < 3; i++) expectOk(await joinPot(w, bakers[i]!, at, i, min));
    setTime(w.client, (readPot(w, at.pot).deadline_at as bigint) + 30n);
    expectOk((await recordAll(w, at, 1, TO)).sent);
    expectOk(await send(w, [cakeResolveIx(at.cake, at.pot)]));
    expectOk(await send(w, [await potConfirmIx(w.team, at.pot)]));
    for (let i = 0; i < 3; i++) {
      const entry = await P.potEntryPda(at.pot, bakers[i]!.address, i);
      expectOk(await send(w, [await potTallyIx(at, entry, bakers[i]!.address, 0, 1)]));
    }
    expectOk(await send(w, [await potFinalizeIx(at)]));
    for (let i = 0; i < 3; i++) expectOk(await send(w, [await settleEntryIx(w, at, bakers[i]!.address, i)]));
    expectOk(await send(w, [await collectFeeIx(w, at)]));
    const pot = readPot(w, at.pot);
    const share = pot.snapshot.share as bigint;
    const rentMin = BigInt(rentFor(w, 0));
    console.log("G2: min entry", min, "mode", pot.settle_mode, "share", share, "rent minimum", rentMin);
    expect(pot.settle_mode).toBe(0);
    expect(share > 0n && share < rentMin).toBe(true);
    expectOk(await send(w, [await prizeIx(w, at, pot.creator)]));
    // The creator empties its wallet.
    place(w, pot.creator, { owner: P.SYSTEM_PROGRAM_ID, lamports: 0n });
    const held = expectOk(await send(w, [await shareIx(w, at, pot.creator)]));
    expect(held.events.map((e) => e.name)).toEqual(["PayoutReserved"]);
    expect(balance(w, pot.creator)).toBe(0n);
    const reserved = readPot(w, at.pot);
    expect(reserved.share_reserved).toBe(share);
    expect(reserved.creator_share_settled).toBe(1);
    expect(booksEqualVaultAfter(w, at)).toBe(true);
    // The share is not paid twice: the share is settled, so a second call finds nothing due.
    // PayoutReserved is idempotent (addendum 14): the repeated call records and emits nothing, the Pot's bytes are the same.
    const bytes = Buffer.from(w.client.svm.getAccount(at.pot).data).toString("hex");
    expectError(await send(w, [await shareIx(w, at, pot.creator)]), "AlreadySettled");
    expect(Buffer.from(w.client.svm.getAccount(at.pot).data).toString("hex")).toBe(bytes);
    // The close pays it with the rents to the creator, who is the payer, and every lamport has a payee.
    const wallets = [pot.creator, ...bakers.map((b) => b.address)];
    const accounts = [at.pot, at.cake, at.question, at.vault, await P.feeVaultPda()];
    const sum = () => [...wallets, ...accounts].reduce((s, a) => s + balance(w, a), 0n);
    const before = sum();
    const closed = expectOk(await send(w, [await potCloseIx(w, at, pot.creator)]));
    const done = closed.events.find((e) => e.name === "PotClosed")!.data as any;
    expect(balance(w, pot.creator)).toBe(done.pot_rent + done.cake_rent + done.vault_rent + done.marker_rent);
    expect(done.vault_rent >= share).toBe(true);
    expect(sum()).toBe(before);
    expect(gone(w, at.pot)).toBe(true);
    expect(rentMin > share).toBe(true);
  });
});

describe("red team: accounting under hostile input", () => {
  for (const usdc of [false, true]) {
    const name = usdc ? "USDC" : "SOL";
    test(`A1 ${name}: money sent by hand never blocks a payment or the close`, async () => {
      const r = await ready(usdc, "finalized");
      const pot0 = readPot(r.w, r.at.pot);
      const feeVault = await P.feeVaultPda();
      addLamports(r.w, r.at.vault, 12_345n);
      addLamports(r.w, r.at.pot, 5_000n);
      addLamports(r.w, r.at.cake, 6_000n);
      addLamports(r.w, r.at.question, 7_000n);
      addLamports(r.w, r.entries[0]!.entry, 8_000n);
      if (usdc) {
        const units = tokenBalance(r.w, r.at.tokenVault);
        setTokenAccount(r.w.client, r.at.tokenVault, r.w.mint, r.at.vault, units + 777n);
      }
      const feeBefore = balance(r.w, feeVault);
      const unitsBefore = usdc ? tokenBalance(r.w, await feeVaultTokenPda(r.w.mint)) : 0n;
      for (const e of r.entries) expectOk(await send(r.w, [await settleEntryIx(r.w, r.at, e.baker, e.answer)]));
      expectOk(await send(r.w, [await collectFeeIx(r.w, r.at)]));
      expectOk(await send(r.w, [await shareIx(r.w, r.at, pot0.creator)]));
      expectOk(await send(r.w, [await prizeIx(r.w, r.at, pot0.creator)]));
      expectOk(await send(r.w, [await sponsorPrizeIx(r.w, r.at, r.sponsor.address)]));
      const last = readPot(r.w, r.at.pot);
      const kept =
        (last.snapshot.fee as bigint) -
        (last.share_from_fee as bigint) +
        (last.opening_fee as bigint) +
        (last.snapshot.turbo_fee as bigint);
      const closed = expectOk(await send(r.w, [await potCloseIx(r.w, r.at, pot0.creator)]));
      for (const account of [r.at.pot, r.at.vault, r.at.cake, r.at.question]) expect(gone(r.w, account)).toBe(true);
      const gained = balance(r.w, feeVault) - feeBefore;
      const byHand = 12_345n + 5_000n + 6_000n + 7_000n;
      if (usdc) {
        expect(gone(r.w, r.at.tokenVault)).toBe(true);
        expect(gained).toBe(byHand);
        const dust = closed.events.find((e) => e.name === "PotClosed")!.data.dust as bigint;
        // Item 7: `dust` is the books' (the shared pools' floors), so the units sent by hand are in no field of the event,
        // though they leave with the fee (the next line).
        expect(dust < 777n).toBe(true);
        expect(tokenBalance(r.w, await feeVaultTokenPda(r.w.mint)) - unitsBefore >= kept + 777n).toBe(true);
      } else {
        expect(gained >= kept + byHand).toBe(true);
      }
    });
  }

  test("A2: tally pages duplicated, out of order, replayed, or naming another entry's join change nothing", async () => {
    const w = await potWorld();
    const [b0, b1] = [await fundedWallet(w, 100n), await fundedWallet(w, 100n)];
    const at = await openPot(w, ask(w, {}));
    expectOk(at.sent);
    expectOk((await recordAll(w, at, 0, FROM)).sent);
    for (let i = 0; i < 3; i++) expectOk(await joinPot(w, b0, at, 0, 10n ** 9n));
    expectOk(await joinPot(w, b1, at, 1, 10n ** 9n));
    setTime(w.client, (readPot(w, at.pot).deadline_at as bigint) + 30n);
    expectOk((await recordAll(w, at, 1, TO)).sent);
    expectOk(await send(w, [cakeResolveIx(at.cake, at.pot)]));
    // The tally reads the Cake's `info_at` only once the question is final (item 5): the team confirms the result.
    expectOk(await send(w, [await potConfirmIx(w.team, at.pot)]));
    const e0 = await P.potEntryPda(at.pot, b0.address, 0);
    const e1 = await P.potEntryPda(at.pot, b1.address, 1);
    const j = (entry: any, i: number) => P.potJoinPda(entry, i);
    const page = (entry: any, baker: any, joins: any[]) =>
      ix([rw(at.pot), ro(at.cake), rw(entry), rw(baker), ...eventSlots(), ...joins.map(rw)], data(68));
    const before = text(readPot(w, at.pot));
    failed(await send(w, [page(e0, b0.address, [await j(e0, 0), await j(e0, 0)])])); // the same join twice
    failed(await send(w, [page(e0, b0.address, [await j(e0, 1)])])); // out of order
    failed(await send(w, [page(e0, b0.address, [await j(e0, 1), await j(e0, 0)])])); // reversed
    failed(await send(w, [page(e0, b0.address, [await j(e1, 0)])])); // another entry's join
    failed(await send(w, [page(e0, b1.address, [await j(e0, 0)])])); // another baker
    const past = [await j(e0, 0), await j(e0, 1), await j(e0, 2), await j(e0, 3)];
    failed(await send(w, [page(e0, b0.address, past)])); // past the end
    expect(text(readPot(w, at.pot))).toBe(before);
    expectOk(await send(w, [page(e0, b0.address, [await j(e0, 0)])]));
    failed(await send(w, [page(e0, b0.address, [await j(e0, 0)])])); // replayed
    failed(await send(w, [page(e0, b0.address, [await j(e0, 2)])])); // skipping one
    // Two pages of the same entry in one transaction, the second naming the join the first closed.
    failed(await send(w, [page(e0, b0.address, [await j(e0, 1)]), page(e0, b0.address, [await j(e0, 1)])]));
    expectOk(await send(w, [page(e0, b0.address, [await j(e0, 1), await j(e0, 2)])]));
    expectError(await send(w, [page(e0, b0.address, [await j(e0, 2)])]), "EntryAlreadyTallied");
    const pot = readPot(w, at.pot);
    expect(pot.joins_tallied).toBe(3);
    // Three joins of 1 SOL in the first half of the period: full weight each, counted once.
    expect(pot.books.weighted[0]).toBe(3n * 10n ** 9n);
    expect(readPotEntry(w, e0).weighted).toBe(3n * 10n ** 9n);
  });

  test("A3 USDC: no caller picks where a payout or the fee lands", async () => {
    const r = await ready(true, "finalized");
    const pot0 = readPot(r.w, r.at.pot);
    const winner = r.entries.find((e) => e.baker === r.b1.address)!;
    const thief = await ataOf(r.b2.address, r.w.mint);
    const base = await settleEntryIx(r.w, r.at, winner.baker, winner.answer);
    expectError(await send(r.w, [withSlot(base, 10, { address: thief })]), "TokenAccountMismatch");
    failed(await send(r.w, [withSlot(base, 11, { address: thief })])); // the fee vault's token account
    failed(await send(r.w, [withSlot(base, 9, { address: thief })])); // the token vault
    failed(await send(r.w, [withSlot(base, 4, { address: r.b2.address })])); // the fee vault
    failed(await send(r.w, [withSlot(base, 2, { address: await P.feeVaultPda() })])); // the pot's vault
    for (const e of r.entries) expectOk(await send(r.w, [await settleEntryIx(r.w, r.at, e.baker, e.answer)]));
    const fee = await collectFeeIx(r.w, r.at);
    failed(await send(r.w, [withSlot(fee, 8, { address: thief })]));
    failed(await send(r.w, [withSlot(fee, 2, { address: r.b2.address })]));
    const share = await shareIx(r.w, r.at, pot0.creator);
    expectError(await send(r.w, [withSlot(share, 8, { address: thief })]), "TokenAccountMismatch");
    // A Split returns nothing of a prize: the token slot is not read, and nothing moves to it.
    const thiefBefore = tokenBalance(r.w, thief);
    const sponsor = await sponsorPrizeIx(r.w, r.at, r.sponsor.address);
    expectOk(await send(r.w, [withSlot(sponsor, 8, { address: thief })]));
    expectOk(await send(r.w, [withSlot(await prizeIx(r.w, r.at, pot0.creator), 8, { address: thief })]));
    expect(tokenBalance(r.w, thief)).toBe(thiefBefore);
    expect(booksEqualVaultAfter(r.w, r.at)).toBe(true);
  });

  test("A4: one second decides between the result and the backstop, and nobody chooses", async () => {
    const a = await ready(false, "tallied");
    const finalAt = readPot(a.w, a.at.pot).final_at as bigint;
    setTime(a.w.client, finalAt + 2_592_000n - 1n);
    expectOk(await send(a.w, [await potFinalizeIx(a.at)]));
    expect([readPot(a.w, a.at.pot).settle_mode, readPot(a.w, a.at.pot).backstop]).toEqual([0, 0]);
    const b = await ready(false, "tallied");
    const finalB = readPot(b.w, b.at.pot).final_at as bigint;
    setTime(b.w.client, finalB + 2_592_000n);
    expectOk(await send(b.w, [await potFinalizeIx(b.at)]));
    const pot = readPot(b.w, b.at.pot);
    expect([pot.settle_mode, pot.backstop, pot.void_reason, pot.winners]).toEqual([
      3,
      1,
      P.VoidReason.MissedWindow,
      0,
    ]);
    // The fully tallied winner is refunded like everyone else.
    for (const e of b.entries) {
      const sent = expectOk(await send(b.w, [await settleEntryIx(b.w, b.at, e.baker, e.answer)]));
      expect(sent.events.find((x) => x.name === "PotEntrySettled")!.data.net).toBe(0n);
    }
  });
});
