/**
 * Purpose: the signed-bytes summary of V1's accounts after an instruction's own (V5-PROGRAM-SPEC sections 5.13 and
 *          5.14, Sprint 29): exactly the token tail a USDC campaign's money move takes, for a USDC campaign only, and
 *          an opening's co-creator; and the words of a USDC move, its amounts in USDC, none in SOL.
 * Version: 0.0.1
 * Sprint:  29 (USDC and co-creators, switched off)
 *
 * A USDC move is known from its bytes (an opening's or a voucher load's `currency`) or from the campaign the screen
 * read (`SummaryContext.campaigns`); a tail on a campaign the screen did not read, or read as SOL, is never trusted.
 * The sweep and a voucher's reclaim name no campaign: their tail is trusted by its shape alone, since their amounts
 * are the program's, never the signer's. A USDC move's `lamportsAtMost` is 0 (no SOL leaves the signer but rents):
 * what may leave the signer's token account is `unitsAtMost`, in USDC units (six decimals).
 */
import { AccountRole, type Address } from "@solana/kit";

import { BrotMarketsInstruction as B } from "../idl/generated/programs";
import type { Campaign } from "../read/accounts";
import { Currency, ReaderKind, SPL_TOKEN_PROGRAM_ID } from "../read/constants";
import { USDC_PER_USD } from "../read/constants-v1";

type Meta = { address: Address; role: AccountRole };
type Slots = Record<string, { address: string }>;

const ZERO = "11111111111111111111111111111111";
const TAKES = "it carries accounts the instruction does not take";
const OPENINGS: readonly B[] = [B.UserOpenCampaign, B.UserOpenWithCredit, B.HouseOpenCampaign];

/** The token tail's length, by instruction (`interface.rs`); `undefined` for an instruction that takes none. */
export function usdcTailLength(type: B, hasCoCreator = false): number | undefined {
  switch (type) {
    case B.UserOpenCampaign:
    case B.UserJoinCampaign:
    case B.SeederJoinCampaign:
    case B.SponsorAddPrize:
    case B.SettlePrize:
    case B.SettleSponsorPrize:
    case B.CollectFee:
    case B.CloseCampaign:
    case B.VoucherLoad:
    case B.VoucherReclaim:
    case B.SweepFees:
      return 4;
    case B.UserOpenWithCredit:
    case B.HouseOpenCampaign:
      return 3;
    case B.SponsorJoinCampaign:
    case B.UserJoinWithVoucher:
    case B.SettleEntry:
    case B.SettleSealedFee:
      return 5;
    case B.SettleCreatorShare:
      return hasCoCreator ? 5 : 4;
    default:
      return undefined;
  }
}

/** The campaign an instruction moves money of, as the screen read it. */
const campaignOf = (a: Slots, ctx: { campaigns?: ReadonlyMap<string, Campaign> }) =>
  a.campaign ? ctx.campaigns?.get(a.campaign.address) : undefined;

/** Whether this is a USDC move: from the bytes, the campaign the screen read, or (no campaign) the tail itself. */
export function usdcMove(
  type: B,
  d: Record<string, any>,
  a: Slots,
  ctx: { campaigns?: ReadonlyMap<string, Campaign> },
  hasTail: boolean,
): boolean | undefined {
  if (OPENINGS.includes(type) || type === B.VoucherLoad) return d.currency === Currency.Usdc;
  if (type === B.SweepFees || type === B.VoucherReclaim) return hasTail;
  const read = campaignOf(a, ctx);
  return read ? read.currency === Currency.Usdc : undefined;
}

/** A tail's shape: the SPL Token program and the mint read-only, every other account writable. */
const tailProblem = (tail: readonly Meta[], length: number): string | null => {
  if (tail.length !== length) return `a USDC move takes ${length} token accounts after its own`;
  if (tail[0].address !== SPL_TOKEN_PROGRAM_ID || tail[0].role !== AccountRole.READONLY)
    return "the token tail does not start with the SPL Token program";
  if (tail[1].role !== AccountRole.READONLY) return "the token tail's mint is not read-only";
  return tail.slice(2).some((t) => t.role !== AccountRole.WRITABLE) ? "a token account is not plain writable" : null;
};

/**
 * Why the accounts after `type`'s own are not what it takes in V1 (the curve config is the caller's, before them), or
 * `null`; `undefined` when `type` takes no V1 account and the caller's own rule applies.
 */
export function v1ExtraProblem(
  type: B,
  d: Record<string, any>,
  a: Slots,
  extra: readonly Meta[],
  ctx: { campaigns?: ReadonlyMap<string, Campaign> },
): string | null | undefined {
  const read = campaignOf(a, ctx);
  let rest = extra;
  if (OPENINGS.includes(type) && d.coCreator !== undefined && d.coCreator !== ZERO) {
    const co = rest[0];
    if (!co || co.address !== d.coCreator || co.role !== AccountRole.READONLY_SIGNER)
      return "the co-creator the arguments name does not sign after the listed accounts";
    rest = rest.slice(1);
  }
  const hasCo = type === B.SettleCreatorShare && read !== undefined && read.coCreator !== ZERO;
  if (hasCo) {
    const co = rest[0];
    if (!co || co.address !== read!.coCreator || co.role !== AccountRole.WRITABLE)
      return "the campaign's co-creator is not the writable account after the listed ones";
    rest = rest.slice(1);
  }
  const length = usdcTailLength(type, hasCo);
  if (length === undefined) return rest.length === extra.length ? undefined : null;
  const usdc = usdcMove(type, d, a, ctx, rest.length > 0);
  if (usdc === undefined)
    return rest.length > 0 ? `${TAKES}: a token tail is trusted only on a campaign the screen read as USDC` : null;
  if (!usdc) return rest.length > 0 ? `${TAKES}: a SOL move takes no token tail` : null;
  return tailProblem(rest, length);
}

/**
 * What may follow an instruction's listed accounts: a graduation opening's pool config, read-only and first; V1's
 * co-creator and token tail (`v1ExtraProblem`); a tally's joins, plain writable; nothing for any other instruction.
 */
export function extrasProblem(
  type: B,
  d: Record<string, any>,
  a: Slots,
  extra: readonly Meta[],
  ctx: { campaigns?: ReadonlyMap<string, Campaign> },
): string | null {
  let rest = extra;
  if (OPENINGS.includes(type) && d.kind === ReaderKind.DbcGraduated) {
    const plain = d.currency !== Currency.Usdc && (d.coCreator ?? ZERO) === ZERO;
    const one = rest[0]?.role === AccountRole.READONLY && (!plain || rest.length === 1);
    if (!one) return "a graduation opening takes one read-only config after the listed accounts";
    rest = rest.slice(1);
  }
  const v1 = v1ExtraProblem(type, d, a, rest, ctx);
  if (v1 !== undefined) return v1;
  if (type !== B.TallyLateJoins && rest.length > 0) return TAKES;
  if (rest.some((m) => m.role !== AccountRole.WRITABLE))
    return "an account after the listed ones is not plain writable";
  return null;
}

/** `units` USDC units as US$, six decimals, trailing zeros trimmed. */
export function formatUsdc(units: bigint): string {
  const whole = units / USDC_PER_USD;
  const frac = (units % USDC_PER_USD).toString().padStart(6, "0").replace(/0+$/, "");
  return frac ? `${whole}.${frac}` : `${whole}`;
}

/** A USDC move in words, with what may leave the signer's token account; `undefined` for a move that takes nothing. */
export function describeUsdc(type: B, d: Record<string, any>, a: Slots): { text: string; units: bigint } | undefined {
  const campaign = a.campaign?.address;
  const most = (units: bigint) => `at most ${formatUsdc(units)} USDC`;
  const usd = (value: bigint) => `US$${value} = ${formatUsdc(value * USDC_PER_USD)} USDC`;
  switch (type) {
    case B.UserOpenCampaign:
      return {
        text: `Open USDC campaign #${d.id}: pays the tier's price, ${most(d.maxLamports)}`,
        units: d.maxLamports,
      };
    case B.UserJoinCampaign: {
      const units = d.amount + d.maxTurboLamports;
      const turbo = d.maxTurboLamports > 0n ? ` plus a Turbo of ${most(d.maxTurboLamports)}` : "";
      return { text: `Join USDC campaign ${campaign} with ${formatUsdc(d.amount)} USDC${turbo}`, units };
    }
    case B.SponsorJoinCampaign:
      return { text: `Sealed entry of ${usd(d.entryUsd)} on USDC campaign ${campaign}`, units: d.maxLamports };
    case B.SeederJoinCampaign:
      return { text: `Seeder entry of ${usd(d.usd)} on USDC campaign ${campaign}`, units: d.maxLamports };
    case B.SponsorAddPrize:
      return { text: `Add a prize of ${usd(d.usd)} to USDC campaign ${campaign}`, units: d.maxLamports };
    case B.UserJoinWithVoucher: {
      const turbo = d.maxTurboLamports > 0n ? `, a Turbo of ${most(d.maxTurboLamports)} from your USDC` : "";
      return { text: `Spend a USDC voucher on campaign ${campaign}${turbo}`, units: d.maxTurboLamports };
    }
    case B.VoucherLoad:
      return { text: `Load a USDC voucher of ${formatUsdc(d.lamports)} USDC for ${d.baker}`, units: d.lamports };
    default:
      return undefined;
  }
}
