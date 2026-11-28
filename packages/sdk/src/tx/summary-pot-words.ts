/**
 * Purpose: a pot's openings, joins, prize and cancel in words, from the very bytes signed (QUESTION-FORMATS-SPEC 1.0.5
 *          sections 4.2, 4.3, 5.1, 7.1 and 7.5; Sprint 49's 55 to 59 and 77), each with the most it can take from a signer:
 *          an opening names its format, its counts, each subject (its feed, group, field and direction, and any unused slot
 *          that is not zero), its deadline, its epochs, its order and its eight values as raw integers, the pot, its Cake
 *          and its marker, who pays what (a tier at most `max_lamports`, one credit that stays spent, or only the rents
 *          for the house), what the payment becomes (the pot's prize and the opening fee, with the terms the screen read)
 *          and the rents apart, the token vault's in USDC; a join its answer by number (0 to 7), its amount, its Turbo
 *          bound, its guess and its two guards; a prize its US$, its bound and when it comes back; a cancel what the
 *          creator loses. A USDC move says units, and takes no SOL but rents. Shapes are ./summary-pot.ts's, the review's
 *          sentences ./summary-pot-review.ts's.
 * Version: 0.2.0 (the fix round: what the price becomes, the token vault's rent, the cancel's loss and the prize's return;
 *          no live price or lock account; 0.1.0)
 * Sprint:  49 (lane qw: the pot's builders)
 *
 * [PROP] Every sentence here is this lane's proposal, for Ronaldo's approval before a pot bit goes on (the session log
 * lists them). The join's own sentence is left for Sprint 50's page.
 */
import { BrotMarketsInstruction as B } from "../idl/generated/programs";
import { Direction, Format, Origin, SubjectSource } from "../idl/generated/types";
import { TOKEN_ACCOUNT_LEN } from "../read/chain/token-account";
import type { Cluster } from "../read/clusters";
import { ACCOUNT_LEN, Tier } from "../read/constants";
import { ACCOUNT_LEN_QUESTIONS } from "../read/constants-questions";
import { formatBps, formatSol, formatUtc } from "../read/format";
import { POT_FLAGS } from "../read/accounts-questions";
import { feedName } from "./summary-cake";
import { reviewText } from "./summary-pot-review";
import { POT_SETTLE, settleText } from "./summary-pot-settle";
import { raceJoinLead } from "./summary-pot-race";
import { askedSubjects, potInUsdc, type PotCtx } from "./summary-pot";
import type { OpeningTerms } from "./summary-open";
import { formatUsdc } from "./summary-usdc-words";

type Slots = Record<string, { address: string }>;
type Meta = { address: string };
type Ctx = PotCtx & { cluster?: Cluster; terms?: OpeningTerms };
export type PotSaid = { text: string; lamports: bigint; units?: bigint };

const rentOf = (bytes: number) => (BigInt(bytes) + 128n) * 6_960n;
/** The four rents an opening pays at the runtime's default rate: the pot, its Cake, its marker and its data-less vault. */
export const DEFAULT_POT_OPENING_RENTS =
  rentOf(ACCOUNT_LEN_QUESTIONS.pot) +
  rentOf(ACCOUNT_LEN_QUESTIONS.cake) +
  rentOf(ACCOUNT_LEN.questionMarker) +
  rentOf(ACCOUNT_LEN.vault);

const ZERO = "11111111111111111111111111111111";
const money = (v: bigint, usdc: boolean) => (usdc ? `${formatUsdc(v)} USDC` : `${formatSol(v)} SOL`);
const said = (text: string, most: bigint, usdc: boolean): PotSaid =>
  usdc ? { text, lamports: 0n, units: most } : { text, lamports: most };

/** The question an opening names: every field of `PotQuestion`, the values raw. */
function questionText(d: Record<string, any>, cluster: Cluster | undefined): string {
  const q = d.asked;
  const subjects = askedSubjects(d);
  const one = (s: (typeof subjects)[number], i: number) => {
    const source = SubjectSource[s.source] ?? `source ${s.source}`;
    const on =
      s.source === SubjectSource.PythPrice
        ? feedName(s.feedIndex, cluster)
        : s.source === SubjectSource.DbcGraduation
          ? `the Meteora DBC curve passed as read-only account ${i + 1} after the listed ones`
          : "an account this build does not read";
    const field = s.field === 0 ? "" : `, field ${s.field}`;
    const way = s.direction === 0 ? "" : `, direction ${Direction[s.direction] ?? s.direction}`;
    return `${i}: ${source} of ${on} (group ${s.group}${field}${way})`;
  };
  const unused = (q.subjects as any[])
    .slice(Math.min(q.subjectCount, 10))
    .some((s) => s.source !== 0 || s.field !== 0 || s.group !== 0 || s.direction !== 0 || s.feedIndex !== 0);
  const c = q.content;
  const epochs = c.epochStart === 0n && c.epochEnd === 0n ? "" : `, epochs ${c.epochStart} to ${c.epochEnd}`;
  const values = (c.values as bigint[]).map(String).join(", ");
  const spare = unused ? "; a subject slot past the count is not zero, which the program refuses" : "";
  const head = `a ${Format[q.format] ?? `format ${q.format}`} question with ${q.answerCount === 0 ? "a typed guess" : `${q.answerCount} answers`} over ${q.subjectCount} subject${q.subjectCount === 1 ? "" : "s"} (${subjects.map(one).join("; ")}${spare}), deadline ${formatUtc(c.deadlineAt)}${epochs}`;
  // A typed guess's first three values are its grid: the least guess, the greatest and the step, in the feed's own scale.
  if (q.format === Format.Guess) {
    const [min, max, step] = c.values as bigint[];
    return `${head}, a grid of guesses from ${min} to ${max} in steps of ${step} (raw integers, in the feed's own scale), values [${values}]`;
  }
  return `${head}, order ${c.orderDesc ? "least first" : "most first"}, values [${values}]`;
}

/** What a paid opening's price becomes, with the terms the screen read when they are the version the bytes bind. */
function termsText(version: number, tier: number, t: OpeningTerms | undefined): string {
  const split =
    "the payment splits into the pot's prize and the opening fee, which is Brot's unless a technical failure voids the question";
  if (!t || t.version !== version || (t.tier !== undefined && t.tier !== tier))
    return `under creation rules version ${version}: ${split}, at the tier's rate`;
  return `under creation rules version ${version}: ${formatBps(t.openingPrizeBps)} of the payment becomes the pot's prize and the rest is the opening fee, which is Brot's unless a technical failure voids the question; the creator's share is ${formatBps(t.creatorShareBps)} of the entries and Brot's fee ${formatBps(t.feeBps)} of the losing answers, capped by the pot's fee cap`;
}

function describeOpening(type: B, a: Slots, d: Record<string, any>, ctx: Ctx): PotSaid {
  const usdc = d.currency === 1;
  const rent = DEFAULT_POT_OPENING_RENTS + (usdc ? rentOf(TOKEN_ACCOUNT_LEN) : 0n);
  const vaults = usdc ? "its vault and its token vault" : "its vault";
  const rents = `the rents of the pot, ${vaults}, its Cake ${a.cake.address} and its question marker ${a.question.address}, about ${formatSol(rent)} SOL (returned when the pot closes; the marker refuses a question already asked)`;
  const what = `${usdc ? "USDC pot" : "pot"} ${a.pot.address} on ${questionText(d, ctx.cluster)}`;
  const rules = `under creation rules version ${d.expectedParamsVersion}`;
  if (type === B.HousePotOpen) {
    const ops = (d.operators as string[]).filter((k) => k !== ZERO);
    const demo = ops.length > 0 ? `; a house demonstration whose operators ${ops.join(" and ")} may not join` : "";
    return {
      text: `Open the house ${what}; opened free by ${a.opener.address} (the house opener or a team key), who pays only ${rents}${demo}; ${rules}`,
      lamports: 0n,
    };
  }
  const tier = Tier[d.tier] ?? `tier byte ${d.tier}`;
  if (d.origin === Origin.Credit)
    return {
      text: `Open ${what}; created by ${a.creator.address} with one ${tier} Levain credit of its record ${a.credits.address}, which stays spent whatever becomes of the pot; nothing to pay but ${rents}; ${rules}`,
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
    `Open ${what}; created by ${a.creator.address}, who pays the ${tier} tier's price ${from}, at most ${money(d.maxLamports, usdc)}, plus ${rents}; ${termsText(d.expectedParamsVersion, d.tier, ctx.terms)}`,
    d.maxLamports,
    usdc,
  );
}

/** The answer a join names, and its guess: a guess pot's entry is answer 0 with the guess; any other names no guess. */
const answerText = (d: Record<string, any>, guessPot = false) =>
  `${d.answer > 7 ? `answer byte ${d.answer}, which the program refuses (AnswerOutOfRange)` : `answer ${d.answer} (counted from 0)`}${d.guess === 0n && !guessPot ? "" : `, with the guess ${d.guess} (a guess pot's only)`}`;

function describeJoin(type: B, a: Slots, d: Record<string, any>, ctx: Ctx): PotSaid {
  const usdc = potInUsdc(type, d, a, ctx);
  const first = d.expectedEntryTotal === 0n;
  // A pot the screen read as a typed guess's (no answers) always names the guess, a guess of zero included.
  const guessPot = ctx.pots?.get(a.pot.address)?.answerCount === 0;
  const rents = `plus ${first ? "the rents of the entry and of the join's record" : "the rent of the join's record"}${usdc ? " in SOL" : ""} (returned to the baker when the pot settles)`;
  const turbo =
    d.maxTurboLamports === 0n
      ? "no Turbo"
      : `the Turbo on top from the baker's ${usdc ? "token account" : "wallet"}, at most ${money(d.maxTurboLamports, usdc)} (refused above that bound or if the TURBO switch is off)`;
  // A race on prices reads each subject's own price account (derived from the Cake's feeds, read-only) and refuses a join while any
  // price is stale, in another scale, or inside the join buffer around its target (fix round, red team L2).
  const prices = raceJoinLead(ctx.cakes?.get(a.cake.address)).filter((x): x is string => x !== null);
  const race =
    prices.length === 0
      ? ""
      : `, reading the price accounts ${prices.join(", ")} (refused while any price is stale, in another scale or within the join buffer of its target)`;
  const guards = `refused if the return estimate is below ${formatBps(d.minReturnBps)}, if the baker's total on that answer is not ${money(d.expectedEntryTotal, usdc)}, or once the pot is locked${race}`;
  if (type === B.PotVoucherJoin)
    return said(
      `Spend voucher ${a.voucher.address} as ${a.baker.address}'s entry in pot ${a.pot.address} on ${answerText(d, guessPot)}: the whole voucher joins that answer, flagged VOUCHER, with ${turbo}; its rent goes back to its loader ${a.loader.address}; ${guards}; ${rents}`,
      d.maxTurboLamports,
      usdc,
    );
  return said(
    `Join pot ${a.pot.address} on ${answerText(d, guessPot)} with ${money(d.amount, usdc)} from ${a.baker.address}${usdc ? "'s token account" : ""}, with ${turbo}; ${guards}; ${rents}`,
    d.amount + d.maxTurboLamports,
    usdc,
  );
}

/** What a cancel does to the creator, from the pot the screen read; both readings named when it did not. */
function cancelText(a: Slots, ctx: Ctx): string {
  const read = ctx.pots?.get(a.pot.address);
  const house = read ? (read.flags & POT_FLAGS.house) !== 0 : undefined;
  const as =
    house === undefined
      ? "as its creator (for a house pot, as the house opener or a team key)"
      : house
        ? "for the house"
        : "as its creator";
  const back = house
    ? "a house pot holds no prize of its own and no opening fee"
    : "the prize back to the creator; Brot keeps the opening fee";
  const spent = read && (read.flags & POT_FLAGS.credit) === 0 ? "" : "; a credit that opened it stays spent";
  return `Cancel pot ${a.pot.address} ${as} ${a.canceller.address}, before its first entry: it settles as a refund (${back}); an added prize's pot part goes back to its sponsor${spent}`;
}

/** The words of a pot instruction, and the most it takes from a signer (lamports, or USDC units). */
export function describePot(type: B, a: Slots, d: Record<string, any>, extra: readonly Meta[], ctx: Ctx): PotSaid {
  if (type === B.PotOpen || type === B.HousePotOpen) return describeOpening(type, a, d, ctx);
  if (type === B.PotJoin || type === B.PotVoucherJoin) return describeJoin(type, a, d, ctx);
  if (type === B.PotAddPrize) {
    const usdc = potInUsdc(type, d, a, ctx);
    const price = usdc ? `US$${d.usd} in USDC from its token account` : `US$${d.usd} at Pyth's SOL/USD price`;
    return said(
      `Add a prize to pot ${a.pot.address} from ${a.sponsor.address} under creation rules version ${d.expectedParamsVersion}: ${price}, at most ${money(d.maxLamports, usdc)}, all of it into the pot's ${usdc ? "token " : ""}vault, split at the pot's own rate between the pot part, which joins the winners' prize in a split and comes back to the sponsor otherwise, and Brot's part, held until the pot closes, which comes back with the pot part on a void; refused for the admin or a team key, while the SPONSOR switch is off, outside the sponsorship range or past the pot's three sponsor places (a third party), below the pot's minimum entry or above US$1,000,000 (its creator, whose prize takes no place), after entries close, while paused, or for a second prize from this wallet`,
      d.maxLamports,
      usdc,
    );
  }
  if (type === B.PotCreatorCancel) return { text: cancelText(a, ctx), lamports: 0n };
  if (POT_SETTLE.includes(type)) return { text: settleText(type, a, extra as never, ctx, d), lamports: 0n };
  return { text: reviewText(type, a, d, extra, ctx), lamports: 0n };
}
