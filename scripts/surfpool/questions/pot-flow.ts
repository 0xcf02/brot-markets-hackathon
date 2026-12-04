/**
 * Purpose: a pot's life on the surfnet for the question runs (Sprint 56, lane qp; QUESTION-FORMATS-SPEC 4.2, 5.1, 7.1 and
 *          7.8), through the SDK's builders as the site and the keeper build them: the opening by a paying wallet (the key
 *          the SDK computes), the joins on any answer (Turbo, a guess, a race's lock accounts), `cake_record` through
 *          `buildPotRecord`, `cake_resolve`, the review (the team's confirm, or the 12-hour window crossed by a time travel),
 *          the tallies and the snapshot. What the pot pays and its close are ./pot-pay.ts's.
 * Version: 0.1.0
 * Sprint:  56 (lane qp, Part A)
 */
import type { Address, KeyPairSigner } from "@solana/kit";

import {
  decodeCake,
  decodePot,
  decodePotEntry,
  potAddress,
  potCakeAddress,
  potEntryAddress,
  potKeyOf,
  potVaultAddress,
  questionAddress,
  ContestDecision,
  ContestStage,
  Status,
  Tier,
  VoidReason,
  type Cake,
  type Pot,
  type PotAsk,
} from "@brot/sdk/read";
import * as B from "@brot/sdk/tx";

import { account, expectOk, send, type Sent } from "../../validator/rpc";
import { readConfigOf } from "../switches-world";
import type { Cx } from "./campaign-flow";
import { chargedSend, openingRents, quoteOf, ratesOf, rent } from "./facts";
import * as M from "./mutant";
import { fresh } from "./prices";
import { advance, nowOf, SOL, USD, wallet } from "./world";

export type PotRef = {
  pot: Address;
  cake: Address;
  vault: Address;
  question: Address;
  key: Uint8Array;
  ask: PotAsk;
  creator: KeyPairSigner;
  label: string;
};

/** Opens `ask` by a fresh paying creator (50 SOL, or 2,000 USDC with it); the opening is checked. */
export async function openPot(
  cx: Cx,
  ask: PotAsk,
  label: string,
  o: { house?: boolean; operators?: Address[] } = {},
): Promise<PotRef> {
  const { w } = cx;
  // A house demonstration is free and the house opener's, its operator keys named in its Cake (QUESTION-FORMATS-SPEC 7.9).
  const creator = o.house ? w.houseOpener : await wallet(w, 50n, cx.usdc ? 2_000n * USD : undefined);
  await fresh(w);
  const config = await readConfigOf(w.rpc);
  const key = potKeyOf(ask, cx.usdc ? 1 : 0, await nowOf(w), "devnet");
  const usdc = cx.usdc ? { mint: w.mint } : undefined;
  const ix = o.house
    ? await B.buildHousePotOpen({
        ...{ opener: creator, ask, questionKey: key, usdc, operators: o.operators },
        expectedParamsVersion: config.paramsVersion,
      })
    : await B.buildPotOpen({
        ...{ creator, ask, questionKey: key, tier: Tier.Loaf, usdc },
        ...{ maxLamports: cx.usdc ? 500n * USD : 100n * SOL, expectedParamsVersion: config.paramsVersion },
      });
  const quote = await quoteOf(cx, config, o.house === true);
  const rents = await openingRents(cx, { pot: true, cake: true });
  const owes = cx.usdc ? { sol: rents, usdc: quote.paid } : { sol: rents + quote.paid, usdc: 0n };
  expectOk(await chargedSend(cx, creator, [ix], owes, `${label}: the opening`), `${label}: pot_open`);
  const pot = await potAddress(key);
  await M.feerate(w.rpc, pot, true);
  const ref = {
    ...{ pot, key, ask, creator, label },
    ...{ cake: await potCakeAddress(pot), vault: await potVaultAddress(pot), question: await questionAddress(key) },
  };
  cx.facts.opens.set(pot, { owner: pot, house: o.house === true, quote });
  cx.made.campaigns.push({ label, campaign: pot, usdc: cx.usdc, parties: [creator.address] });
  cx.made.parties.push(creator.address);
  return ref;
}

export const readPot = async (cx: Cx, pot: Address): Promise<Pot> => decodePot((await account(cx.w.rpc, pot))!);
export const readPotCake = async (cx: Cx, cake: Address): Promise<Cake> => decodeCake((await account(cx.w.rpc, cake))!);

/** A baker on `answer` with `amount` (Turbo and a guess optional), the entry's total and next join read from the chain. */
export async function joinPot(
  cx: Cx,
  baker: KeyPairSigner,
  p: PotRef,
  answer: number,
  amount: bigint,
  o: { turbo?: bigint; guess?: bigint; lock?: Address[] } = {},
): Promise<Sent> {
  await fresh(cx.w);
  const entry = await account(cx.w.rpc, await potEntryAddress(p.pot, baker.address, answer));
  const stored = entry ? decodePotEntry(entry) : null;
  const ix = await B.buildPotJoin({
    ...{ baker, pot: p.pot, answer, amount, minReturnBps: 0, lockAccounts: o.lock },
    ...{ expectedEntryTotal: stored?.amount ?? 0n, joinIndex: stored?.joinCount ?? 0 },
    ...{ maxTurboLamports: o.turbo ?? 0n, guess: o.guess ?? 0n },
    usdc: cx.usdc ? { mint: cx.w.mint } : undefined,
  });
  const rates = await ratesOf(cx);
  const turbo = o.turbo === undefined ? 0n : (amount * BigInt(rates.turboSurchargeBps)) / 10_000n;
  const rents = (stored ? 0n : await rent(cx, 192)) + (await rent(cx, 160));
  const owes = cx.usdc ? { sol: rents, usdc: amount + turbo } : { sol: rents + amount + turbo, usdc: 0n };
  const extra = await M.overdebit(baker, p.vault, p.pot, cx.usdc ? cx.w.mint : undefined);
  const sent = await chargedSend(cx, baker, [ix, ...extra], owes, `a join on answer ${answer}`);
  if (sent.ok)
    cx.facts.joins.push({
      ...{ owner: p.pot, baker: baker.address, answer, amount, turbo, guess: o.guess ?? 0n },
      at: await nowOf(cx.w),
    });
  return sent;
}

/** A fresh baker (5 SOL, or 200 USDC with it), listed among the wallets that may be paid. */
export async function newBaker(cx: Cx, p: PotRef): Promise<KeyPairSigner> {
  const baker = await wallet(cx.w, 20n, cx.usdc ? 500n * USD : undefined);
  cx.made.campaigns.find((c) => c.campaign === p.pot)!.parties.push(baker.address);
  cx.made.parties.push(baker.address);
  return baker;
}

/** The unit of a stake: 1 SOL, or 10 USDC. */
export const unitOf = (cx: Cx) => (cx.usdc ? 10n * USD : SOL);

/** `cake_record` by the keeper's wallet through `buildPotRecord`. */
export async function recordPot(
  cx: Cx,
  p: PotRef,
  what: "baseline" | "measure" | "stamp" | "touch" | "crossing" | "liveness",
  o: { subjects?: number[]; proofs?: Address[]; at?: bigint } = {},
): Promise<Sent> {
  const cake = await readPotCake(cx, p.cake);
  const ix = await B.buildPotRecord({ pot: p.pot, cake, what, ...o });
  return send(cx.w.rpc, cx.keeper, [ix]);
}

/** `cake_resolve` by the keeper's wallet (a guess pot's claimed `radius` when given); the pot then reads InReview or Void. */
export async function resolvePot(cx: Cx, p: PotRef, radius?: bigint) {
  const ix = await B.buildCakeResolve({ owner: p.pot, pot: true, radius });
  expectOk(await send(cx.w.rpc, cx.keeper, [ix]), `${p.label}: cake_resolve`);
  return readPot(cx, p.pot);
}

/** How a pot's review ends: the team's confirm, the 12-hour window crossed, or a contest at stage 1 re-proven by `proofs`. */
export type Ending = "confirm" | "window" | { contest: Address[]; escalate?: boolean };

/** The review (QUESTION-FORMATS-SPEC 7.8) and its ending. */
export async function review(cx: Cx, p: PotRef, ending: Ending) {
  const pot = await readPot(cx, p.pot);
  if (pot.status !== Status.InReview) throw new Error(`${p.label}: the pot is not in review (status ${pot.status})`);
  const { w } = cx;
  if (ending === "confirm") {
    const ix = await B.buildTeamPotConfirm({ teamMember: w.team, pot: p.pot });
    expectOk(await send(w.rpc, w.team, [ix]), `${p.label}: team_pot_confirm`);
  } else if (ending === "window") {
    await advance(w, pot.reviewEndsAt - (await nowOf(w)) + 5n);
  } else {
    const open = await B.buildTeamPotOpenContest({ teamMember: w.team, pot: p.pot, stage: ContestStage.Stage1 });
    expectOk(await send(w.rpc, w.team, [open]), `${p.label}: team_pot_open_contest`);
    // A Cake no later read can prove (the Clock, a pool) sends its empty page to stage 2 at once; a price Cake waits stage 1's 24 hours.
    if (!ending.escalate) {
      const stage = await readPot(cx, p.pot);
      await advance(w, stage.contestStageEndsAt - (await nowOf(w)) + 5n);
    }
    const reread = await B.buildPotReread({ pot: p.pot, proofs: ending.contest });
    expectOk(await send(w.rpc, cx.keeper, [reread]), `${p.label}: pot_reread`);
    let done = await readPot(cx, p.pot);
    if (!ending.escalate && done.finalAt !== 0n && done.contestState !== ContestStage.Stage1)
      throw new Error(`${p.label}: the contest ended at stage ${done.contestState}, a re-proof ends it at stage 1`);
    if (ending.escalate) {
      const decide = await B.buildAdminPotDecide({
        ...{ admin: w.admin, pot: p.pot, decision: ContestDecision.Confirm, voidReason: VoidReason.None },
        noteHash: new Uint8Array(32).fill(9),
      });
      expectOk(await send(w.rpc, w.admin, [decide]), `${p.label}: admin_pot_decide`);
      done = await readPot(cx, p.pot);
    }
    if (done.finalAt === 0n) throw new Error(`${p.label}: the contest did not end the question`);
  }
}
