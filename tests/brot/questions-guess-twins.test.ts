/**
 * Purpose: two guess pots in one world (QUESTION-FORMATS-SPEC 1.0.5 section 5.1, I23; Sprint 52, part B): every account the guess's join,
 *          tally, count-again (a call with no join), recount and snapshot name (the Pot, its vault, its Cake, its marker, an entry and
 *          its join) is replaced in turn by the other pot's counterpart, and the instruction is refused with both pots unchanged byte
 *          for byte; then each pot runs its passes and takes its snapshot on its own accounts. In SOL and in USDC. Needs the SBF
 *          build. Filter: `bun test tests/ -t "two guess pots"`.
 * Version: 0.1.0
 * Sprint:  52 (the typed guess; part B)
 */
import { describe, expect, test } from "bun:test";
import type { Address, Instruction } from "@solana/kit";

import * as P from "./program";
import { onGrid } from "./questions-cake-kit";
import {
  countAgainIx,
  entriesOfGuess,
  GRID,
  place,
  recountIx,
  resolveGuess,
  tallyAll,
  untilConfirmed,
} from "./questions-guess-kit";
import { potConfirmIx, potJoinIx } from "./questions-pot-flow";
import { ask, E8, openPot, PotFormat, potWorld, readPot, readPotEntry, type PotAt } from "./questions-pot-kit";
import { potFinalizeIx, potTallyIx } from "./questions-pot-settle-kit";
import { expectOk, fundedWallet, now, send } from "./setup";
import { USD, usdcBaker } from "./usdc-support";

const MEASURED = 99n * E8 + E8 / 2n;

type Slot = { address: Address; role: number };

/** `instruction` with each account that has a counterpart replaced by it, one at a time. */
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
  describe(`two guess pots, ${usdc ? "USDC" : "SOL"}`, () => {
    test("another pot's accounts in any slot of the guess's instructions are refused, nothing moves, and each pot then runs its passes on its own", async () => {
      const w = await potWorld({ formats: 0b1_0000_1111 });
      const unit = usdc ? 10n * USD : P.SOL;
      const baker = () => (usdc ? usdcBaker(w) : fundedWallet(w, 1_000n));
      const [b0, b1, b2] = [await baker(), await baker(), await baker()];
      const week = onGrid(now(w.client) + 7n * 86_400n);
      const open = (deadlineAt: bigint) =>
        openPot(
          w,
          ask(w, {
            usdc,
            feeds: ["SOL"],
            format: PotFormat.Guess,
            answerCount: 0,
            values: [GRID.min, GRID.max, GRID.step],
            deadlineAt,
          }),
          "paid",
          { extra: [P.SOL_USD_ACCOUNT] },
        );
      const a = await open(week);
      const b = await open(week + 7_200n);
      expectOk(a.sent);
      expectOk(b.sent);
      const pots: PotAt[] = [a, b];
      for (const at of pots) {
        expectOk(await place(w, b0, at, 100n * E8, 2n * unit));
        expectOk(await place(w, b1, at, 120n * E8, 5n * unit));
      }
      const bytes = (at: PotAt) =>
        [at.pot, at.vault, at.cake, at.question, at.tokenVault].map((x) => {
          const account = w.client.svm.getAccount(x);
          return account.exists ? `${account.lamports}:${Buffer.from(account.data).toString("hex")}` : "none";
        });
      let refused = 0;
      const mustRefuse = async (instruction: Instruction, pairs: [Address, Address][]) => {
        for (const s of swaps(instruction, pairs)) {
          const before = [bytes(a), bytes(b)];
          const sent = await send(w, [s.instruction]);
          if (sent.ok) throw new Error(`another pot's account in ${s.label} was accepted`);
          expect([bytes(a), bytes(b)]).toEqual(before);
          refused++;
        }
      };
      const base = (x: PotAt, y: PotAt): [Address, Address][] => [
        [x.pot, y.pot],
        [x.vault, y.vault],
        [x.cake, y.cake],
        [x.question, y.question],
        [x.tokenVault, y.tokenVault],
      ];
      // The join, by a wallet with no entry yet: the pot, its vault and its Cake each replaced.
      for (const [x, y] of [
        [a, b],
        [b, a],
      ] as const)
        await mustRefuse(await potJoinIx(w, b2, x, 0, unit, { guess: 101n * E8 }), base(x, y));
      // A wrong claim, so that a recount is needed.
      for (const at of pots) {
        expectOk(await resolveGuess(w, at, MEASURED, 0n));
        expectOk(await send(w, [await potConfirmIx(w.team, at.pot)]));
      }
      const keys = [b0.address, b1.address];
      const [ea, eb] = [await entriesOfGuess(w, a, keys), await entriesOfGuess(w, b, keys)];
      const full = async (x: PotAt, y: PotAt, ex: typeof ea, ey: typeof eb) => {
        const pairs = base(x, y);
        for (const [i, e] of ex.entries()) {
          pairs.push([e.entry, ey[i]!.entry]);
          pairs.push([await P.potJoinPda(e.entry, 0), await P.potJoinPda(ey[i]!.entry, 0)]);
        }
        return pairs;
      };
      const each = [
        [a, b, ea, eb],
        [b, a, eb, ea],
      ] as const;
      // The tally of an entry's joins.
      for (const [x, y, ex, ey] of each) {
        const e = ex[0]!;
        const joins = Number(readPotEntry(w, e.entry).join_count);
        await mustRefuse(await potTallyIx(x, e.entry, e.baker, 0, joins), await full(x, y, ex, ey));
      }
      for (const [x, ex] of [
        [a, ea],
        [b, eb],
      ] as const)
        await tallyAll(w, x, ex);
      // The pass has failed (the claim was zero): the recount and a call with no join, and the snapshot before it is confirmed.
      for (const [x, y, ex, ey] of each) {
        expect(readPot(w, x.pot).guess_state).toBe(2);
        await mustRefuse(recountIx(x), await full(x, y, ex, ey));
      }
      for (const [x, ex] of [
        [a, ea],
        [b, eb],
      ] as const) {
        expectOk(await send(w, [recountIx(x)]));
        // The recount began a pass: a call with no join for the first entry is valid, so each swap is what refuses it.
        const [y, ey] = x === a ? ([b, eb] as const) : ([a, ea] as const);
        await mustRefuse(await countAgainIx(x, ex[0]!.entry, ex[0]!.baker), await full(x, y, ex, ey));
        for (const e of ex) expectOk(await send(w, [await countAgainIx(x, e.entry, e.baker)]));
        await untilConfirmed(w, x, ex);
        expect(readPot(w, x.pot).guess_state).toBe(3);
      }
      for (const [x, y, ex, ey] of each) await mustRefuse(await potFinalizeIx(x), await full(x, y, ex, ey));
      expect(refused > 25).toBe(true);
      for (const x of pots) expectOk(await send(w, [await potFinalizeIx(x)]));
    });
  });
}
