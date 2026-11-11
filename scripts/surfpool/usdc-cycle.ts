/**
 * Purpose: a USDC campaign's whole cycle on Surfpool (Sprint 29b, the founders' condition for the audit [FD
 *          2026-10-29]): on an offline surfnet, with the real USDC mint's bytes (a captured mainnet fixture) and test
 *          balances written locally (./usdc-world.ts), a creator opens a paid Loaf in USDC with a co-creator; two
 *          bakers join; the price reader records NO; the joins are tallied and the snapshot taken; the winner's ATA is
 *          frozen, so its payout moves into its escrow and the campaign settles, collects and closes all the same; once
 *          thawed, `escrow_release` pays the winner and returns the escrow's rent to the fee vault; the fee vault's
 *          USDC is swept (./usdc-settle.ts). Every unit is counted at each step: none made, none lost.
 * Version: 0.0.1
 * Sprint:  29b (USDC: the escrow, the co-creator's full split and a changeable mint)
 *
 * Run `bun run scripts/surfpool/usdc-cycle.ts` after `bun run build:program`, with `surfpool` on PATH (or
 * SURFPOOL_BIN). It re-runs itself in a loopback-only network namespace (`--no-isolation` skips that) and sends nothing
 * to any cluster. Any failed check exits 1.
 */
import type { Address } from "@solana/kit";

import {
  configAddress,
  Currency,
  decodeEntry,
  decodeGlobalConfig,
  entryAddress,
  escrowAddress,
  feeVaultAddress,
  feeVaultTokenAddress,
  ReaderKind,
  Side,
  Tier,
  vaultTokenAddress,
} from "@brot/sdk/read";
import * as B from "@brot/sdk/tx";

import * as P from "../../tests/brot/program";
import { isolateOrExit } from "../validator/isolate";
import { account, airdrop, clock, expectOk, send } from "../validator/rpc";
import { refreshPrices } from "../validator/world";
import { settleReleaseSweep } from "./usdc-settle";
import * as U from "./usdc-world";

isolateOrExit(import.meta.path);

const { check, readCampaign, say } = U;
const travel = (w: U.UsdcWorld, at: bigint) =>
  w.rpc.call("surfnet_timeTravel", [{ absoluteTimestamp: Number(at) * 1000 }]);

async function run(w: U.UsdcWorld) {
  const usdc = { mint: w.mint };
  const [creator, co, yes, no] = [
    await U.wallet(w, 10n, 2_000n * U.USD),
    await U.wallet(w, 1n, 0n),
    await U.wallet(w, 1n, 1_000n * U.USD),
    await U.wallet(w, 1n, 1_000n * U.USD),
  ];
  const feeVault = await feeVaultAddress();
  const feeToken = await feeVaultTokenAddress(w.mint);
  check(
    (await account(w.rpc, feeToken))?.owner === "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA",
    `admin_set_usdc created the fee vault's token account ${feeToken} for ${w.mint}`,
  );
  // The fee vault advances an escrow's rent from its SOL above its minimum (Sprint 29b): anyone may top it up.
  await airdrop(w.rpc, feeVault, U.SOL / 10n);
  const wallets = [creator, co, yes, no].map((s) => s.address);
  const atas = await Promise.all(wallets.map((a) => B.ataAddress(a, w.mint)));
  const tracked = async (campaign: Address) => {
    const at = [...atas, feeToken, await vaultTokenAddress(campaign)];
    for (const who of wallets) at.push(await escrowAddress(campaign, who, w.mint));
    return (await Promise.all(at.map((a) => U.units(w, a)))).reduce((sum, x) => sum + x, 0n);
  };

  // A paid Loaf in USDC with a co-creator taking 30% of the creator share; no Pyth price is read for its price.
  const now = (await clock(w.rpc)).unixTimestamp;
  await refreshPrices(w.rpc);
  const config = decodeGlobalConfig((await account(w.rpc, await configAddress()))!);
  const args = {
    id: B.randomCampaignId(),
    feedId: P.BTC_USD_FEED_ID,
    kind: ReaderKind.PriceTouch,
    direction: P.Direction.Above,
    target: (8_521_233_806_870n * 11n) / 10n,
    deadlineAt: now + 2n * 86_400n,
    epoch: 0n,
    tier: Tier.Loaf,
    maxLamports: 500n * U.USD,
    expectedParamsVersion: config.paramsVersion,
    currency: Currency.Usdc,
  };
  const before = await tracked(await P.campaignPda(args.id));
  const opening = await B.buildOpenCampaign({ creator, args, usdc, coCreator: { signer: co, shareBps: 3_000 } });
  expectOk(await send(w.rpc, creator, [opening]), "user_open_campaign (USDC)");
  const campaign = await P.campaignPda(args.id);
  check(
    (await U.units(w, await vaultTokenAddress(campaign))) === 500n * U.USD,
    "the Loaf's US$500 in the token vault: the prize and Brot's opening fee",
  );
  const metricAccount = P.BTC_USD_ACCOUNT;
  const join = async (baker: typeof yes, side: number, amount: bigint) =>
    send(w.rpc, baker, [
      await B.buildJoinCampaign({
        baker,
        campaign,
        metricAccount,
        side,
        amount,
        minReturnBps: 0,
        expectedEntryTotal: 0n,
        joinIndex: 0,
        usdc,
      }),
    ]);
  expectOk(await join(no, Side.No, 300n * U.USD), "join NO");
  expectOk(await join(yes, Side.Yes, 200n * U.USD), "join YES");
  check((await tracked(campaign)) === before, "joins move units, never make or lose one");

  // After the deadline and the proof delay, a fresh price below the target records NO; tally, then the snapshot.
  const stored = await readCampaign(w, campaign);
  await travel(w, stored.deadlineAt + 120n);
  await refreshPrices(w.rpc);
  expectOk(await send(w.rpc, w.admin, [B.buildResolveCampaign({ campaign, metricAccount })]), "resolve_campaign");
  for (const baker of [no, yes]) {
    const entry = decodeEntry((await account(w.rpc, await entryAddress(campaign, baker.address)))!);
    const tally = await B.buildTallyLateJoins({
      campaign,
      baker: baker.address,
      from: entry.joinsTallied,
      to: entry.joinCount,
    });
    expectOk(await send(w.rpc, w.admin, [tally]), "tally_late_joins");
  }
  await travel(w, (await readCampaign(w, campaign)).reviewEndsAt + 5n);
  expectOk(await send(w.rpc, w.admin, [await B.buildFinalizeCampaign({ campaign })]), "finalize_campaign");
  check((await readCampaign(w, campaign)).outcome === P.Outcome.No, "NO recorded and the snapshot taken");

  await settleReleaseSweep({ w, campaign, creator, co, yes, no, atas, tracked, before });
}

const world = await U.startUsdcWorld().catch((error: Error) => {
  console.error(`[fail] ${error.message}`);
  process.exit(1);
});
try {
  await run(world);
  say("pass", "a USDC campaign ran its whole cycle on Surfpool, a frozen winner paid through its escrow");
  world.stop();
  process.exit(0);
} catch (error) {
  console.error(`[fail] ${error instanceof Error ? error.message : String(error)}`);
  world.stop();
  process.exit(1);
}
