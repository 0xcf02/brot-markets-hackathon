/**
 * Purpose: the signed-bytes summary of the Cake's four instructions and of a kind 19 re-read's extra proofs
 *          (QUESTION-FORMATS-SPEC 1.0.3 sections 4.1, 5.1, 5.3, 7.8 and 8.2): what each takes after its listed accounts,
 *          checked in its shape (a creation's stake pools, one per pool subject, read-only; a record's proofs or pools,
 *          one per subject named, read-only; a re-read's extra proofs, read-only and at most four, only on a campaign the
 *          screen read as kind 19), the argument bytes the program refuses, and each instruction in words from its
 *          bytes. The devnet build's instructions only (./summary-cluster.ts refuses them elsewhere).
 * Version: 0.1.4 (Sprint 51: a record's five `what` bytes, ./summary-cake-record.ts; 0.1.3, a pot's Cake told from the bytes, a seat that is neither refused; 0.1.2, the question's words moved to ./summary-cake-question.ts; 0.1.1, Sprint 49: a pot's Cake named as a pot's)
 * Sprint:  47 (lane qw: the Cake and kind 19); 49
 *
 * The Cake's rent (2,048 bytes) is named in words and kept out of `lamportsAtMost`, as an opening's rents are: it comes
 * back to its payer when the Cake is released, after its campaign closes.
 */
import { AccountRole, getAddressEncoder, type Address } from "@solana/kit";

import { BrotMarketsInstruction as B } from "../idl/generated/programs";
import type { Cake } from "../idl/generated/accounts";
import { Format, ReaderKind, SubjectSource } from "../idl/generated/types";
import type { Campaign } from "../read/accounts";
import type { Cluster } from "../read/clusters";
import { ACCOUNT_LEN_QUESTIONS, SEEDS_QUESTIONS } from "../read/constants-questions";
import { formatSol } from "../read/format";
import { REREAD_EXTRA_PROOFS_MAX } from "./reread";
import { recordExtras, recordText } from "./summary-cake-record";
import { passesAccount, questionText, subjectsText, used } from "./summary-cake-question";
import { isLedgerCreation, ledgerQuestionText, ledgerRulesPdaSync, ledgerSubjectsText } from "./summary-cake-ledger";
import { findPdaSync } from "./summary-vault";

export { feedName } from "./summary-cake-question";

type Meta = { address: Address; role: AccountRole };
type Slots = Record<string, { address: string }>;
type Ctx = {
  campaigns?: ReadonlyMap<string, Campaign>;
  cluster?: Cluster;
  cakeOpenedNext?: ReadonlySet<string>;
  /** Sprint 49: the pots the screen read; a pot's Cake is told from the bytes now, so this only widens what is trusted elsewhere. */
  pots?: ReadonlyMap<string, unknown>;
  /** The Cake at each seat the screen read: a pot's, so a plain record is refused on a question that records touches (Sprint 51). */
  cakes?: ReadonlyMap<string, Cake>;
};

/** The Cake's rent at the runtime's default rate, (2,048 + 128) × 6,960 lamports: 15,144,960. */
export const DEFAULT_CAKE_RENT = (BigInt(ACCOUNT_LEN_QUESTIONS.cake) + 128n) * 6_960n;
/** The most extra proofs a kind 19 re-read takes after its six listed slots (section 5.3): the builder's one rule. */
export const CAKE_REREAD_PROOFS_MAX = REREAD_EXTRA_PROOFS_MAX;

export const CAKE_INSTRUCTIONS: readonly B[] = [B.CakeCreate, B.CakeRecord, B.CakeResolve, B.CakeRelease];

const ZERO = "11111111111111111111111111111111";
const allReadOnly = (extra: readonly Meta[]) => extra.every((m) => m.role === AccountRole.READONLY);
const seatOf = (seed: string, owner: string) =>
  findPdaSync([
    Uint8Array.from(seed, (c) => c.charCodeAt(0)),
    getAddressEncoder().encode(owner as Address) as Uint8Array,
  ]);
/** Whose Cake the slot is, from the bytes: `["pot_cake", owner]` a pot's, `["cake", owner]` a campaign's, else `null`. */
export function cakeOwnerKind(a: Slots): "pot" | "campaign" | null {
  if (a.cake.address === seatOf(SEEDS_QUESTIONS.potCake, a.owner.address)) return "pot";
  return a.cake.address === seatOf(SEEDS_QUESTIONS.cake, a.owner.address) ? "campaign" : null;
}
const WRONG_SEAT = "the Cake is neither the pot's (`pot_cake`) nor the campaign's (`cake`) of the owner it names";

/** Why the accounts after a Cake instruction's own, or its argument bytes, are not what it takes; `undefined` for others. */
export function cakeExtras(type: B, d: Record<string, any>, a: Slots, extra: readonly Meta[], ctx: Ctx) {
  switch (type) {
    case B.CakeCreate: {
      const ledger = isLedgerCreation(used(d));
      const pools = used(d).filter((s) => passesAccount(s.source, s.field)).length + (ledger ? 1 : 0);
      if (ledger && extra[0]?.address !== ledgerRulesPdaSync())
        return "an R3 question's creation takes the ledger rules (`[\"ledger_rules\"]`) first after the listed accounts, then each by-program subject's program in subject order, all read-only";
      return extra.length === pools && allReadOnly(extra)
        ? null
        : "a Cake's creation takes each stake-pool or counter subject's pool (or vault), read-only, after the listed accounts, in subject order, and nothing else";
    }
    case B.CakeRecord: {
      const owner = cakeOwnerKind(a);
      return owner === null
        ? WRONG_SEAT
        : recordExtras(
            d as { what: number; subjects: number; at: bigint },
            owner,
            extra,
            ctx.cakes?.get(a.cake.address),
          );
    }
    case B.CakeResolve:
      if (cakeOwnerKind(a) === null) return WRONG_SEAT;
      if (cakeOwnerKind(a) === "pot") {
        // Sprint 52: a guess pot's resolver claims a radius; any other Cake claims none (BadInstructionData), and a Cake the screen read says which.
        const format = ctx.cakes?.get(a.cake.address)?.format;
        if ((d.radius as bigint) < 0n) return "a claimed radius is a distance: zero or more (BadInstructionData)";
        if (d.radius !== 0n && format !== Format.Guess)
          return format === undefined
            ? "a claimed radius is trusted only on a Cake the screen read as a typed guess's: any other Cake claims none (BadInstructionData)"
            : "this Cake is not a typed guess's, which claims no radius: the program refuses it (BadInstructionData)";
      } else if (d.radius !== 0n)
        return "a two-answer Cake claims no radius: the program refuses it (BadInstructionData)";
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
      const ledger = isLedgerCreation(used(d));
      const reading = ledger
        ? `${ledgerSubjectsText(d, used(d), extra.slice(1))}: ${ledgerQuestionText(d, used(d)[0]?.field ?? 0)}`
        : `${subjectsText(d, extra, ctx.cluster)}: ${questionText(d)}`;
      const text = `Create the Cake ${cake} for the kind 19 campaign ${a.campaign.address} ${next}, reading ${reading}${demo}; only an opening by ${a.payer.address} in this same slot attaches it; ${a.payer.address} pays its rent, at most ${formatSol(DEFAULT_CAKE_RENT)} SOL, back when the Cake is released after its campaign closes`;
      return { text, lamports: 0n };
    }
    case B.CakeRecord: {
      const whose = cakeOwnerKind(a) === "pot" ? "pot" : "campaign";
      const ledger = ctx.cakes?.get(cake)?.subjects[0]?.source === SubjectSource.Ledger;
      const text = recordText(
        d as { what: number; subjects: number; at: bigint },
        cake,
        whose,
        a.owner.address,
        extra,
        ledger,
      );
      return { text, lamports: 0n };
    }
    case B.CakeResolve:
      // Sprint 49: a pot's Cake puts its pot in review (section 5.1); the Cake's address says whose it is.
      if (cakeOwnerKind(a) === "pot") {
        const guessCake = ctx.cakes?.get(a.cake.address)?.format === Format.Guess;
        const claim =
          (d.radius as bigint) === 0n && !guessCake
            ? ""
            : `; it claims the radius ${d.radius} (a distance from the measured value, in the question's own units): the program counts every entry in a first pass that tries this radius beside its own (the middle of the distances still possible), the claim only when it is one of the distances the question's grid has and lies strictly inside what is still possible and is not that middle one, and either radius that confirms is the pot's`;
        return {
          text: `Resolve the Cake ${cake} of pot ${a.owner.address} on its records: the winning answers, or a void with its reason, and put the pot in review for the window it copied at opening${claim}`,
          lamports: 0n,
        };
      }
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
