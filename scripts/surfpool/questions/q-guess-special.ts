/**
 * Purpose: question 79's two special runs on the surfnet, in SOL and USDC (QUESTION-FORMATS-SPEC 6.7 and 7.2, I27): `79h` a HOSTILE
 *          first claim (US$100, a radius no guess stands within) recounted by the pair pass until the radius is confirmed, in at
 *          most `floor(log2(distinct distances)) + 1` passes, then the pot paid to the unit; `79b` a pot whose first pass fails
 *          (a claim of US$1.50) and is left half-recounted, refused one second before the 30-day backstop and REFUNDED at it
 *          (a Refund, `MissedWindow`, every entry whole, the opening fee back), each wallet counted against the SDK's math.
 *          The LiteSVM references are questions-guess-count.test.ts and questions-guess-backstop.test.ts.
 * Version: 0.1.0
 * Sprint:  56 (lane qp, Part B)
 */
import {
  decodePotEntry,
  guessCandidates,
  guessPassBound,
  PotSettleMode,
  potEntryAddress,
  VoidReason,
} from "@brot/sdk/read";
import * as B from "@brot/sdk/tx";

import { account, expectOk, expectRefusal, send } from "../../validator/rpc";
import type { Cx } from "./campaign-flow";
import { readPot, review, type PotRef } from "./pot-flow";
import { payPot } from "./pot-pay";
import { guessToMeasure, MEASURED, RIGHT } from "./q-guess";
import { E8 } from "./prices";
import type { Scenario } from "./scenarios";
import { advance, check, nowOf, say, type QWorld } from "./world";

const LIMIT = 2_592_000n;
const GRID = { min: 50n * E8, max: 150n * E8, step: E8 };
type Baker = { address: string };

/** Every entry of the pot counted once more in the pass the last `pot_guess_recount` opened. */
export async function countAgain(cx: Cx, p: PotRef, bakers: Baker[], only = bakers.length) {
  for (const b of bakers.slice(0, only)) {
    const ix = await B.buildPotTally({
      pot: p.pot,
      baker: b.address as never,
      answer: 0,
      from: 0,
      to: 0,
      recount: true,
    });
    expectOk(await send(cx.w.rpc, cx.keeper, [ix]), "pot_tally (recount)");
  }
}

/** The first pass: each entry's joins read. */
export async function firstPass(cx: Cx, p: PotRef, bakers: Baker[], only = bakers.length) {
  for (const b of bakers.slice(0, only)) {
    const e = decodePotEntry((await account(cx.w.rpc, await potEntryAddress(p.pot, b.address as never, 0)))!);
    const ix = await B.buildPotTally({ pot: p.pot, baker: e.baker, answer: 0, from: 0, to: e.joinCount });
    expectOk(await send(cx.w.rpc, cx.keeper, [ix]), "pot_tally");
  }
}

async function hostile(w: QWorld, usdc: boolean) {
  const { cx, p, bakers } = await guessToMeasure(w, usdc, true);
  const bound = guessPassBound(guessCandidates(GRID, MEASURED));
  expectOk(
    await send(w.rpc, cx.keeper, [await B.buildCakeResolve({ owner: p.pot, pot: true, radius: 100n * E8 })]),
    "cake_resolve",
  );
  await review(cx, p, "confirm");
  await firstPass(cx, p, bakers);
  let passes = 0;
  while ((await readPot(cx, p.pot)).guessState === 2) {
    expectOk(
      await send(w.rpc, cx.keeper, [await B.buildPotGuessRecount({ pot: p.pot, radius: 0n })]),
      "pot_guess_recount",
    );
    await countAgain(cx, p, bakers);
    if (++passes > 30) throw new Error("the recount never ended");
  }
  const pot = await readPot(cx, p.pot);
  check(pot.guessState === 3 && pot.guess.radiusConfirmed === RIGHT, "79h: the radius is confirmed at US$0.50");
  check(passes + 1 <= bound, `79h: ${passes + 1} passes counted, the bound is ${bound}`);
  const paid = await payPot(cx, p, { outcome: "Yes", winners: 1, guess: { measured: MEASURED, radius: RIGHT } });
  return `hostile claim US$100 confirmed after ${passes + 1} passes (bound ${bound}); ${paid.parties} wallets paid as owed`;
}

async function backstop(w: QWorld, usdc: boolean) {
  const { cx, p, bakers } = await guessToMeasure(w, usdc, true);
  expectOk(
    await send(w.rpc, cx.keeper, [await B.buildCakeResolve({ owner: p.pot, pot: true, radius: 150_000_000n })]),
    "cake_resolve",
  );
  await review(cx, p, "confirm");
  await firstPass(cx, p, bakers);
  check((await readPot(cx, p.pot)).guessState === 2, "79b: the first pass failed (US$1.50 is not the radius)");
  expectOk(
    await send(w.rpc, cx.keeper, [await B.buildPotGuessRecount({ pot: p.pot, radius: 0n })]),
    "pot_guess_recount",
  );
  await countAgain(cx, p, bakers, 1);
  const finalAt = (await readPot(cx, p.pot)).finalAt;
  await advance(w, finalAt + LIMIT - 1n - (await nowOf(w)));
  expectRefusal(
    await send(w.rpc, cx.keeper, [await B.buildPotFinalize({ pot: p.pot })]),
    "RadiusUnconfirmed",
    "79b: one second before the limit",
  );
  await advance(w, finalAt + LIMIT - (await nowOf(w)));
  expectOk(await send(w.rpc, cx.keeper, [await B.buildPotFinalize({ pot: p.pot })]), "pot_finalize at the backstop");
  const pot = await readPot(cx, p.pot);
  check(
    pot.settleMode === PotSettleMode.Refund && pot.backstop === 1 && pot.voidReason === VoidReason.MissedWindow,
    "79b: a Refund, MissedWindow, backstop 1",
  );
  const paid = await payPot(cx, p, { outcome: "Void", voidReason: VoidReason.MissedWindow }, { finalized: true });
  say("79b", "every entry paid whole (potOwed's Refund), the opening fee back to its payer");
  return `refunded at the backstop (final_at + 30 days); ${paid.parties} wallets paid as owed`;
}

export const guessSpecialRuns: Record<string, Scenario> = { "79h": hostile, "79b": backstop };
