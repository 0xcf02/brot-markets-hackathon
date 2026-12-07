/**
 * Purpose: the race's two special runs on the surfnet, in SOL and USDC (QUESTION-FORMATS-SPEC 3.4 and 6.8, Sprint 52 part B): a
 *          race on BTC and SOL that NOBODY touches. `85n`: every price subject is proven alive at the deadline (`cake_record`
 *          "liveness", K8's proof of its first update at or after it), the race is refused as not resolvable before its book
 *          closes, resolves "none" at the close, and is paid to the unit. `85v`: the same race with no liveness record is
 *          VOIDED (`MissedWindow`, a house failure) once the price grace has passed: nobody keeps a unit, Brot keeps nothing,
 *          the opening fee goes back to the opener. The LiteSVM reference is tests/brot/questions-race-live.test.ts.
 * Version: 0.1.1 (Sprint 58, lane qw: tracked price feeds are per world; 0.1.0)
 * Sprint:  56 (lane qp, Part B); 58
 */
import { Format, VoidReason, type PotAsk } from "@brot/sdk/read";

import { expectOk, expectRefusal, send } from "../../validator/rpc";
import { type Cx } from "./campaign-flow";
import * as B from "@brot/sdk/tx";
import { joinPot, newBaker, openPot, readPot, readPotCake, recordPot, review, unitOf, type PotRef } from "./pot-flow";
import * as M from "./mutant";
import { payPot } from "./pot-pay";
import { finish, potStart, weekAhead } from "./q-pot";
import { subject } from "./q-race";
import { E8, LIVE, proofsAt, sponsoredOf, track } from "./prices";
import type { Scenario } from "./scenarios";
import { advance, check, nowOf, type QWorld } from "./world";

const SYMBOLS = ["BTC", "SOL"];

async function open(w: QWorld, usdc: boolean) {
  const cx = await potStart(w, usdc, [Format.Race]);
  for (const s of SYMBOLS) track(w, s);
  const ask: PotAsk = {
    format: Format.Race,
    answerCount: 3,
    subjects: SYMBOLS.map((s) => subject(s, false)),
    deadlineAt: await weekAhead(w),
    values: [100_000n * E8, 140n * E8],
  };
  const p = await openPot(cx, ask, "race, no touch");
  const live = await Promise.all(SYMBOLS.map(sponsoredOf));
  const unit = unitOf(cx);
  expectOk(await joinPot(cx, await newBaker(cx, p), p, 1, 2n * unit, { lock: live }), "join SOL");
  expectOk(await joinPot(cx, await newBaker(cx, p), p, 2, unit, { lock: live }), "join none");
  return { cx, p, deadline: ask.deadlineAt };
}

const resolveTx = (cx: Cx, p: PotRef) =>
  B.buildCakeResolve({ owner: p.pot, pot: true }).then((ix) => send(cx.w.rpc, cx.keeper, [ix]));

async function none(w: QWorld, usdc: boolean) {
  const { cx, p, deadline } = await open(w, usdc);
  await advance(w, deadline + 100n - (await nowOf(w)));
  expectRefusal(await resolveTx(cx, p), "NotResolvableYet", "85n: before any liveness record");
  for (const [i, s] of SYMBOLS.entries()) {
    const proofs = await proofsAt(w, deadline, [[s, LIVE[s]!]]);
    expectOk(await recordPot(cx, p, "liveness", { subjects: [i], proofs }), `85n: ${s} is alive at the deadline`);
  }
  const closes = (await readPotCake(cx, p.cake)).bookClosesAt;
  await advance(w, closes - (await nowOf(w)));
  expectOk(await resolveTx(cx, p), "cake_resolve at the book's close");
  return finish(cx, p, 0b100, usdc ? "window" : "confirm");
}

async function voided(w: QWorld, usdc: boolean) {
  const { cx, p, deadline } = await open(w, usdc);
  const grace = BigInt((await readPotCake(cx, p.cake)).priceGraceSecs);
  await advance(w, deadline + grace + 1n - (await nowOf(w)));
  expectOk(await resolveTx(cx, p), "cake_resolve past the price grace");
  const cake = await readPotCake(cx, p.cake);
  const pot = await readPot(cx, p.pot);
  check(cake.state === 2 && cake.voidReason === VoidReason.MissedWindow, "85v: the Cake is void by MissedWindow");
  await M.voidreason(cx.w.rpc, p.pot, VoidReason.UnreadableAccount);
  await review(cx, p, usdc ? "window" : "confirm");
  const paid = await payPot(cx, p, { outcome: "Void", voidReason: VoidReason.MissedWindow });
  return `voided without liveness (void reason ${pot.voidReason}); ${paid.parties} wallets paid back as owed`;
}

export const raceSpecialRuns: Record<string, Scenario> = { "85n": none, "85v": voided };
