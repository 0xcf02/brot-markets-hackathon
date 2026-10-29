/**
 * Purpose: the signed-bytes summary of V1's accounts after an instruction's own (V5-PROGRAM-SPEC sections 5.13 and
 *          5.14, Sprint 29): exactly the token tail a USDC campaign's money move takes, for a USDC campaign only, and
 *          an opening's co-creator; since Sprint 29b, a payout's escrow slots after its tail. The words of a USDC move
 *          are ./summary-usdc-words.ts's.
 * Version: 0.0.4 (Sprint 29b's review: the mint named; 0.0.3, Sprint 29b: the escrow slots and their words)
 * Sprint:  29 (USDC and co-creators, switched off); 29b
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
import { Currency, ReaderKind, SPL_TOKEN_PROGRAM_ID, SYSTEM_PROGRAM_ID } from "../read/constants";
import { USDC_MAINNET_MINT } from "../read/constants-v1";

type Meta = { address: Address; role: AccountRole };
type Slots = Record<string, { address: string }>;

const ZERO = "11111111111111111111111111111111";
const TAKES = "it carries accounts the instruction does not take";
const OPENINGS: readonly B[] = [B.UserOpenCampaign, B.UserOpenWithCredit, B.HouseOpenCampaign];
/** The payouts that move a frozen or given-away recipient's part into its escrow (Sprint 29b). */
const ESCROW_MOVES: readonly B[] = [
  B.SettleEntry,
  B.SettleCreatorShare,
  B.SettlePrize,
  B.SettleSponsorPrize,
  B.SettleSealedFee,
  B.VoucherReclaim,
];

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
 * The escrow slots after a payout's tail (Sprint 29b): none, or the System Program (read-only), the fee vault and one
 * escrow per recipient (two at most, for a creator share with a co-creator), each plain writable. The program checks
 * each address (the fee vault's PDA, each escrow's), so a wrong one is refused there, never paid.
 */
function escrowSlotsProblem(type: B, slots: readonly Meta[], length: number, hasCo: boolean): string | null {
  if (slots.length === 0) return null;
  if (!ESCROW_MOVES.includes(type)) return `a USDC move takes ${length} token accounts after its own`;
  const most = type === B.SettleCreatorShare && hasCo ? 2 : 1;
  if (slots.length < 3 || slots.length > 2 + most)
    return "the escrow slots are the System Program, the fee vault and one escrow per recipient";
  if (slots[0].address !== SYSTEM_PROGRAM_ID || slots[0].role !== AccountRole.READONLY)
    return "the escrow slots do not start with the System Program";
  return slots.slice(1).some((s) => s.role !== AccountRole.WRITABLE) ? "an escrow slot is not plain writable" : null;
}

/** A USDC move's escrows, and its mint when not USDC's mainnet mint (the admin may set any; 29b's review, F4). */
export function v1Note(
  type: B,
  a: Slots,
  extra: readonly Meta[],
  ctx: { campaigns?: ReadonlyMap<string, Campaign> },
): string {
  const at = extra.findIndex((m) => m.address === SPL_TOKEN_PROGRAM_ID);
  const mint = at >= 0 ? extra[at + 1]?.address : undefined;
  const other = mint !== undefined && mint !== USDC_MAINNET_MINT ? `; in mint ${mint}, not USDC's mainnet mint` : "";
  return escrowNote(type, a, extra, ctx) + other;
}

/** The escrows a USDC payout passes after its tail, in words for the summary; empty when it passes none. */
export function escrowNote(
  type: B,
  a: Slots,
  extra: readonly Meta[],
  ctx: { campaigns?: ReadonlyMap<string, Campaign> },
): string {
  const read = campaignOf(a, ctx);
  const hasCo = type === B.SettleCreatorShare && read !== undefined && read.coCreator !== ZERO;
  const length = usdcTailLength(type, hasCo);
  if (length === undefined || !ESCROW_MOVES.includes(type)) return "";
  const escrows = extra.slice((hasCo ? 1 : 0) + length + 2).map((e) => e.address);
  if (escrows.length === 0) return "";
  return `; a recipient whose token account is frozen or no longer its own is paid into its escrow ${escrows.join(" and ")} instead, which escrow_release pays to that recipient's token account later (the escrow's rent advanced by Brot's fee vault and returned to it then)`;
}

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
  return tailProblem(rest.slice(0, length), length) ?? escrowSlotsProblem(type, rest.slice(length), length, hasCo);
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
