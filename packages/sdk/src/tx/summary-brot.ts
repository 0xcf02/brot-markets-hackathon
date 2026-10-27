/**
 * Purpose: the summary of this program's own instructions (A-3). The structure is checked against the IDL
 *          first: the exact data size, the exact account count, each slot's signer and writable role (Sprint 05
 *          review, L11). Then each instruction is said in words from its own bytes, with what it can move out of
 *          a signer's wallet: a join names its campaign, side, amount, guards and rents; an opening names its
 *          target in the feed's units, its deadline, its creator, what it pays, the SOL price below which the
 *          payment is refused, and the terms it binds (review, M3 and L7).
 * Version: 0.2.1 (Sprint 26: an added prize, ./summary-prizes.ts; 0.2.0, Sprint 27: ./summary-vouchers.ts; 0.1.9,
 *          Sprint 25: ./summary-free.ts; 0.1.8, Sprint 24: ./summary-open.ts; 0.1.7, Sprint 23: no stub trusted)
 * Sprint:  05 (SDK); the scaffold of Sprints 14–15 (2026-10-13); 14 (lane L14B); 15 (lane L15); 23 to 27
 *
 * The context (the campaign a join points at; an opening's price exponent and terms) is what the screen read
 * through its RPC. Without it the summary still says everything the bytes hold, in raw units.
 */
import { AccountRole, type Address, type Instruction } from "@solana/kit";

import idl from "../idl/brot_markets.json";
import {
  BrotMarketsInstruction as B,
  identifyBrotMarketsInstruction,
  parseBrotMarketsInstruction,
} from "../idl/generated/programs";
import type { Campaign } from "../read/accounts";
import { bytesToHex, type Bytes } from "../read/bytes";
import { Direction, NOT_BUILT, ReaderKind, Side, VoidReason } from "../read/constants";
import { feedSymbol } from "../read/feeds";
import { formatBps, formatScaled, formatSol, formatUtc } from "../read/format";
import { describeCreditOpening, describeHouseOpening } from "./summary-free";
import { describeOpening, type OpeningTerms } from "./summary-open";
import { DATA_SIZE, describeOther, otherLamports, signedReasonProblem } from "./summary-other";
import { describeSponsorAddPrize } from "./summary-prizes";
import { describeSealedEntry } from "./summary-sealed";
import * as V from "./summary-vouchers";

/** What the screen read, so the summary can name it in words. */
export type SummaryContext = {
  /** The campaign at each address a join or a contest's act (its opening or escalation, re-read, decision) names. */
  campaigns?: ReadonlyMap<string, Campaign>;
  /** Set by the summary itself: the campaigns an earlier instruction of the same transaction opens a contest on. */
  contestsOpenedEarlier?: ReadonlySet<string>;
  /** A referral link: the cluster's rent for its 96-byte account (`rentExemptMinimum`), which the referee pays. */
  linkRent?: bigint;
  /** An opening on the price kind: the price account's exponent (`validateOpenCampaign`'s `priceExponent`). */
  priceExponent?: number;
  /** An opening or a sealed entry: the config's terms, shown when their version is the one the bytes bind. */
  terms?: OpeningTerms;
};

export type BrotItem = { name: string; text: string; trusted: boolean; lamportsAtMost: bigint };

const ROLE_NAMES = ["read-only", "writable", "read-only signer", "writable signer"];
const ROLES: ReadonlyMap<string, readonly AccountRole[]> = new Map(
  idl.instructions.map((ix): [string, AccountRole[]] => [
    ix.name,
    ix.accounts.map((a) => ((a.isSigner ? 2 : 0) | (a.isMut ? 1 : 0)) as AccountRole),
  ]),
);

/** The three openings, which take a graduation curve's config after their listed accounts (Sprint 25: three). */
const OPENINGS: readonly B[] = [B.UserOpenCampaign, B.UserOpenWithCredit, B.HouseOpenCampaign];

/**
 * What may follow the listed accounts: a tally's joins, plain writable; a graduation opening's pool config, alone
 * and read-only; nothing for any other instruction.
 */
function extraProblem(type: B, kind: unknown, extra: readonly { role: AccountRole }[]): string | null {
  if (OPENINGS.includes(type) && kind === ReaderKind.DbcGraduated) {
    const one = extra.length === 1 && extra[0].role === AccountRole.READONLY;
    return one ? null : "a graduation opening takes one read-only config after the listed accounts";
  }
  if (type !== B.TallyLateJoins && extra.length > 0) return "it carries accounts the instruction does not take";
  if (extra.some((a) => a.role !== AccountRole.WRITABLE))
    return "an account after the listed ones is not plain writable";
  return null;
}

/** Why `ix` is not shaped as the IDL says, or `null`. The fee payer may fill any slot as a writable signer. */
function structureProblem(ix: Instruction, parsed: Parsed, feePayer: Address | undefined): string | null {
  const type = parsed.instructionType;
  if (NOT_BUILT.includes(B[type])) return `the program refuses ${B[type]} until it is built (InstructionNotBuilt)`;
  const signed = signedReasonProblem(type, parsed.data as { reason?: unknown; voidReason?: unknown });
  if (signed) return signed;
  const size = DATA_SIZE[type];
  if (size === undefined) return "the summary does not describe this instruction yet";
  if (ix.data?.length !== size) return "the data is not the instruction's size";
  const expected = ROLES.get(B[type]) ?? [];
  const accounts = ix.accounts ?? [];
  if (accounts.length < expected.length) return "accounts are missing";
  const extra = extraProblem(type, (parsed.data as { kind?: unknown }).kind, accounts.slice(expected.length));
  if (extra) return extra;
  for (let i = 0; i < expected.length; i++) {
    const { address, role } = accounts[i];
    if (role === expected[i] || (address === feePayer && role === AccountRole.WRITABLE_SIGNER)) continue;
    return `account ${i + 1} is ${ROLE_NAMES[role]}, not ${ROLE_NAMES[expected[i]]}`;
  }
  return null;
}

type Target = { kind: ReaderKind; direction: Direction; feedId: Bytes; target: bigint; epoch: bigint };

/** What a campaign reads, in words; a price target scaled by the feed's exponent when it is known. */
function what(t: Target, metric: string, exponent: number | undefined): string {
  if (t.kind === ReaderKind.DbcGraduated) {
    return `DbcGraduated of Meteora curve ${metric}: YES if it completes by the deadline (threshold ${formatSol(t.target)} SOL)`;
  }
  if (t.kind !== ReaderKind.PriceTouch) {
    const epoch =
      t.kind === ReaderKind.StakePoolTvlAtLeast || t.kind === ReaderKind.StakeAtLeast ? ` in epoch ${t.epoch}` : "";
    return `${ReaderKind[t.kind]} of ${metric}, target ${t.target}${epoch}`;
  }
  const hex = bytesToHex(t.feedId);
  const side = t.direction === Direction.Above ? "at or above" : "at or below";
  const value =
    exponent === undefined
      ? `${t.target} (raw: the feed's exponent was not read)`
      : `${formatScaled(t.target, exponent)} [raw ${t.target}, exponent ${exponent}]`;
  return `the price of ${feedSymbol(hex) ?? "an unlisted feed"} [feed ${hex.slice(0, 8)}…] ${side} ${value}`;
}

/** The campaign a join or a sealed entry points at, in words, when the screen read it; nothing otherwise. */
function about(ctx: SummaryContext, campaign: string): string {
  const c = ctx.campaigns?.get(campaign);
  if (!c) return "";
  const exponent = c.kind === ReaderKind.PriceTouch ? c.priceExponent : undefined;
  return ` (#${c.id}: ${what(c, c.metricAccount, exponent)}; entries close ${formatUtc(c.entriesCloseAt)}, deadline ${formatUtc(c.deadlineAt)})`;
}

type Parsed = ReturnType<typeof parseBrotMarketsInstruction>;

function describe(parsed: Parsed, ctx: SummaryContext, ix: Instruction): { text: string; lamports: bigint } {
  const d = parsed.data as Record<string, any>;
  const a = parsed.accounts as Record<string, { address: string }>;
  switch (parsed.instructionType) {
    case B.UserOpenCampaign:
    case B.UserOpenWithCredit:
    case B.HouseOpenCampaign: {
      const exponent = d.kind === ReaderKind.PriceTouch ? ctx.priceExponent : undefined;
      // The curve config follows the listed accounts: ten for the paid and the house opening, eleven for a credit's.
      const after = parsed.instructionType === B.UserOpenWithCredit ? 11 : 10;
      const curve = d.kind === ReaderKind.DbcGraduated ? ` with its curve config ${ix.accounts?.[after]?.address}` : "";
      const on = what(d as Target, a.metricAccount.address, exponent);
      if (parsed.instructionType === B.UserOpenWithCredit) return describeCreditOpening(d, a, on, curve);
      if (parsed.instructionType === B.HouseOpenCampaign) return describeHouseOpening(d, a, on, curve);
      return describeOpening(d, a.creator.address, a.question.address, on, curve, ctx.terms);
    }
    case B.UserJoinCampaign: {
      const rents =
        d.expectedEntryTotal === 0n
          ? "the rents of the entry and of the join's record"
          : "the rent of the join's record";
      return {
        text: `Join campaign ${a.campaign.address}${about(ctx, a.campaign.address)} on ${Side[d.side].toUpperCase()} with ${formatSol(d.amount)} SOL from ${a.baker.address}, its USD value recorded at Pyth's SOL/USD price; refused if the return estimate is below ${formatBps(d.minReturnBps)} or the entry total is not ${formatSol(d.expectedEntryTotal)} SOL; plus ${rents} (returned to the baker when the campaign settles)`,
        lamports: d.amount,
      };
    }
    case B.SponsorJoinCampaign:
      return describeSealedEntry(d, a, about(ctx, a.campaign.address), ctx.terms);
    case B.SponsorAddPrize:
      return describeSponsorAddPrize(d, a, about(ctx, a.campaign.address), ctx.campaigns?.get(a.campaign.address));
    case B.SeederJoinCampaign:
      return V.describeSeederJoin(d, a, about(ctx, a.campaign.address));
    case B.UserJoinWithVoucher:
      return V.describeVoucherJoin(d, a, about(ctx, a.campaign.address));
    case B.VoucherLoad:
      return V.describeVoucherLoad(d, a);
    case B.VoucherReclaim:
      return V.describeVoucherReclaim(a);
    case B.TeamVoidCampaign:
      return {
        text: `Void campaign ${a.campaign.address} (${VoidReason[d.reason]}), note hash ${bytesToHex(d.noteHash)}`,
        lamports: 0n,
      };
    default:
      return {
        text: describeOther(parsed.instructionType, a, d, ctx),
        lamports: otherLamports(parsed.instructionType, ctx),
      };
  }
}

/** One of this program's instructions in the summary: trusted only when shaped as the IDL says. */
export function summarizeBrot(ix: Instruction, ctx: SummaryContext, feePayer?: Address): BrotItem {
  const refused = (why: string): BrotItem => ({
    name: "unknown",
    text: `Malformed Brot Markets instruction (${why}): do not sign`,
    trusted: false,
    lamportsAtMost: 0n,
  });
  try {
    identifyBrotMarketsInstruction(ix.data ?? new Uint8Array());
    const parsed = parseBrotMarketsInstruction(ix as never);
    const problem = structureProblem(ix, parsed, feePayer);
    if (problem) return refused(problem);
    const { text, lamports } = describe(parsed, ctx, ix);
    return { name: B[parsed.instructionType], text, trusted: true, lamportsAtMost: lamports };
  } catch {
    return refused("its bytes do not decode as one of the program's instructions");
  }
}
