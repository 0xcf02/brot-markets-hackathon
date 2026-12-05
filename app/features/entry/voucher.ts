/**
 * Purpose: an entry paid with a voucher (V5-PROGRAM-SPEC 1.0.5 §5.8; Sprint 34), without React: which of the wallet's
 *          vouchers this campaign takes (its own, unexpired, reaching the campaign's minimum entry, the VOUCHER switch
 *          on), and the A-3 preparation of `user_join_with_voucher`: the campaign, the config, the wallet's entry and
 *          the metric account re-read; the SDK's `checkJoin` over the whole voucher as the amount (the program's join
 *          rules, the Turbo paid from the baker's own SOL), the floor signed 1% below the estimate as every entry's,
 *          the entry total the join is signed against; then the SDK's builder, the summary of the bytes, the simulation
 *          and the rents of the join's record (and of the entry, for a first entry) in the most it takes (site-act.ts).
 *          A-9: the voucher is spent once (I20: the program closes it), so a second try of a landed voucher join is
 *          refused and never doubles an entry; and while this wallet's regular join on this campaign is still watched
 *          (its retry guard's record, handed and unsettled), no voucher join is prepared: it would move the entry
 *          total, which that guard reads as its own join landing.
 *          A voucher fits only a campaign of its own currency (2026-11-11: the USDC scope guard).
 * Version: 0.2.2 (the train fix round: the summary told the cluster and the Cake; 0.2.1, the currency; 0.2.0, the review round: A-9 beside the regular join's guard, the rents)
 * Sprint:  34 (the site for v5)
 */
import { address } from "@solana/kit";
import {
  checkJoin,
  configAddress,
  decodeCampaign,
  decodeEntry,
  decodeGlobalConfig,
  ACCOUNT_LEN,
  entryAddress,
  FEATURES,
  fetchRaw,
  isR3Campaign,
  ledgerRulesAddress,
  readChainTime,
  type Campaign,
  type GlobalConfig,
  type SolanaRpc,
  type Voucher,
} from "@brot/sdk/read";
import { buildJoinWithVoucher, cakesFor } from "@brot/sdk/tx";

import { SITE_CLUSTER } from "@/lib/config";
import { prepareSiteAct, refusalWords, type PreparedAct } from "../act/site-act";
import { VOUCHER } from "./copy-voucher";
import { sideOf, type EntrySide } from "./estimate";
import type { PendingEntry } from "./retry-guard";
import { FLOOR_BPS } from "./submit";

/** Whether `v` can pay an entry in `c` now. */
export const voucherFits = (v: Voucher, c: Campaign, config: GlobalConfig, wallet: string, now: bigint): boolean =>
  (config.switches.featuresEnabled & FEATURES.voucher) !== 0 &&
  // 2026-11-11: only a voucher of the campaign's own currency (the program's `voucher_currency`): a SOL voucher's
  // lamports are never offered against a USDC campaign's minimum in units.
  v.currency === c.currency &&
  v.baker === wallet &&
  now < v.expiresAt &&
  v.lamports >= c.minEntryLamports;

export async function prepareVoucherEntry(a: {
  rpc: SolanaRpc;
  wallet: string;
  campaign: string;
  voucher: Voucher;
  side: EntrySide;
  turbo: boolean;
  deploySlot: bigint | null | undefined;
  /** This wallet's regular join record on this campaign (entry/retry-guard.ts), or `null`. */
  pending: PendingEntry | null;
}): Promise<PreparedAct | string> {
  if (a.pending?.state === "handed") return VOUCHER.pending;
  const at = address(a.campaign);
  const baker = address(a.wallet);
  const [campaignRaw, configRaw, entryRaw] = await Promise.all([
    fetchRaw(a.rpc, at),
    fetchRaw(a.rpc, await configAddress()),
    fetchRaw(a.rpc, await entryAddress(at, baker)),
  ]);
  if (!campaignRaw || !configRaw) return "the campaign or the program's config could not be read";
  const campaign = decodeCampaign(campaignRaw);
  const config = decodeGlobalConfig(configRaw);
  const entry = entryRaw && entryRaw.data.length > 0 ? decodeEntry(entryRaw) : null;
  const metric = await fetchRaw(a.rpc, campaign.metricAccount);
  if (!metric) return "the account this campaign reads could not be read";
  const chain = await readChainTime(a.rpc);
  if (!voucherFits(a.voucher, campaign, config, a.wallet, chain.unixTimestamp)) return "this voucher does not fit here";
  const amount = a.voucher.lamports;
  // Sprint 55's fix round: an R3 campaign's join reads the ledger rules and refuses the poster; the account is fetched here (null when never made).
  const r3 = isR3Campaign(campaign, metric);
  const ledgerRules = r3 ? await fetchRaw(a.rpc, await ledgerRulesAddress()) : undefined;
  // Sprint 54: the wallet too, so a house demonstration's operator is refused here with the refusal's words, not at the simulation.
  const check = checkJoin({
    campaign,
    config,
    entry,
    metric,
    chain,
    side: sideOf(a.side),
    amount,
    turbo: a.turbo,
    baker: a.wallet,
    ledgerRules,
  });
  if (!check.ok) return refusalWords(check.refusal.errorName);
  const floor = (check.estimateBps * BigInt(10_000 - FLOOR_BPS)) / 10_000n;
  const minReturnBps = Number(floor > 4_294_967_295n ? 4_294_967_295n : floor);
  return prepareSiteAct({
    rpc: a.rpc,
    wallet: a.wallet,
    deploySlot: a.deploySlot,
    campaign: { address: a.campaign, account: campaign },
    // D-3: an R3 campaign's join is trusted only where the summary is told the cluster, and it needs the Cake to find the rules account.
    summary: { cluster: SITE_CLUSTER, cakes: cakesFor(campaign, metric) },
    rentSizes: entry ? [ACCOUNT_LEN.join] : [ACCOUNT_LEN.join, ACCOUNT_LEN.entry],
    build: (signer) =>
      buildJoinWithVoucher({
        baker: signer,
        campaign: at,
        metricAccount: campaign.metricAccount,
        nonce: a.voucher.nonce,
        loader: a.voucher.loadedBy,
        side: sideOf(a.side),
        minReturnBps,
        expectedEntryTotal: check.expectedEntryTotal,
        joinIndex: check.joinIndex,
        maxTurboLamports: check.turbo,
        r3,
      }),
  });
}
