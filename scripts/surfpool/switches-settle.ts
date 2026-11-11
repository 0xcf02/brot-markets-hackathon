/**
 * Purpose: the settlement half of the switches rehearsal (scripts/surfpool/switches.ts; Sprint 37 lane s37c and its fix
 *          round), run with **every switch off**: the YES campaign's target touched (its proof) and the keeper's own
 *          cycle resolving it; past the deadlines a fresh BTC/USD price below the other targets and the cycle resolving
 *          them NO, the SOL/USD campaign voided by its stale feed; every late join tallied; past the windows each campaign
 *          finalized. Then what each wallet is owed is read from the SDK's math (switches-check.ts), and the keeper's
 *          cycle pays everything: the entries, the Turbo, the creator shares (a co-creator's part too), the prizes, the
 *          sponsor prize, Brot's fee, the unspent voucher's reclaim, the closes and the sweeps. In USDC, one winner has no
 *          USDC account (its payout is held until it opens its own) and one is frozen (its payout moves into its escrow,
 *          released once thawed). Every wallet's change equals what it was owed; the lamports and USDC units counted
 *          before and after are equal; every campaign, entry, join, prize, voucher and credit account is closed.
 * Version: 0.2.0 (the fix round: per-party money, a YES and a void, the held and escrowed USDC payouts, the joins)
 * Sprint:  37 (V1 switch-on), lane s37c
 */
import { generateKeyPairSigner } from "@solana/kit";

import {
  decodeCampaign,
  decodeEntry,
  escrowAddress,
  feeVaultAddress,
  Outcome,
  PROGRAM_ID,
  Status,
} from "@brot/sdk/read";
import * as B from "@brot/sdk/tx";

import { runCycle, type CycleContext } from "../../services/keeper/src/cycle";
import { account, airdrop, balance, expectOk, send } from "../validator/rpc";
import { writePrice } from "../validator/negative-price";
import type { Made } from "./switches-acts";
import { expectedPayouts, expectPaidAsOwed } from "./switches-check";
import { keeperContext, money, programAccounts, tokenAccounts } from "./switches-ledger";
import { BTC, YES_TARGET_PCT } from "./switches-open";
import { check, readConfigOf, say, SOL, type SwitchWorld } from "./switches-world";
import { setAtaState, units, writeAta } from "./usdc-world";

const travel = (w: SwitchWorld, at: bigint) =>
  w.rpc.call("surfnet_timeTravel", [{ absoluteTimestamp: Number(at) * 1000 }]);

async function cycle(ctx: CycleContext, label: string) {
  const r = await runCycle(ctx, false);
  const s = r.settle;
  say(
    "keeper",
    `${label}: resolved ${r.counts.resolved}, landed ${s.landed}, refused ${s.refused}, failed ${s.failed}`,
  );
  return r;
}

const campaignsOf = async (w: SwitchWorld, made: Made) =>
  Promise.all(made.campaigns.map(async (c) => ({ at: c.campaign, raw: await account(w.rpc, c.campaign) })));

/** Resolution, the tallies, the void and the finalizations, before anything is paid. */
async function resolveAndFinalize(
  w: SwitchWorld,
  made: Made,
  keeper: Awaited<ReturnType<typeof generateKeyPairSigner>>,
) {
  const resolver = keeperContext(w, keeper, false);
  await writePrice(w.rpc, "btc", { price: (BTC * (YES_TARGET_PCT + 2n)) / 100n, conf: 0n, age: 5n });
  await cycle(resolver, "the YES touch");
  check(decodeCampaign((await account(w.rpc, made.yes!))!).status === Status.InReview, "the YES campaign resolved");
  const live = await campaignsOf(w, made);
  const deadline = live.reduce(
    (m, c) => (c.raw && decodeCampaign(c.raw).deadlineAt > m ? decodeCampaign(c.raw).deadlineAt : m),
    0n,
  );
  await travel(w, deadline + 120n);
  // BTC/USD fresh past the deadline (NO for its campaigns); SOL/USD left stale, so its campaign is voided (StaleFeed).
  await writePrice(w.rpc, "btc");
  await cycle(resolver, "past the deadlines");
  const voided = decodeCampaign((await account(w.rpc, made.voided!))!);
  check(voided.outcome === Outcome.Void, "the SOL/USD campaign is voided by its stale feed");
  for (const a of (await programAccounts(w)).filter((a) => a.tag === "entry")) {
    const e = decodeEntry({ owner: PROGRAM_ID, data: a.data });
    if (e.joinsTallied >= e.joinCount) continue;
    const tally = await B.buildTallyLateJoins({
      campaign: e.campaign,
      baker: e.baker,
      from: e.joinsTallied,
      to: e.joinCount,
    });
    expectOk(await send(w.rpc, w.admin, [tally]), "tally_late_joins");
  }
  const ends = (await campaignsOf(w, made)).reduce(
    (m, c) => (c.raw && decodeCampaign(c.raw).reviewEndsAt > m ? decodeCampaign(c.raw).reviewEndsAt : m),
    0n,
  );
  await travel(w, ends + 5n);
  for (const c of made.campaigns) {
    const stored = decodeCampaign((await account(w.rpc, c.campaign))!);
    if (stored.status === Status.Settling || stored.status === Status.Settled) continue;
    expectOk(
      await send(w.rpc, w.admin, [await B.buildFinalizeCampaign({ campaign: c.campaign })]),
      `finalize ${c.label}`,
    );
  }
}

export async function settleAll(w: SwitchWorld, made: Made) {
  const config = await readConfigOf(w.rpc);
  check(config.switches.featuresEnabled === 0 && config.switches.kindsEnabled === 0, "settling with every switch off");
  await writeAta(w, w.feeRecipient.address, 0n); // where the USDC sweep goes
  await airdrop(w.rpc, await feeVaultAddress(), SOL / 10n); // the escrows' rent (spec §5.13: anyone may top it up)
  const keeper = await generateKeyPairSigner();
  await airdrop(w.rpc, keeper.address, 100n * SOL);
  await resolveAndFinalize(w, made, keeper);
  const owed = await expectedPayouts(w, made);
  const tokens = await tokenAccounts(w, made);
  const before = await money(w, made, tokens);
  const feesBefore = await balance(w.rpc, w.feeRecipient.address);
  const payer = keeperContext(w, keeper, true);
  let cycles = 0;
  const done = async () =>
    (await campaignsOf(w, made)).every((c) => c.raw === null) &&
    (await Promise.all(made.vouchers.map((v) => account(w.rpc, v)))).every((v) => v === null);
  const settleUntilIdle = async (most: number) => {
    for (let i = 0; i < most && !(await done()); i++)
      if ((await cycle(payer, `settle ${++cycles}`)).settle.landed === 0) break;
  };
  await settleUntilIdle(4);
  // The USDC winner with no account opens its own (decision 1: the keeper never does), its rent its own; the frozen
  // one is thawed; the next cycles pay the held payout, release the escrow and close.
  const missing = made.usdcMissing!;
  const usdcCampaign = made.campaigns.find((c) => c.usdc)!.campaign;
  const escrow = await escrowAddress(usdcCampaign, made.usdcFrozen!, w.mint);
  check(
    !(await done()) && (await account(w.rpc, usdcCampaign)) !== null,
    "the USDC campaign waits for its held payout",
  );
  const escrowed = await units(w, escrow);
  check(escrowed > 0n, `the frozen winner's payout moved into its escrow: ${escrowed} units`);
  const rent = await balance(w.rpc, missing.address);
  const open = await B.buildOpenUsdcAccount({ owner: missing, mint: w.mint });
  expectOk(await send(w.rpc, keeper, [open]), "the winner opens its own USDC account (the keeper pays the fee)");
  const ataRent = rent - (await balance(w.rpc, missing.address));
  await setAtaState(w, made.usdcFrozen!, 1);
  await settleUntilIdle(6);
  check((await account(w.rpc, escrow)) === null, "the escrow released to the thawed winner and closed");
  const after = await money(w, made, tokens);
  const left = await programAccounts(w);
  const tags = ["campaign", "entry", "join", "prizeSponsor", "voucher", "openingCredits"];
  check(
    tags.every((t) => !left.some((a) => a.tag === t)),
    `every campaign, entry, join, prize, voucher and credit account is closed (${left.length} left: ${[...new Set(left.map((a) => a.tag))].join(", ")})`,
  );
  check(
    after.lamports === before.lamports,
    `lamports counted before and after: ${before.lamports} = ${after.lamports}`,
  );
  check(after.usdc === before.usdc, `USDC units counted before and after: ${before.usdc} = ${after.usdc}`);
  const parties = await expectPaidAsOwed(
    w,
    made,
    owed,
    new Map([[missing.address as string, { sol: ataRent, usdc: 0n }]]),
  );
  const fees = (await balance(w.rpc, w.feeRecipient.address)) - feesBefore;
  check(fees > 0n, `the fee recipient received Brot's part through the sweep: ${fees} lamports`);
  return { cycles, before, after, fees, leftover: left.length, parties };
}
