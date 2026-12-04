/**
 * Purpose: questions 53, 54 and 55 on kind 19 (the Cake, F3 duels; QUESTION-FORMATS-SPEC 6.3) on the surfnet, in SOL and USDC:
 *          53 "SOL rises more than ETH over a week" on price proofs, 55 "whose stake pool's yield grows more" on the captured
 *          captured mainnet pools (written at their addresses, with their last update and total moved by hand each epoch, as the stake
 *          pool program is not on an offline surfnet), 54 "BONK rises more than WIF" which the devnet build REFUSES
 *          (`FeedNotOnList`: Brot's Pyth key does not fetch them, QUESTION-FORMATS-SPEC 3.2): its settlement stays on the host
 *          test (programs/brot-markets/tests/values_cake_bounds.rs) and here only the refusal is run. The LiteSVM references
 *          are tests/brot/questions-cake-price.test.ts and questions-cake-pools.test.ts.
 * Version: 0.1.0
 * Sprint:  56 (lane qp, Part A)
 */
import { Format, Outcome, SubjectSource, Status, VoidReason } from "@brot/sdk/read";

import { expectRefusal, expectOk, clock } from "../../validator/rpc";
import { newCx, readCampaign, record as recordCampaign, twoBakers } from "./campaign-flow";
import { contestAndReread } from "./campaign-contest";
import { payAll } from "./campaign-pay";
import { openCakeCampaign, record, resolveCake } from "./cake-flow";
import { E8, feedOf, fresh, minuteOf, proofsAt } from "./prices";
import { POOLS, poolOrder, writePool } from "./pools";
import type { Scenario } from "./scenarios";
import { advance, check, nowOf, pin, say, switchOn, travel, type QWorld } from "./world";

const WEEK = 7n * 86_400n;
const onGrid = (at: bigint, grid = 300n) => at - (((at % grid) + grid) % grid);
const price = (index: number, group: number) => ({ source: SubjectSource.PythPrice, group, feedIndex: index });

async function start(w: QWorld, usdc: boolean, sources: number[]) {
  await switchOn(w, "kind 19, F3 and its sources", {
    ...{ features: usdc ? 256 : 0, kinds: [19], formats: [Format.Duel], publicKinds: [19], sources },
  });
  return newCx(w, usdc);
}

/** Question 53: SOL against ETH on K8's proofs, both baselines at the opening's minute, both measures at the deadline. */
/** `voided`: the same duel, the contest sent to the admin who voids it (`TeamOutsideCause`): everything back, to the unit. */
async function q53(w: QWorld, usdc: boolean, voided = false) {
  const cx = await start(w, usdc, [SubjectSource.PythPrice]);
  const deadlineAt = onGrid((await nowOf(w)) + WEEK);
  const sol = feedOf("SOL");
  const eth = feedOf("ETH");
  const q = { format: Format.Duel, subjects: [price(sol.index, 0), price(eth.index, 1)], deadlineAt };
  const opening = await openCakeCampaign(cx, q, "question 53");
  expectOk(await opening.send(), "question 53: cake_create and the opening");
  const bakers = await twoBakers(cx, opening.campaign, opening.cake);
  recordCampaign(cx, "question 53", opening.campaign, [opening.creator.address, ...bakers.map((b) => b.address)]);
  const opens = (await readCampaign(cx, opening.campaign)).opensAt;
  const bases = await proofsAt(w, minuteOf(opens), [
    ["SOL", 100n * E8],
    ["ETH", 3_000n * E8],
  ]);
  expectOk(await record(cx, opening.campaign, "baseline", [0, 1], bases), "baselines");
  await advance(w, deadlineAt + 30n - (await nowOf(w)));
  const measures = await proofsAt(w, deadlineAt, [
    ["SOL", 110n * E8],
    ["ETH", 3_150n * E8],
  ]);
  expectOk(await record(cx, opening.campaign, "measure", [0, 1], measures), "measures");
  const cake = await resolveCake(cx, opening.campaign, opening.cake);
  check(cake.winners === 1, "the Cake's winner is answer 0: SOL rose 10%, ETH 5%");
  const c = await readCampaign(cx, opening.campaign);
  check(c.status === Status.InReview && c.outcome === Outcome.Yes, "question 53: YES, in review");
  // The SOL run is contested and re-proven in subject order (each baseline, then its measure); the USDC run waits its window out.
  const proofs = [bases[0]!, measures[0]!, bases[1]!, measures[1]!];
  await contestAndReread(
    cx,
    opening.campaign,
    opening.cake,
    voided ? [] : proofs,
    voided ? { stage: 2, void: true } : { stage: 1 },
  );
  const paid = await payAll(
    cx,
    voided ? { outcome: "Void", voidReason: VoidReason.TeamOutsideCause } : { outcome: "Yes" },
  );
  return `${voided ? "VOID by the admin after a contest" : "YES by SOL +10% over ETH +5%"}; ${paid.parties} wallets paid as owed; ${paid.left} program accounts left`;
}

/** Question 54: refused by the devnet build (BONK and WIF are not feeds Brot records). */
async function q54(w: QWorld, usdc: boolean) {
  const cx = await start(w, usdc, [SubjectSource.PythPrice]);
  const deadlineAt = onGrid((await nowOf(w)) + WEEK);
  // WIF's feed id is the lower of the two, so it is group 0 (as the LiteSVM guard test names it).
  const q = {
    format: Format.Duel,
    subjects: [price(feedOf("WIF").index, 0), price(feedOf("BONK").index, 1)],
    deadlineAt,
  };
  const opening = await openCakeCampaign(cx, q, "question 54");
  expectRefusal(await opening.send(), "FeedNotOnList", "question 54: BONK against WIF on the devnet build");
  return "EXCEPTION: refused FeedNotOnList by the devnet build, as questions-cake-guards.test.ts says; settles on the host (values_cake_bounds.rs, mainnet bytes)";
}

/** Question 55: pool A's yield above pool B's, E0 = E + 1 and E1 = E + 3, the pools rewritten each epoch. */
async function q55(w: QWorld, usdc: boolean) {
  const cx = await start(w, usdc, [SubjectSource.StakePoolYield]);
  const E = 1_216n;
  const at = (epoch: bigint, slotsIn: bigint) => epoch * 432_000n + slotsIn;
  const c0 = await travel(w, { slot: at(E, 100_000n) });
  pin(w);
  const T = c0.unixTimestamp - (100_000n * BigInt(w.slotMs)) / 1_000n;
  for (const p of POOLS) await writePool(w, p, E, 0n);
  await fresh(w);
  const [first, second] = poolOrder();
  const deadlineAt = onGrid(T + 650_000n);
  const pool = (p: typeof first, group: number) => ({ source: SubjectSource.StakePoolYield, group, pool: p.at });
  const q = {
    format: Format.Duel,
    subjects: [pool(first, 0), pool(second, 1)],
    deadlineAt,
    epochStart: E + 1n,
    epochEnd: E + 3n,
    orderDesc: first !== POOLS[0],
  };
  const opening = await openCakeCampaign(cx, q, "question 55");
  expectOk(await opening.send(), "question 55: cake_create and the opening");
  const bakers = await twoBakers(cx, opening.campaign, opening.cake);
  recordCampaign(cx, "question 55", opening.campaign, [opening.creator.address, ...bakers.map((b) => b.address)]);
  const accounts = [first.at, second.at];
  await travel(w, { slot: at(E + 1n, 10n) });
  for (const p of POOLS) await writePool(w, p, E + 1n, 0n);
  expectOk(await record(cx, opening.campaign, "baseline", [0, 1], accounts), "baselines in E0");
  say("clock", `epoch ${(await clock(w.rpc)).epoch}: baselines recorded; the join lock starts at E1 - 1`);
  await travel(w, { slot: at(E + 3n, 10n) });
  for (const p of POOLS) await writePool(w, p, E + 3n, p === POOLS[0] ? 20n : 5n);
  expectOk(await record(cx, opening.campaign, "measure", [0, 1], accounts), "measures in E1");
  const cake = await resolveCake(cx, opening.campaign, opening.cake);
  check(cake.winners === 1, "the Cake's winner is answer 0: pool A grew 20 bps, pool B 5");
  const c = await readCampaign(cx, opening.campaign);
  check(c.status === Status.InReview && c.outcome === Outcome.Yes, "question 55: YES, in review");
  // The SOL run is contested: a pool has nothing a later read can prove, so the re-read goes to stage 2 and the admin confirms.
  await contestAndReread(cx, opening.campaign, opening.cake, [], { stage: 2 });
  const paid = await payAll(cx, { outcome: "Yes" });
  return `YES by pool A +20 bps over B +5; ${paid.parties} wallets paid as owed; ${paid.left} program accounts left`;
}

export const duelRuns: Record<string, Scenario> = {
  "53": (w, u) => q53(w, u),
  "53x": (w, u) => q53(w, u, true),
  "54": q54,
  "55": q55,
};
export const SLOT_MS_OF: Record<string, number> = { "55": 400 };
