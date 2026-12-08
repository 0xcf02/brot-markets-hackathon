/**
 * Purpose: question 52 on kind 10, `StakeShareAtLeast` (QUESTION-FORMATS-SPEC 3.3 and 6.1), on the surfnet, in SOL and USDC: "does
 *          validator V pass 3% of the stake in epoch E?" on the CAPTURED MAINNET vote account (`vote-mainnet-top`). Surfpool answers 0 to
 *          epoch stake, so only the NO half of the path runs here: opened, joined on both sides, resolved NO in E, reviewed, paid to
 *          the unit and closed. Its YES (a validator at exactly 3%, a lamport short, past the epoch, a closed vote account) is
 *          Mollusk's, which injects epoch stake: programs/brot-markets/tests/stake_share_mollusk.rs.
 * Version: 0.1.1 (Sprint 58, lane qw: fixtures resolve from the file, not the cwd; 0.1.0)
 * Sprint:  56 (lane qp, Part B); 58
 */
import { readFileSync } from "node:fs";

import { address } from "@solana/kit";

import { Outcome, ReaderKind, Status, VoidReason } from "@brot/sdk/read";

import { expectOk, rentFor, send } from "../../validator/rpc";
import { setAccount } from "../../validator/surfnet";
import { fixturePath } from "../../validator/repo-path";
import { newCx, openKind, readCampaign, record, resolve, tallyAndFinalize, twoBakers } from "./campaign-flow";
import { contestAndReread } from "./campaign-contest";
import { payAll } from "./campaign-pay";
import { fresh } from "./prices";
import type { Scenario } from "./scenarios";
import { check, nowOf, switchOn, travel, type QWorld } from "./world";

const VOTE = JSON.parse(readFileSync(fixturePath("index.json"), "utf8"))["vote-mainnet-top"] as { address: string };
const SLOTS = 432_000n;
const onGrid = (at: bigint, grid = 300n) => at - (((at % grid) + grid) % grid);

async function q52(w: QWorld, usdc: boolean) {
  await switchOn(w, "kind 10 and the vote-stake source", {
    features: usdc ? 256 : 0,
    kinds: [ReaderKind.StakeShareAtLeast],
    publicKinds: [ReaderKind.StakeShareAtLeast],
    sources: [3],
  });
  const bytes = new Uint8Array(readFileSync(fixturePath("vote-mainnet-top.bin")));
  const vote = address(VOTE.address);
  await setAccount(w.rpc, vote, {
    lamports: await rentFor(w.rpc, bytes.length),
    data: bytes,
    owner: "Vote111111111111111111111111111111111111111",
  });
  const c0 = await travel(w, { slot: 523_000_000n });
  // Kind 10 reads the vote account and the epoch stake, not the epoch's start: no pin.
  await fresh(w);
  const cx = await newCx(w, usdc);
  const epoch = c0.epoch + 1n;
  const deadlineAt = onGrid((await nowOf(w)) + 7n * 86_400n);
  const opening = await openKind(
    cx,
    { kind: ReaderKind.StakeShareAtLeast, metric: vote, target: 300n, deadlineAt, epoch },
    "question 52",
  );
  expectOk(await opening.send(), "question 52: the opening");
  const bakers = await twoBakers(cx, opening.campaign, vote);
  record(cx, "question 52", opening.campaign, [opening.creator.address, ...bakers.map((b) => b.address)]);
  const at = await travel(w, { slot: epoch * SLOTS + 1_000n });
  await fresh(w);
  check(at.unixTimestamp < deadlineAt, "question 52: epoch E is read before the deadline");
  expectOk(await resolve(cx, opening.campaign, vote), "question 52: resolve_campaign");
  const c = await readCampaign(cx, opening.campaign);
  check(
    c.status === Status.InReview && c.outcome === Outcome.No && c.voidReason === VoidReason.None,
    "question 52: NO in E (Surfpool's epoch stake is 0)",
  );
  if (usdc) await tallyAndFinalize(cx);
  else await contestAndReread(cx, opening.campaign, vote, [], { stage: 1 });
  const paid = await payAll(cx, { outcome: "No" });
  return `NO in epoch ${epoch} (epoch stake 0; the YES is Mollusk's); ${paid.parties} wallets paid as owed`;
}

export const stakeRuns: Record<string, Scenario> = { "52": q52 };
