/**
 * Purpose: an entry paid with a voucher (V5-PROGRAM-SPEC 1.0.5 §5.8; Sprint 34), without React: which of the wallet's
 *          vouchers this campaign takes (its own, unexpired, reaching the campaign's minimum entry, the VOUCHER switch
 *          on), and the A-3 preparation of `user_join_with_voucher`: the campaign, the config, the wallet's entry and
 *          the metric account re-read; the SDK's `checkJoin` over the whole voucher as the amount (the program's join
 *          rules, the Turbo paid from the baker's own SOL), the floor signed 1% below the estimate as every entry's,
 *          the entry total the join is signed against (A-9: a second try of a landed join is refused); then the SDK's
 *          builder, the summary of the bytes and the simulation (site-act.ts).
 * Version: 0.1.0
 * Sprint:  34 (the site for v5)
 */
import { address } from "@solana/kit";
import {
  checkJoin,
  configAddress,
  decodeCampaign,
  decodeEntry,
  decodeGlobalConfig,
  entryAddress,
  FEATURES,
  fetchRaw,
  readChainTime,
  type Campaign,
  type GlobalConfig,
  type SolanaRpc,
  type Voucher,
} from "@brot/sdk/read";
import { buildJoinWithVoucher } from "@brot/sdk/tx";

import { prepareSiteAct, refusalWords, type PreparedAct } from "../act/site-act";
import { sideOf, type EntrySide } from "./estimate";
import { FLOOR_BPS } from "./submit";

/** Whether `v` can pay an entry in `c` now. */
export const voucherFits = (v: Voucher, c: Campaign, config: GlobalConfig, wallet: string, now: bigint): boolean =>
  (config.switches.featuresEnabled & FEATURES.voucher) !== 0 &&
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
}): Promise<PreparedAct | string> {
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
  const check = checkJoin({ campaign, config, entry, metric, chain, side: sideOf(a.side), amount, turbo: a.turbo });
  if (!check.ok) return refusalWords(check.refusal.errorName);
  const floor = (check.estimateBps * BigInt(10_000 - FLOOR_BPS)) / 10_000n;
  const minReturnBps = Number(floor > 4_294_967_295n ? 4_294_967_295n : floor);
  return prepareSiteAct({
    rpc: a.rpc,
    wallet: a.wallet,
    deploySlot: a.deploySlot,
    campaign: { address: a.campaign, account: campaign },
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
      }),
  });
}
