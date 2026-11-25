/**
 * Purpose: a pot's instructions in words, from the very bytes signed (QUESTION-FORMATS-SPEC 1.0.5 sections 4.2, 4.3,
 *          5.1, 7.1, 7.5 and 7.8; Sprint 49's 55 to 59, 63 to 67 and 77), each with the most it can take from a signer:
 *          an opening names its format, its counts, each subject, its deadline, its epochs, its order and its eight
 *          values as raw integers (the format decides what each is), the pot, its Cake and its marker, who pays what
 *          (a tier at most `max_lamports`, one credit, or nothing for the house) and the four rents apart; a join its
 *          answer by number (0 to 7), its amount, its Turbo bound, its guess and its two guards; a prize its US$ and its
 *          bound; the review's and the contest's acts what they do to the whole question. A USDC move says units, and
 *          takes no SOL but rents. Shapes are ./summary-pot.ts's.
 * Version: 0.1.0
 * Sprint:  49 (lane qw: the pot's builders)
 *
 * [PROP] Every sentence here is this lane's proposal; a wallet sees one only for a pot instruction, which the devnet
 * program accepts only while a pot format is switched on.
 */
import { BrotMarketsInstruction as B } from "../idl/generated/programs";
import { Format, Origin, SubjectSource } from "../idl/generated/types";
import { bytesToHex } from "../read/bytes";
import type { Cluster } from "../read/clusters";
import { ACCOUNT_LEN, ContestDecision, ContestStage, SPL_TOKEN_PROGRAM_ID, Tier, VoidReason } from "../read/constants";
import { ACCOUNT_LEN_QUESTIONS } from "../read/constants-questions";
import { formatBps, formatSol, formatUtc } from "../read/format";
import { TEAM_VOID_REASONS } from "./decide-contest";
import { potVoidClass } from "../read/math/pot-void";
import { feedName } from "./summary-cake";
import { askedSubjects, potInUsdc, type PotCtx } from "./summary-pot";
import { formatUsdc } from "./summary-usdc-words";

type Slots = Record<string, { address: string }>;
type Meta = { address: string };
type Ctx = PotCtx & { cluster?: Cluster };
export type PotSaid = { text: string; lamports: bigint; units?: bigint };

const rentOf = (bytes: number) => (BigInt(bytes) + 128n) * 6_960n;
/** The four rents an opening pays at the runtime's default rate: the pot, its Cake, its marker and its data-less vault. */
export const DEFAULT_POT_OPENING_RENTS =
  rentOf(ACCOUNT_LEN_QUESTIONS.pot) +
  rentOf(ACCOUNT_LEN_QUESTIONS.cake) +
  rentOf(ACCOUNT_LEN.questionMarker) +
  rentOf(ACCOUNT_LEN.vault);

const ZERO = "11111111111111111111111111111111";
/** The accounts before a token tail (which starts with the SPL Token program): every one, without a tail. */
const headOf = (extra: readonly Meta[]) => {
  const at = extra.findIndex((m) => m.address === SPL_TOKEN_PROGRAM_ID);
  return at < 0 ? extra : extra.slice(0, at);
};
const money = (v: bigint, usdc: boolean) => (usdc ? `${formatUsdc(v)} USDC` : `${formatSol(v)} SOL`);
const said = (text: string, most: bigint, usdc: boolean): PotSaid =>
  usdc ? { text, lamports: 0n, units: most } : { text, lamports: most };

/** The question an opening names: every field of `PotQuestion`, the values raw. */
function questionText(d: Record<string, any>, extra: readonly Meta[], cluster: Cluster | undefined): string {
  const q = d.asked;
  const subjects = askedSubjects(d);
  const read = subjects.filter((s) => s.source !== SubjectSource.PythPrice).length;
  // The accounts read at opening sit after the live prices: the last `read` of the read-only head.
  const head = headOf(extra);
  let at = Math.max(head.length - read, 0);
  const live = head.slice(0, at).map((m) => m.address);
  const one = (s: (typeof subjects)[number], i: number) => {
    const source = SubjectSource[s.source] ?? `source ${s.source}`;
    const on =
      s.source === SubjectSource.PythPrice
        ? feedName(s.feedIndex, cluster)
        : (head[at++]?.address ?? "a missing account");
    return `${i}: ${source} of ${on} (group ${s.group})`;
  };
  const named = subjects.map(one).join("; ");
  const c = q.content;
  const epochs = c.epochStart === 0n && c.epochEnd === 0n ? "" : `, epochs ${c.epochStart} to ${c.epochEnd}`;
  const values = (c.values as bigint[]).map(String).join(", ");
  const prices = live.length > 0 ? `; live prices read at opening: ${live.join(", ")}` : "";
  return `a ${Format[q.format] ?? `format ${q.format}`} question with ${q.answerCount === 0 ? "a typed guess" : `${q.answerCount} answers`} over ${q.subjectCount} subject${q.subjectCount === 1 ? "" : "s"} (${named})${prices}, deadline ${formatUtc(c.deadlineAt)}${epochs}, order ${c.orderDesc ? "least first" : "most first"}, values [${values}]`;
}

function describeOpening(type: B, a: Slots, d: Record<string, any>, extra: readonly Meta[], ctx: Ctx): PotSaid {
  const usdc = d.currency === 1;
  const rents = `plus the rents of the pot, its vault${usdc ? "s" : ""}, its Cake ${a.cake.address} and its question marker ${a.question.address}, about ${formatSol(DEFAULT_POT_OPENING_RENTS)} SOL (returned when the pot closes; the marker refuses a question already asked)`;
  const what = `${usdc ? "USDC pot" : "pot"} ${a.pot.address} on ${questionText(d, extra, ctx.cluster)}`;
  const rules = `under creation rules version ${d.expectedParamsVersion}`;
  if (type === B.HousePotOpen) {
    const ops = (d.operators as string[]).filter((k) => k !== ZERO);
    const demo = ops.length > 0 ? `; a house demonstration whose operators ${ops.join(" and ")} may not join` : "";
    return {
      text: `Open the house ${what}; opened free by ${a.opener.address} (the house opener or a team key), who pays nothing ${rents}${demo}; ${rules}`,
      lamports: 0n,
    };
  }
  const tier = Tier[d.tier] ?? `tier byte ${d.tier}`;
  if (d.origin === Origin.Credit)
    return {
      text: `Open ${what}; created by ${a.creator.address} with one ${tier} Levain credit of its record ${a.credits.address}, nothing to pay, ${rents}; ${rules}`,
      lamports: 0n,
    };
  if (d.origin !== Origin.Paid)
    return {
      text: `Open ${what} with origin byte ${d.origin}, which the program refuses: a pot is opened paid or with a credit here`,
      lamports: 0n,
    };
  const from = usdc
    ? "from its token account into the pot's token vault (no Pyth price is read)"
    : "into its vault, at Pyth's SOL/USD price";
  return said(
    `Open ${what}; created by ${a.creator.address}, who pays the ${tier} tier's price ${from}, at most ${money(d.maxLamports, usdc)}, ${rents}; ${rules}`,
    d.maxLamports,
    usdc,
  );
}

/** The answer a join names, and its guess: a guess pot's entry is answer 0 with the guess; any other names no guess. */
const answerText = (d: Record<string, any>) =>
  `${d.answer > 7 ? `answer byte ${d.answer}, which the program refuses (AnswerOutOfRange)` : `answer ${d.answer} (counted from 0)`}${d.guess === 0n ? "" : `, with the guess ${d.guess} (a guess pot's only)`}`;

function describeJoin(type: B, a: Slots, d: Record<string, any>, extra: readonly Meta[], ctx: Ctx): PotSaid {
  const usdc = potInUsdc(type, d, a, ctx);
  const first = d.expectedEntryTotal === 0n;
  const rents = `plus ${first ? "the rents of the entry and of the join's record" : "the rent of the join's record"}${usdc ? " in SOL" : ""} (returned to the baker when the pot settles)`;
  const turbo =
    d.maxTurboLamports === 0n
      ? "no Turbo"
      : `the Turbo on top from the baker's ${usdc ? "token account" : "wallet"}, at most ${money(d.maxTurboLamports, usdc)} (refused above that bound or if the TURBO switch is off)`;
  const guards = `refused if the return estimate is below ${formatBps(d.minReturnBps)}, if the baker's total on that answer is not ${money(d.expectedEntryTotal, usdc)}, or once the pot is locked`;
  const lock = headOf(extra);
  const reads = lock.length === 0 ? "" : `; the lock reads ${lock.map((m) => m.address).join(", ")}`;
  if (type === B.PotVoucherJoin)
    return said(
      `Spend voucher ${a.voucher.address} as ${a.baker.address}'s entry in pot ${a.pot.address} on ${answerText(d)}: the whole voucher joins that answer, flagged VOUCHER, with ${turbo}; its rent goes back to its loader ${a.loader.address}; ${guards}; ${rents}${reads}`,
      d.maxTurboLamports,
      usdc,
    );
  return said(
    `Join pot ${a.pot.address} on ${answerText(d)} with ${money(d.amount, usdc)} from ${a.baker.address}${usdc ? "'s token account" : ""}, with ${turbo}; ${guards}; ${rents}${reads}`,
    d.amount + d.maxTurboLamports,
    usdc,
  );
}

/** A void's class by its reason, as the pot's own table names it (`pot_void_class`: `StaleFeed` is a house failure). */
const classOf = (reason: VoidReason) =>
  potVoidClass(reason) === "HouseFailure" ? "a house failure" : "an outside cause";

function reviewText(type: B, a: Slots, d: Record<string, any>, extra: readonly Meta[]): string {
  const pot = a.pot.address;
  switch (type) {
    case B.TeamPotConfirm:
      return `Confirm the result of pot ${pot} and end its review window (refused for the team key that opened it)`;
    case B.TeamPotVoid: {
      const base = `Void pot ${pot}, the whole question (${VoidReason[d.reason] ?? `reason byte ${d.reason}`}), note hash ${bytesToHex(d.noteHash)}`;
      return TEAM_VOID_REASONS.includes(d.reason)
        ? `${base}: ${classOf(d.reason)}; only a result the Cake already voided, never one with winners, and never a house failure recorded as an outside cause; every answer is voided together`
        : `${base}, which the program refuses (VoidReasonNotForTeam)`;
    }
    case B.TeamPotOpenContest:
      if (d.stage === ContestStage.Stage1)
        return `Contest the result of pot ${pot} (stage 1, 24 hours): its payout pauses while the Cake's records that carry their own time are proven again, a page at a time; a disagreement, or a stage 1 nobody finishes, gives the admin 48 hours to confirm or void the whole question, never to pick another winner`;
      if (d.stage === ContestStage.Stage2)
        return `Send the contest of pot ${pot} to the admin (stage 2, 48 hours): only a contest at stage 1, before stage 1's deadline; the admin confirms or voids the whole question, never picks another winner`;
      return `Contest pot ${pot} with stage byte ${d.stage}, which the program refuses (BadInstructionData): the byte is 1 (open) or 2 (send to the admin)`;
    case B.PotReread: {
      const proofs =
        extra.length === 0
          ? "no proof offered"
          : `the proofs ${extra.map((m) => m.address).join(", ")}, in record order`;
      return `Prove again the next page of the records of pot ${pot}'s Cake ${a.cake.address}, from the pot's cursor, with ${proofs}: the same values keep the stored result, a different one sends the question to the admin`;
    }
    default: {
      const note = `note hash ${bytesToHex(d.noteHash)}`;
      if (d.decision === ContestDecision.Confirm)
        return `As the admin, confirm the stored result of contested pot ${pot}${d.voidReason === VoidReason.None ? "" : ` with void reason ${VoidReason[d.voidReason]}, which the program refuses (ConfirmWithVoidReason)`}: it pays out as stored; ${note}`;
      const reason = VoidReason[d.voidReason] ?? `reason byte ${d.voidReason}`;
      return TEAM_VOID_REASONS.includes(d.voidReason)
        ? `As the admin, void contested pot ${pot}, the whole question (${reason}): ${classOf(d.voidReason)}; ${note}`
        : `As the admin, void contested pot ${pot} (${reason}), which the program refuses (VoidReasonNotForTeam); ${note}`;
    }
  }
}

/** The words of a pot instruction, and the most it takes from a signer (lamports, or USDC units). */
export function describePot(type: B, a: Slots, d: Record<string, any>, extra: readonly Meta[], ctx: Ctx): PotSaid {
  if (type === B.PotOpen || type === B.HousePotOpen) return describeOpening(type, a, d, extra, ctx);
  if (type === B.PotJoin || type === B.PotVoucherJoin) return describeJoin(type, a, d, extra, ctx);
  if (type === B.PotAddPrize) {
    const usdc = potInUsdc(type, d, a, ctx);
    const price = usdc ? `US$${d.usd} in USDC from its token account` : `US$${d.usd} at Pyth's SOL/USD price`;
    return said(
      `Add a prize to pot ${a.pot.address} from ${a.sponsor.address} under creation rules version ${d.expectedParamsVersion}: ${price}, at most ${money(d.maxLamports, usdc)}, all of it into the pot's ${usdc ? "token " : ""}vault, split between the pot part and Brot's part at the pot's own rate; refused for the admin or a team key, past the pot's three sponsor places, after entries close or while paused`,
      d.maxLamports,
      usdc,
    );
  }
  if (type === B.PotCreatorCancel)
    return {
      text: `Cancel pot ${a.pot.address} as ${a.canceller.address} (its creator; for a house pot, the house opener or a team key), before its first entry: it settles as a refund, and the question can be opened again once it closes`,
      lamports: 0n,
    };
  return { text: reviewText(type, a, d, extra), lamports: 0n };
}
