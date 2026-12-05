/**
 * Purpose: question 137 on kind 19's F2 (QUESTION-FORMATS-SPEC 6.3; a stake pool's SOL per token from epoch E0 to epoch E1, Above or Below
 *          a line in basis points) on the surfnet, in SOL and USDC: JitoSOL's captured MAINNET pool (written at its own address with its
 *          last update and total moved by hand each epoch, as the stake pool program is not on an offline surfnet) rises 20 bps from E0
 *          to E1 against a line of 15, so Above (YES) wins. E0 is the first epoch after the opening, E1 two later; the baseline and the
 *          measure are recorded once the pool's update of that epoch has run; the contest goes to stage 2 (a pool has nothing a later
 *          read can prove) and the admin confirms. The LiteSVM reference is tests/brot/questions-cake-pools.test.ts (the F2 test).
 * Version: 0.1.0
 * Sprint:  57 (lane qw, A7)
 */
import { Format, Outcome, Status, SubjectSource } from "@brot/sdk/read";

import { clock, expectOk } from "../../validator/rpc";
import { newCx, readCampaign, record as recordCampaign, twoBakers } from "./campaign-flow";
import { contestAndReread } from "./campaign-contest";
import { payAll } from "./campaign-pay";
import { openCakeCampaign, record, resolveCake } from "./cake-flow";
import { fresh } from "./prices";
import { POOLS, writePool } from "./pools";
import type { Scenario } from "./scenarios";
import { check, pin, say, switchOn, travel, type QWorld } from "./world";

const onGrid = (at: bigint, grid = 300n) => at - (((at % grid) + grid) % grid);
/** The line in basis points of SOL per token, and what the pool rises by at E1 (its total over the captured supply): 20 over 15 is Above. */
const LINE_BPS = 15n;
const RISE_BPS = 20n;

/** Question 137: one pool's SOL per token against a line, E0 = E + 1 and E1 = E + 3, the pool rewritten each epoch. */
async function q137(w: QWorld, usdc: boolean) {
  await switchOn(w, "kind 19, F2 and its source", {
    ...{ features: usdc ? 256 : 0, kinds: [19], formats: [Format.OverUnder], publicKinds: [19] },
    sources: [SubjectSource.StakePoolYield],
  });
  const cx = await newCx(w, usdc);
  const E = 1_216n;
  const at = (epoch: bigint, slotsIn: bigint) => epoch * 432_000n + slotsIn;
  const c0 = await travel(w, { slot: at(E, 100_000n) });
  pin(w);
  const T = c0.unixTimestamp - (100_000n * BigInt(w.slotMs)) / 1_000n;
  const pool = POOLS[0];
  await writePool(w, pool, E, 0n);
  await fresh(w);
  const q = {
    format: Format.OverUnder,
    subjects: [{ source: SubjectSource.StakePoolYield, pool: pool.at }],
    deadlineAt: onGrid(T + 650_000n),
    epochStart: E + 1n,
    epochEnd: E + 3n,
    line: LINE_BPS,
  };
  const opening = await openCakeCampaign(cx, q, "question 137");
  expectOk(await opening.send(), "question 137: cake_create and the opening");
  const bakers = await twoBakers(cx, opening.campaign, opening.cake);
  recordCampaign(cx, "question 137", opening.campaign, [opening.creator.address, ...bakers.map((b) => b.address)]);
  await travel(w, { slot: at(E + 1n, 10n) });
  await writePool(w, pool, E + 1n, 0n);
  expectOk(await record(cx, opening.campaign, "baseline", [0], [pool.at]), "baseline in E0");
  say("clock", `epoch ${(await clock(w.rpc)).epoch}: the baseline is recorded; the join lock starts at E1 - 1`);
  await travel(w, { slot: at(E + 3n, 10n) });
  await writePool(w, pool, E + 3n, RISE_BPS);
  expectOk(await record(cx, opening.campaign, "measure", [0], [pool.at]), "measure in E1");
  const cake = await resolveCake(cx, opening.campaign, opening.cake);
  check(
    cake.winners === 1,
    `the Cake's winner is answer 0 (Above): the pool rose ${RISE_BPS} bps over a line of ${LINE_BPS}`,
  );
  const c = await readCampaign(cx, opening.campaign);
  check(c.status === Status.InReview && c.outcome === Outcome.Yes, "question 137: YES (Above), in review");
  // A pool has nothing a later read can prove, so the contest goes to stage 2 and the admin confirms (as in 55), in both currencies.
  await contestAndReread(cx, opening.campaign, opening.cake, [], { stage: 2 });
  const paid = await payAll(cx, { outcome: "Yes" });
  return `YES (Above) by a pool +${RISE_BPS} bps over a line of ${LINE_BPS}; ${paid.parties} wallets paid as owed; ${paid.left} program accounts left`;
}

export const yieldLineRuns: Record<string, Scenario> = { "137": q137 };
