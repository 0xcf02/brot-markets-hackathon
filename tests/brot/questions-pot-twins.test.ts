/**
 * Purpose: two pots in one world (QUESTION-FORMATS-SPEC 1.0.5 section 5.1, I23; the fix round's item 8): every account a
 *          pot's tally, snapshot, settlements and close name (the Pot, its vault, its token vault, its Cake, its marker and
 *          an entry) is replaced in turn by the other pot's counterpart, and the instruction is refused with both pots
 *          unchanged byte for byte; then each pot settles and closes on its own accounts. In SOL and in USDC. Needs the SBF
 *          build. Filter: `bun test tests/ -t "two pots"`.
 * Version: 0.1.0
 * Sprint:  50 (the fix round, item 8)
 */
import { describe, expect, test } from "bun:test";
import type { Address, Instruction } from "@solana/kit";

import { cakeResolveIx } from "./questions-cake-flow";
import { joinPot, potAddPrizeIx, potConfirmIx, recordAll } from "./questions-pot-flow";
import { ask, E8, openPot, potWorld, readPot, readPotEntry, type PotAt } from "./questions-pot-kit";
import {
  collectFeeIx,
  entriesOf,
  gone,
  potCloseIx,
  potFinalizeIx,
  potTallyIx,
  prizeIx,
  settleEntryIx,
  shareIx,
  sponsorPrizeIx,
} from "./questions-pot-settle-kit";
import { expectOk, fundedWallet, now, send, setTime } from "./setup";
import { onGrid } from "./questions-cake-kit";
import { USD, usdcBaker } from "./usdc-support";

const FROM = [60_000n * E8, 100n * E8, 3_000n * E8];
const TO = [(FROM[0]! * 98n) / 100n, (FROM[1]! * 110n) / 100n, (FROM[2]! * 98n) / 100n];

type Slot = { address: Address; role: number };

/** `instruction` with every account of pot `a` that `other` has a counterpart for, replaced one at a time. */
function swaps(instruction: Instruction, pairs: [Address, Address][]) {
  const accounts = (instruction.accounts ?? []) as Slot[];
  const out: { label: string; instruction: Instruction }[] = [];
  accounts.forEach((slot, i) => {
    const to = pairs.find(([from]) => from === slot.address)?.[1];
    if (!to) return;
    const copy = accounts.map((s, j) => (j === i ? { ...s, address: to } : s));
    out.push({ label: `slot ${i}`, instruction: { ...instruction, accounts: copy } as Instruction });
  });
  return out;
}

for (const usdc of [false, true]) {
  describe(`two pots, ${usdc ? "USDC" : "SOL"}`, () => {
    test("another pot's accounts in any slot are refused, nothing moves, and each pot then settles on its own", async () => {
      const w = await potWorld();
      const unit = usdc ? 10n * USD : 10n ** 9n;
      const baker = () => (usdc ? usdcBaker(w) : fundedWallet(w, 1_000n));
      const [b0, b1, sponsor] = [await baker(), await baker(), await baker()];
      const week = onGrid(now(w.client) + 7n * 86_400n);
      const a = await openPot(w, ask(w, { usdc, deadlineAt: week }));
      const b = await openPot(w, ask(w, { usdc, deadlineAt: week + 7_200n }));
      expectOk(a.sent);
      expectOk(b.sent);
      const pots: PotAt[] = [a, b];
      for (const at of pots) {
        expectOk(await send(w, [await potAddPrizeIx(w, sponsor, at, 500n)]));
        expectOk((await recordAll(w, at, 0, FROM)).sent);
        expectOk(await joinPot(w, b0, at, 1, 2n * unit));
        expectOk(await joinPot(w, b1, at, 0, unit));
        expectOk(await joinPot(w, b1, at, 2, unit));
      }
      for (const at of pots) {
        setTime(w.client, (readPot(w, at.pot).deadline_at as bigint) + 30n);
        expectOk((await recordAll(w, at, 1, TO)).sent);
        expectOk(await send(w, [cakeResolveIx(at.cake, at.pot)]));
        expectOk(await send(w, [await potConfirmIx(w.team, at.pot)]));
      }
      const keys = [b0.address, b1.address];
      const [ea, eb] = [await entriesOf(w, a, keys), await entriesOf(w, b, keys)];
      const pairsOf = (x: PotAt, y: PotAt, ex: typeof ea, ey: typeof eb): [Address, Address][] => [
        [x.pot, y.pot],
        [x.vault, y.vault],
        [x.cake, y.cake],
        [x.question, y.question],
        [x.tokenVault, y.tokenVault],
        ...ex.map((e, i): [Address, Address] => [e.entry, ey[i]!.entry]),
      ];
      const bytes = (at: PotAt) =>
        [at.pot, at.vault, at.cake, at.question, at.tokenVault].map((x) => {
          const account = w.client.svm.getAccount(x);
          return account.exists ? `${account.lamports}:${Buffer.from(account.data).toString("hex")}` : "none";
        });
      let refused = 0;
      const mustRefuse = async (instruction: Instruction, from: PotAt, other: PotAt, ex: typeof ea, ey: typeof eb) => {
        for (const s of swaps(instruction, pairsOf(from, other, ex, ey))) {
          const before = [bytes(a), bytes(b)];
          const sent = await send(w, [s.instruction]);
          if (sent.ok) throw new Error(`another pot's account in ${s.label} was accepted`);
          expect([bytes(a), bytes(b)]).toEqual(before);
          refused++;
        }
      };
      const each = [
        [a, b, ea, eb],
        [b, a, eb, ea],
      ] as const;
      // The tally and the snapshot.
      for (const [x, y, ex, ey] of each) {
        const e = ex[0]!;
        const joins = Number(readPotEntry(w, e.entry).join_count);
        await mustRefuse(await potTallyIx(x, e.entry, e.baker, 0, joins), x, y, ex, ey);
        await mustRefuse(await potFinalizeIx(x), x, y, ex, ey);
      }
      for (const [x, e] of [
        [a, ea],
        [b, eb],
      ] as const) {
        for (const entry of e) {
          const joins = Number(readPotEntry(w, entry.entry).join_count);
          expectOk(await send(w, [await potTallyIx(x, entry.entry, entry.baker, 0, joins)]));
        }
        expectOk(await send(w, [await potFinalizeIx(x)]));
      }
      // The payments and the close.
      for (const [x, y, ex, ey] of each) {
        const pot = readPot(w, x.pot);
        await mustRefuse(await settleEntryIx(w, x, ex[0]!.baker, ex[0]!.answer), x, y, ex, ey);
        await mustRefuse(await collectFeeIx(w, x), x, y, ex, ey);
        await mustRefuse(await shareIx(w, x, pot.creator), x, y, ex, ey);
        await mustRefuse(await prizeIx(w, x, pot.creator), x, y, ex, ey);
        await mustRefuse(await sponsorPrizeIx(w, x, sponsor.address), x, y, ex, ey);
        await mustRefuse(await potCloseIx(w, x, pot.payer), x, y, ex, ey);
      }
      expect(refused > 30).toBe(true);
      // Each pot settles and closes on its own accounts.
      for (const [x, e] of [
        [a, ea],
        [b, eb],
      ] as const) {
        const pot = readPot(w, x.pot);
        for (const entry of e) expectOk(await send(w, [await settleEntryIx(w, x, entry.baker, entry.answer)]));
        expectOk(await send(w, [await collectFeeIx(w, x)]));
        if (readPot(w, x.pot).creator_share_settled === 0) expectOk(await send(w, [await shareIx(w, x, pot.creator)]));
        expectOk(await send(w, [await prizeIx(w, x, pot.creator)]));
        expectOk(await send(w, [await sponsorPrizeIx(w, x, sponsor.address)]));
        expectOk(await send(w, [await potCloseIx(w, x, pot.payer)]));
        expect(gone(w, x.pot) && gone(w, x.vault) && gone(w, x.cake) && gone(w, x.question)).toBe(true);
      }
      console.log(`two pots ${usdc ? "USDC" : "SOL"}: ${refused} swapped-slot refusals`);
    }, 300_000);
  });
}
