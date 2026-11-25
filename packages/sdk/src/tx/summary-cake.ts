/**
 * Purpose: the signed-bytes summary of the Cake's four instructions and of a kind 19 re-read's extra proofs
 *          (QUESTION-FORMATS-SPEC 1.0.3 sections 4.1, 5.1, 5.3, 7.8 and 8.2): what each takes after its listed accounts,
 *          checked in its shape (a creation's stake pools, one per pool subject, read-only; a record's proofs or pools,
 *          one per subject named, read-only; a re-read's extra proofs, read-only and at most four, only on a campaign the
 *          screen read as kind 19), the argument bytes the program refuses, and each instruction in words from its
 *          bytes. The devnet build's instructions only (./summary-cluster.ts refuses them elsewhere).
 * Version: 0.1.1 (Sprint 49: a pot's Cake named as a pot's when the screen read the pot)
 * Sprint:  47 (lane qw: the Cake and kind 19); 49
 *
 * The Cake's rent (2,048 bytes) is named in words and kept out of `lamportsAtMost`, as an opening's rents are: it comes
 * back to its payer when the Cake is released, after its campaign closes.
 */
import { AccountRole, type Address } from "@solana/kit";

import { BrotMarketsInstruction as B } from "../idl/generated/programs";
import { Format, ReaderKind, SubjectSource } from "../idl/generated/types";
import type { Campaign } from "../read/accounts";
import type { Cluster } from "../read/clusters";
import { ACCOUNT_LEN_QUESTIONS } from "../read/constants-questions";
import { feedLabel, feedsOf } from "../read/feeds";
import { formatBps, formatSol, formatUtc } from "../read/format";
import { REREAD_EXTRA_PROOFS_MAX } from "./reread";

type Meta = { address: Address; role: AccountRole };
type Slots = Record<string, { address: string }>;
type Ctx = {
  campaigns?: ReadonlyMap<string, Campaign>;
  cluster?: Cluster;
  cakeOpenedNext?: ReadonlySet<string>;
  /** Sprint 49: the pots the screen read, so a record or a resolution of a pot's Cake names its owner a pot. */
  pots?: ReadonlyMap<string, unknown>;
};

/** The Cake's rent at the runtime's default rate, (2,048 + 128) × 6,960 lamports: 15,144,960. */
export const DEFAULT_CAKE_RENT = (BigInt(ACCOUNT_LEN_QUESTIONS.cake) + 128n) * 6_960n;
/** The most extra proofs a kind 19 re-read takes after its six listed slots (section 5.3): the builder's one rule. */
export const CAKE_REREAD_PROOFS_MAX = REREAD_EXTRA_PROOFS_MAX;

export const CAKE_INSTRUCTIONS: readonly B[] = [B.CakeCreate, B.CakeRecord, B.CakeResolve, B.CakeRelease];

const POOLS: readonly number[] = [SubjectSource.StakePoolYield, SubjectSource.StakePoolSize];
const ZERO = "11111111111111111111111111111111";
const allReadOnly = (extra: readonly Meta[]) => extra.every((m) => m.role === AccountRole.READONLY);
const bitsOf = (mask: number) => Array.from({ length: 16 }, (_, i) => i).filter((i) => ((mask >>> i) & 1) === 1);
type Subject = { source: number; group: number; feedIndex: number };
const used = (d: Record<string, any>): Subject[] => (d.subjects as Subject[]).slice(0, Math.min(d.subjectCount, 10));

/** Why the accounts after a Cake instruction's own, or its argument bytes, are not what it takes; `undefined` for others. */
export function cakeExtras(type: B, d: Record<string, any>, a: Slots, extra: readonly Meta[], ctx: Ctx) {
  switch (type) {
    case B.CakeCreate: {
      const pools = used(d).filter((s) => POOLS.includes(s.source)).length;
      return extra.length === pools && allReadOnly(extra)
        ? null
        : "a Cake's creation takes each stake-pool subject's pool, read-only, after the listed accounts, and nothing else";
    }
    case B.CakeRecord:
      if (d.what >= 2 && d.what <= 4)
        return "a touch, a stamp or a Clock crossing, which the program refuses until a pot's format reads it (InstructionNotBuilt)";
      if (d.what > 4 || d.at !== 0n) return "the program refuses these arguments (BadInstructionData)";
      return extra.length === bitsOf(d.subjects).length && allReadOnly(extra)
        ? null
        : "a record takes one proof or pool per subject named, read-only, in subject order, after the listed accounts";
    case B.CakeResolve:
      if (d.radius !== 0n) return "a two-answer Cake claims no radius: the program refuses it (BadInstructionData)";
      return extra.length === 0 ? null : "it carries accounts the instruction does not take";
    case B.CakeRelease:
      return extra.length === 0 ? null : "it carries accounts the instruction does not take";
    case B.RereadCampaign: {
      if (extra.length === 0) return undefined;
      const read = ctx.campaigns?.get(a.campaign.address);
      if (read?.kind !== ReaderKind.CakeAnswer)
        return "it carries accounts the instruction does not take: extra proofs, which only a campaign the screen read as kind 19 takes";
      return extra.length <= CAKE_REREAD_PROOFS_MAX && allReadOnly(extra)
        ? null
        : `a kind 19 re-read takes at most ${CAKE_REREAD_PROOFS_MAX} extra proofs, read-only, after the listed accounts`;
    }
    default:
      return undefined;
  }
}

/**
 * Whether a slot's role in the signed message fits the IDL's: the fee payer may fill any slot as a writable signer;
 * and in a kind 19 opening's one transaction (section 5.2), a message makes an account writable for every instruction
 * once one writes it, so `cake_create`'s config and campaign (the opening writes both) and the opening's metric account (the Cake,
 * which `cake_create` writes) may read writable where the IDL lists them read-only. Neither moves a lamport.
 */
export function roleFits(
  type: B,
  d: Record<string, any>,
  a: Slots,
  slot: { address: string; role: AccountRole; expected: AccountRole; payer?: Address },
): boolean {
  if (slot.address === slot.payer && slot.role === AccountRole.WRITABLE_SIGNER) return true;
  if (slot.role !== AccountRole.WRITABLE || slot.expected !== AccountRole.READONLY) return false;
  if (type === B.CakeCreate) return slot.address === a.config?.address || slot.address === a.campaign?.address;
  const opening = type === B.UserOpenCampaign || type === B.UserOpenWithCredit || type === B.HouseOpenCampaign;
  return opening && d.kind === ReaderKind.CakeAnswer && slot.address === a.metricAccount?.address;
}

/** A price subject's feed by its index in the cluster's list, or the index alone when the cluster is not known. */
export function feedName(index: number, cluster: Cluster | undefined): string {
  if (!cluster) return `feed ${index} of the cluster's compiled list`;
  const entry = feedsOf(cluster)[index];
  return entry
    ? feedLabel(entry[1])
    : `feed ${index}, past the ${cluster} list (the program refuses it, FeedNotOnList)`;
}

const SOURCE_WORDS: Partial<Record<number, string>> = {
  [SubjectSource.PythPrice]: "price",
  [SubjectSource.StakePoolYield]: "stake pool SOL per pool token",
  [SubjectSource.StakePoolSize]: "stake pool size (SOL)",
};

function subjectsText(d: Record<string, any>, extra: readonly Meta[], cluster: Cluster | undefined): string {
  let pool = 0;
  const one = (s: Subject) => {
    const what = SOURCE_WORDS[s.source] ?? `source ${s.source}`;
    const on = POOLS.includes(s.source) ? (extra[pool++]?.address ?? "a missing pool") : feedName(s.feedIndex, cluster);
    return d.format === Format.Duel ? `${what} of ${on} (side ${s.group === 0 ? "A" : "B"})` : `${what} of ${on}`;
  };
  return used(d).map(one).join(", ");
}

/** F2's line in its unit: a rate's change in % (bps), or SOL gained. */
const lineWords = (source: number, line: bigint) =>
  source === SubjectSource.StakePoolSize
    ? `a gain of ${formatSol(line)} SOL`
    : `a change of ${line < 0n ? "-" : "+"}${formatBps(line < 0n ? -line : line)} in SOL per pool token`;

/** The question a Cake's creation names, in words: its format, what it compares, its line or order, period, currency. */
function questionText(d: Record<string, any>): string {
  const c = d.content;
  const source = used(d)[0]?.source ?? SubjectSource.PythPrice;
  const pools = POOLS.includes(source);
  const period = pools ? `from epoch ${c.epochStart} to epoch ${c.epochEnd}` : "from the opening to the deadline";
  const change =
    source === SubjectSource.StakePoolSize
      ? "growth in SOL"
      : pools
        ? "SOL per pool token's change in %"
        : "change in %";
  const shape =
    d.format === Format.OverUnder
      ? `Above or Below ${lineWords(source, c.line)}, ${period} (Above at or over it)`
      : d.format === Format.Duel
        ? `side A's ${change} against side B's, ${period} (${c.orderDesc ? "the smaller" : "the greater"} wins for side A; a tie is side B's)`
        : `format ${Format[d.format] ?? d.format}`;
  return `${shape}, deadline ${formatUtc(c.deadlineAt)}, in ${c.currency === 1 ? "USDC" : "SOL"}`;
}

/** The words of a Cake instruction; nothing leaves a signer's wallet but a creation's rent, said apart. */
export function describeCake(type: B, a: Slots, d: Record<string, any>, extra: readonly Meta[], ctx: Ctx) {
  const cake = a.cake.address;
  switch (type) {
    case B.CakeCreate: {
      const ops = (d.operators as string[]).filter((k) => k !== ZERO);
      const demo = ops.length > 0 ? `; a house demonstration whose operators ${ops.join(" and ")} may not join` : "";
      // Red team L2: "opens next" only when a later instruction of this transaction opens that campaign on kind 19.
      const next = ctx.cakeOpenedNext?.has(a.campaign.address)
        ? "that this transaction opens next"
        : "that no later instruction of this transaction opens (the Cake stays unattached until it is released)";
      const text = `Create the Cake ${cake} for the kind 19 campaign ${a.campaign.address} ${next}, reading ${subjectsText(d, extra, ctx.cluster)}: ${questionText(d)}${demo}; only an opening by ${a.payer.address} in this same slot attaches it; ${a.payer.address} pays its rent, at most ${formatSol(DEFAULT_CAKE_RENT)} SOL, back when the Cake is released after its campaign closes`;
      return { text, lamports: 0n };
    }
    case B.CakeRecord: {
      const named = bitsOf(d.subjects).join(", ");
      const what = d.what === 0 ? "baseline" : "measure";
      const from = extra.map((m) => m.address).join(", ");
      const whose = ctx.pots?.has(a.owner.address) ? "pot" : "campaign";
      const text = `Record the ${what} of subject ${named} of the Cake ${cake} (${whose} ${a.owner.address}) from ${from}: each record is written once, inside its window`;
      return { text, lamports: 0n };
    }
    case B.CakeResolve:
      // Sprint 49: a pot's Cake puts its pot in review (section 5.1), when the screen read the owner as a pot.
      if (ctx.pots?.has(a.owner.address))
        return {
          text: `Resolve the Cake ${cake} of pot ${a.owner.address} on its records: the winning answers, or a void with its reason, and put the pot in review for the window it copied at opening`,
          lamports: 0n,
        };
      return {
        text: `Resolve the Cake ${cake} of campaign ${a.owner.address} on its records: the winning answer, or a void with its reason, which the campaign's resolution then records`,
        lamports: 0n,
      };
    default:
      return {
        text: `Release the Cake ${cake} of ${a.owner.address} (its campaign closed, another campaign there, or never attached): its rent goes back to ${a.payer.address}, who paid it`,
        lamports: 0n,
      };
  }
}

/** A kind 19 re-read's extra proofs, in words; empty when there are none. */
export const rereadProofsText = (extra: readonly Meta[]): string =>
  extra.length === 0
    ? ""
    : `; its Cake's further price records proven by ${extra.map((m) => m.address).join(", ")}, in subject order`;
