/**
 * Purpose: the words of a USDC money move in the signed-bytes summary (V5-PROGRAM-SPEC sections 5.13 and 5.14,
 *          Sprint 29): every term the bytes bind, as the SOL words say them (the side, the return bound, the entry
 *          total, the question and its deadline, the co-creator and its split, the creation rules' version), with
 *          the amounts in USDC and none in SOL but the rents.
 *          Since 2026-11-11 an added prize's words say what the SOL prize's do (the split, the creator's floor, the rent).
 * Version: 0.0.3 (the added prize's terms; 0.0.2, 37b: a USDC payout's words, `describeUsdcPayout`)
 * Sprint:  29 (USDC and co-creators, switched off; the review's summary finding); 37b; USDC on devnet
 */
import { BrotMarketsInstruction as B } from "../idl/generated/programs";
import type { Campaign } from "../read/accounts";
import { Side, SPL_TOKEN_PROGRAM_ID, Tier } from "../read/constants";
import { USDC_PER_USD } from "../read/constants-v1";
import { formatBps, formatSol } from "../read/format";
import { coCreatorText } from "./summary-free";
import { DEFAULT_PRIZE_SPONSOR_RENT, splitText } from "./summary-prizes";

type Slots = Record<string, { address: string }>;

/** `units` USDC units as US$, six decimals, trailing zeros trimmed. */
export function formatUsdc(units: bigint): string {
  const whole = units / USDC_PER_USD;
  const frac = (units % USDC_PER_USD).toString().padStart(6, "0").replace(/0+$/, "");
  return frac ? `${whole}.${frac}` : `${whole}`;
}

const most = (units: bigint) => `at most ${formatUsdc(units)} USDC`;
const usd = (value: bigint) => `US$${value} = ${formatUsdc(value * USDC_PER_USD)} USDC`;
const side = (d: Record<string, any>) => Side[d.side]?.toUpperCase() ?? `side byte ${d.side}`;
const guards = (d: Record<string, any>) =>
  `refused if the return estimate is below ${formatBps(d.minReturnBps)} or the entry total is not ${formatUsdc(d.expectedEntryTotal)} USDC`;
const rents = (d: Record<string, any>, who: string) =>
  `plus ${d.expectedEntryTotal === 0n ? "the rents of the entry and of the join's record" : "the rent of the join's record"} in SOL (returned to the ${who} when the campaign settles)`;
const turbo = (d: Record<string, any>) =>
  d.maxTurboLamports > 0n
    ? `a Turbo on top from the baker's token account, ${most(d.maxTurboLamports)} (refused above that bound or if the TURBO switch is off)`
    : "no Turbo";

/**
 * A USDC move in words, with what may leave the signer's token account; `undefined` for a move that takes nothing.
 * `where` is an opening's question and deadline, or the campaign the screen read (empty when it read none).
 */
export function describeUsdc(
  type: B,
  d: Record<string, any>,
  a: Slots,
  where: string,
  /** The campaign as the screen read it, for an added prize's split; `undefined` when it read none. */
  stored?: Campaign,
): { text: string; units: bigint } | undefined {
  const campaign = a.campaign?.address;
  switch (type) {
    case B.UserOpenCampaign: {
      const tier = Tier[d.tier] ?? `tier byte ${d.tier}`;
      return {
        text: `Open USDC campaign #${d.id}${where}; created by ${a.creator.address}, who pays the ${tier} tier's price from its token account into the campaign's token vault, ${most(d.maxLamports)} (no Pyth price is read), plus the rents of the campaign, its vaults and its question marker ${a.question.address} in SOL (returned at close; the marker refuses a question already asked); under creation rules version ${d.expectedParamsVersion}${coCreatorText(d)}`,
        units: d.maxLamports,
      };
    }
    case B.UserJoinCampaign:
      return {
        text: `Join USDC campaign ${campaign}${where} on ${side(d)} with ${formatUsdc(d.amount)} USDC from ${a.baker.address}'s token account, with ${turbo(d)}; ${guards(d)}; ${rents(d, "baker")}`,
        units: d.amount + d.maxTurboLamports,
      };
    case B.SponsorJoinCampaign:
      return {
        text: `Sealed entry in USDC campaign ${campaign}${where} on ${side(d)} from ${a.sponsor.address} under creation rules version ${d.expectedParamsVersion}: ${usd(d.entryUsd)}, ${most(d.maxLamports)} in all; its fee part is held in the sponsor's SealedFee token account until the outcome, the rest is the entry; refused if the return estimate, in bps of the entry part, is below ${formatBps(d.minReturnBps)}, or if the entry total is not ${formatUsdc(d.expectedEntryTotal)} USDC; ${rents(d, "sponsor")}, and the SealedFee's rents on its first sealed entry here`,
        units: d.maxLamports,
      };
    case B.SeederJoinCampaign:
      return {
        text: `Seeder entry in USDC campaign ${campaign}${where} on ${side(d)} from ${a.seeder.address} under creation rules version ${d.expectedParamsVersion}: ${usd(d.usd)}, ${most(d.maxLamports)}, all of it the entry, flagged SEEDER, with no Turbo; refused outside the config's seeder range or after the campaign's seeder window; ${guards(d)}; ${rents(d, "seeder")}`,
        units: d.maxLamports,
      };
    case B.SponsorAddPrize:
      // 2026-11-11 (the reviews): every term the SOL prize's words say, the split, the creator's floor and the rent.
      return {
        text: `Add a prize to USDC campaign ${campaign}${where} from ${a.sponsor.address} under creation rules version ${d.expectedParamsVersion}: ${usd(d.usd)}, ${most(d.maxLamports)}, all of it into the campaign's token vault, ${splitText(stored)}; the pot part joins the winners' prize in a split and comes back otherwise, Brot's part waits in the campaign until it closes and comes back with the pot part on a void (not on a creator's cancel or a one-sided pot); refused for the admin or a team key, outside the sponsorship range or past the sponsor places (a third party), below the campaign's minimum entry or above US$1,000,000 (its creator), after entries close, while paused, or for a second prize from this wallet; plus the rent of the PrizeSponsor ${a.prizeSponsor.address} in SOL, at most ${formatSol(DEFAULT_PRIZE_SPONSOR_RENT)} SOL (returned to the sponsor when the prize settles)`,
        units: d.maxLamports,
      };
    case B.UserJoinWithVoucher:
      return {
        text: `Spend USDC voucher ${a.voucher.address} as ${a.baker.address}'s entry in campaign ${campaign}${where} on ${side(d)}: the whole voucher joins the pot from the voucher's token account, flagged VOUCHER, with ${turbo(d)}; its rents go back to its loader ${a.loader.address}; ${guards(d)}; ${rents(d, "baker")}`,
        units: d.maxTurboLamports,
      };
    case B.VoucherLoad:
      return {
        text: `Load a USDC voucher of ${formatUsdc(d.lamports)} USDC for ${d.baker} (nonce ${d.nonce}) at ${a.voucher.address}, signed by ${a.loader.address} as the voucher authority or the admin, from its token account into the voucher's; plus the rents of the voucher and its token account in SOL (back to the loader when the voucher is spent or reclaimed)`,
        units: d.lamports,
      };
    default:
      return undefined;
  }
}

/**
 * Sprint 37b (open item 9): a USDC payout, close, sweep or reclaim in words: the program's units move from the
 * holder's token account to the token accounts named, none of them the signer's, so no amount is the signer's here.
 * `sol` is the move's own words; `extra` the accounts after its listed ones (an opening's co-creator, the tail).
 */
export function describeUsdcPayout(type: B, a: Slots, extra: readonly { address: string }[], sol: string): string {
  const at = extra.findIndex((m) => m.address === SPL_TOKEN_PROGRAM_ID);
  const t = (i: number) => extra[at + i]?.address ?? "a missing account";
  const fee = (i: number) => `Brot's fee vault's USDC account ${t(i)}`;
  const from = "in USDC, from the campaign's token vault";
  const words: Partial<Record<B, string>> = {
    [B.SettleEntry]: `${from} to the baker's USDC account ${t(3)} (a voucher's principal to ${fee(4)})`,
    [B.SettleCreatorShare]: `${from} to the creator's USDC account ${t(3)}${extra[at + 4] ? `, and the co-creator's part to its USDC account ${t(4)}` : ""}`,
    [B.CollectFee]: `${from} to ${fee(3)}`,
    [B.SettlePrize]: `${from} to the recipient's USDC account ${t(3)}`,
    [B.SettleSponsorPrize]: `${from} to the sponsor's USDC account ${t(3)}`,
    [B.CloseCampaign]: `in USDC: every unit left in the campaign's token vault ${t(2)} goes to ${fee(3)}, and the token vault closes`,
    [B.SweepFees]: `in USDC: every unit of ${fee(2)} goes to the fee recipient's USDC account ${t(3)}`,
    [B.VoucherReclaim]: `in USDC: the voucher's units, from its token account ${t(2)}, back to the loader's USDC account ${t(3)}`,
    [B.SettleSealedFee]: `in USDC, from the SealedFee's token account ${t(2)} to the sponsor's USDC account ${t(3)} or ${fee(4)}`,
  };
  const said = words[type];
  if (said === undefined) return `${sol} (a USDC campaign: its money moves in USDC)`;
  return `${sol}; ${said}; nothing leaves the signing wallet but the network fee`;
}
