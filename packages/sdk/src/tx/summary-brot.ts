/**
 * Purpose: the summary of this program's own instructions (A-3). The structure is checked against the IDL
 *          first: the exact data size, the exact account count, each slot's signer and writable role (Sprint 05
 *          review, L11). Then each instruction is said in words from its own bytes, with what it can move out of
 *          a signer's wallet: a join names its campaign, side, amount, Turbo, guards and rents; an opening names its
 *          target in the feed's units, its deadline, its creator, what it pays, the SOL price below which the
 *          payment is refused, and the terms it binds (review, M3 and L7).
 * Version: 0.3.4 (37b: a USDC payout's words; 0.3.3, 30: the Fornada's; 0.3.2, 29b: a payout's escrows; 0.3.1, 29: V1's accounts, ./summary-usdc.ts, ./summary-usdc-words.ts; 0.2.2,
 *          28: a join's Turbo; 0.2.1, 26: an added prize; 0.2.0, 27: ./summary-vouchers.ts; 0.1.9, 25: ./summary-free.ts)
 * Sprint:  05 (SDK); the scaffold of Sprints 14–15 (2026-10-13); 14 (lane L14B); 15 (lane L15); 23 to 29; 29b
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
import { describeRest, extrasOf } from "./summary-fornada";
import { DATA_SIZE, signedReasonProblem } from "./summary-other";
import { describeSponsorAddPrize } from "./summary-prizes";
import { describeSealedEntry } from "./summary-sealed";
import { describeJoin } from "./summary-turbo";
import { usdcMove, v1Note } from "./summary-usdc";
import { describeUsdc, describeUsdcPayout } from "./summary-usdc-words";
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

/** `unitsAtMost` (Sprint 29): the USDC units a USDC move may take from the signer's token account. */
export type BrotItem = { name: string; text: string; trusted: boolean; lamportsAtMost: bigint; unitsAtMost?: bigint };

const ROLE_NAMES = ["read-only", "writable", "read-only signer", "writable signer"];
const ROLES: ReadonlyMap<string, readonly AccountRole[]> = new Map(
  idl.instructions.map((ix): [string, AccountRole[]] => [
    ix.name,
    ix.accounts.map((a) => ((a.isSigner ? 2 : 0) | (a.isMut ? 1 : 0)) as AccountRole),
  ]),
);

/** Why `ix` is not shaped as the IDL says, or `null`. The fee payer may fill any slot as a writable signer. */
function structureProblem(ix: Instruction, parsed: Parsed, ctx: SummaryContext, payer?: Address): string | null {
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
  const [d, a] = [parsed.data as Record<string, any>, parsed.accounts as Record<string, { address: string }>];
  const extra = extrasOf(type, d, a, accounts.slice(expected.length), ctx);
  if (extra) return extra;
  for (let i = 0; i < expected.length; i++) {
    const { address, role } = accounts[i];
    if (role === expected[i] || (address === payer && role === AccountRole.WRITABLE_SIGNER)) continue;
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
  if (t.kind === ReaderKind.CheckinMirror) {
    return `CheckinMirror of record ${metric}: YES if at least ${t.target} people check in on the day the deadline closes, as Brot's mirror copies it from mainnet`;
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
type Slots = Record<string, { address: string }>;

/** An opening's question in words and its curve config, after the listed accounts (eleven for a credit's, else ten). */
function openingTarget(type: B, d: Record<string, any>, a: Slots, ctx: SummaryContext, ix: Instruction) {
  const exponent = d.kind === ReaderKind.PriceTouch ? ctx.priceExponent : undefined;
  const after = type === B.UserOpenWithCredit ? 11 : 10;
  const curve = d.kind === ReaderKind.DbcGraduated ? ` with its curve config ${ix.accounts?.[after]?.address}` : "";
  return { on: what(d as Target, a.metricAccount.address, exponent), curve };
}

function describe(parsed: Parsed, ctx: SummaryContext, ix: Instruction): { text: string; lamports: bigint } {
  const d = parsed.data as Record<string, any>;
  const a = parsed.accounts as Record<string, { address: string }>;
  switch (parsed.instructionType) {
    case B.UserOpenCampaign:
    case B.UserOpenWithCredit:
    case B.HouseOpenCampaign: {
      const { on, curve } = openingTarget(parsed.instructionType, d, a, ctx, ix);
      if (parsed.instructionType === B.UserOpenWithCredit) return describeCreditOpening(d, a, on, curve);
      if (parsed.instructionType === B.HouseOpenCampaign) return describeHouseOpening(d, a, on, curve);
      return describeOpening(d, a.creator.address, a.question.address, on, curve, ctx.terms);
    }
    case B.UserJoinCampaign:
      return describeJoin(d, a, about(ctx, a.campaign.address), ctx.campaigns?.get(a.campaign.address));
    case B.SponsorJoinCampaign:
      return describeSealedEntry(d, a, about(ctx, a.campaign.address), ctx.terms);
    case B.SponsorAddPrize:
      return describeSponsorAddPrize(d, a, about(ctx, a.campaign.address), ctx.campaigns?.get(a.campaign.address));
    case B.SeederJoinCampaign:
      return V.describeSeederJoin(d, a, about(ctx, a.campaign.address));
    case B.UserJoinWithVoucher:
      return V.describeVoucherJoin(d, a, about(ctx, a.campaign.address), ctx.campaigns?.get(a.campaign.address));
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
      return describeRest(parsed.instructionType, a, d, ctx, ix, ROLES.get(B[parsed.instructionType])?.length ?? 0);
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
    const problem = structureProblem(ix, parsed, ctx, feePayer);
    if (problem) return refused(problem);
    const { text, lamports } = describe(parsed, ctx, ix);
    const name = B[parsed.instructionType];
    const usdc = usdcItem(parsed.instructionType, parsed, ctx, ix, text);
    if (!usdc) return { name, text, trusted: true, lamportsAtMost: lamports };
    const said = usdc.text + usdc.note;
    return { name, trusted: true, lamportsAtMost: usdc.lamportsAtMost, unitsAtMost: usdc.unitsAtMost, text: said };
  } catch {
    return refused("its bytes do not decode as one of the program's instructions");
  }
}

/** A USDC move's words (./summary-usdc-words.ts), every term the bytes bind; no SOL but rents leaves the signer. */
function usdcItem(type: B, parsed: Parsed, ctx: SummaryContext, ix: Instruction, sol: string) {
  const [d, a] = [parsed.data as Record<string, any>, parsed.accounts as Slots];
  const extra = (ix.accounts ?? []).slice(ROLES.get(B[type])?.length ?? 0);
  if (!usdcMove(type, d, a, ctx, extra.length > 0)) return undefined;
  const target = type === B.UserOpenCampaign ? openingTarget(type, d, a, ctx, ix) : undefined;
  const opening = target && ` on ${target.on}${target.curve}, deadline ${formatUtc(d.deadlineAt)}`;
  const stored = a.campaign ? ctx.campaigns?.get(a.campaign.address) : undefined;
  const said = describeUsdc(type, d, a, opening ?? (a.campaign ? about(ctx, a.campaign.address) : ""), stored);
  const note = v1Note(type, a, extra, ctx);
  const text = said?.text ?? describeUsdcPayout(type, a, extra, sol);
  return { text, note, lamportsAtMost: 0n, unitsAtMost: said?.units ?? 0n };
}
