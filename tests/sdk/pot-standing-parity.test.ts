/**
 * Purpose: the page's "what this answer would pay" against the binary (`potStandingRow`, QUESTION-FORMATS-SPEC 1.0.5 sections
 *          7.2 and 14; Sprint 50): for each answer of a pot, empty or not, the figure for one SOL entered now is what a real
 *          entry of that size, joining at that time, is paid by the program once that answer wins. Needs the SBF build.
 *          Filter: `bun test tests/ -t "a pot's standing against the binary"`.
 * Version: 0.1.0
 * Sprint:  50 (lane qw)
 */
import { describe, expect, test } from "bun:test";
import type { Address, Instruction } from "@solana/kit";

import * as R from "@brot/sdk/read";
import * as T from "@brot/sdk/tx";

import { cakeResolveIx } from "../brot/questions-cake-flow";
import { joinPot, potConfirmIx, recordAll } from "../brot/questions-pot-flow";
import { ask, E8, openPot, potWorld, readPot } from "../brot/questions-pot-kit";
import { entriesOf } from "../brot/questions-pot-settle-kit";
import { expectOk, fundedWallet, now, send, setTime, type World } from "../brot/setup";
import { raw } from "./pot-join-both";

/** Sends `ix` (the pot is only named, as in ./pot-settle-parity.test.ts's `ship`; it does not read the summary: tests/sdk/pot-settle-parity.test.ts checks that). */
const ship = (w: World, _pot: Address, ix: Instruction) => send(w, [ix]);

describe("a pot's standing against the binary", () => {
  test("what an answer would pay: the standing's figure is what a real entry of that size, at that time, is paid", async () => {
    const stake = 10n ** 9n;
    // Prices at the baselines, then the end: each answer in turn rises most (BTC, SOL, ETH are answers 0, 1, 2).
    const ends = [
      [66_000n, 100n, 3_000n],
      [60_000n, 120n, 3_000n],
      [60_000n, 100n, 3_600n],
    ];
    for (const answer of [0, 1, 2]) {
      const w = await potWorld();
      const o = await openPot(w, ask(w, { orderDesc: 0 }));
      expectOk(o.sent);
      expectOk((await recordAll(w, o, 0, [60_000n * E8, 100n * E8, 3_000n * E8])).sent);
      const [x, y, entrant] = [
        await fundedWallet(w, 1_000n),
        await fundedWallet(w, 1_000n),
        await fundedWallet(w, 1_000n),
      ];
      expectOk(await joinPot(w, x, o, 0, 2n * stake));
      expectOk(await joinPot(w, y, o, 1, stake));
      // One SOL entered now on `answer`, whether it holds money or not, is what the standing says it pays if it wins.
      const rows = R.potStanding(R.decodePot(raw(w, o.pot)!), BigInt(now(w.client)), stake);
      expect(rows.map((r) => r.empty)).toEqual([false, false, true]);
      expectOk(await joinPot(w, entrant, o, answer, stake));
      setTime(w.client, (readPot(w, o.pot).deadline_at as bigint) + 30n);
      expectOk(
        (
          await recordAll(
            w,
            o,
            1,
            ends[answer]!.map((v) => v * E8),
          )
        ).sent,
      );
      expectOk(await send(w, [cakeResolveIx(o.cake, o.pot)]));
      expectOk(await send(w, [await potConfirmIx(w.team, o.pot)]));
      const entries = await entriesOf(w, o, [x.address, y.address, entrant.address]);
      for (const e of entries) {
        const total = R.decodePotEntry(raw(w, e.entry)!).joinCount;
        expectOk(
          await ship(
            w,
            o.pot,
            await T.buildPotTally({ pot: o.pot, baker: e.baker, answer: e.answer, from: 0, to: total }),
          ),
        );
      }
      expectOk(await ship(w, o.pot, await T.buildPotFinalize({ pot: o.pot })));
      const mine = entries.find((e) => e.baker === entrant.address)!;
      const owed = R.potOwed(R.decodePot(raw(w, o.pot)!), R.decodePotEntry(raw(w, mine.entry)!));
      expect([answer, mine.answer, owed.payout.amount]).toEqual([answer, answer, rows[answer]!.pays]);
    }
  });
});
