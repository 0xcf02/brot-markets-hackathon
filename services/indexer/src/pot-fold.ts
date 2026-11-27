/**
 * Purpose: one opening of a pot, folded from its events (QUESTION-FORMATS-SPEC 1.0.5 sections 7.2 to 7.5 and 9; Sprint
 *          50, lane qs), pure: the opening's own facts, each answer's books (money, late, Turbo, weighted, wallets,
 *          joins), each wallet's entry on each answer, the Cake's records and result, the review's and the contest's
 *          acts, the snapshot, and what the settlement paid, in order of the program's `seq`. The pot's phase is read from
 *          the acts, never from a clock (a lapse leaves no event, so a lapsed review reads `in_review` until the pot is
 *          finalized). A void's reason is the last one an event named; a cancel is `CreatorCancelled`. `complete` says
 *          the opening's `seq` runs from 0 to its top with no hole (a hole a skipped event explains is closed by the
 *          caller, which passes `explained`). Nothing here reads a store or a clock.
 * Version: 0.1.0
 * Sprint:  50 (lane qs: the pot)
 */
import { CakeState, ContestDecision, Format, JOIN_FLAGS, VoidReason, type DecodedEvent } from "@brot/sdk/read";

import { potSeq, type PotOpenedEvent } from "./pot-events";
import type { Place } from "./team-at";

export type Placed = { event: DecodedEvent; place: Place };
type Data<N extends DecodedEvent["name"]> = Extract<DecodedEvent, { name: N }>["data"];

export type AnswerBooks = {
  pool: bigint;
  late: bigint;
  turbo: bigint;
  lateTurbo: bigint;
  weighted: bigint;
  wallets: Set<string>;
  joins: number;
};
export type EntryFacts = {
  baker: string;
  answer: number;
  amount: bigint;
  turbo: bigint;
  voucher: bigint;
  joins: number;
  usd: bigint;
  missing: number;
  first: Placed;
  lastSlot: bigint;
  settled: {
    paid: bigint;
    turboPaid: bigint;
    net: bigint;
    voucherToFee: bigint;
    oneSidedFee: bigint;
    /** The settlement's own key, `<signature>.<instruction>.<inner>`: what a shared win is named by. */
    key: string;
  } | null;
};
export type Facts = {
  opened: Data<"PotOpened">;
  /** The `PotOpened` itself, with its key and place. */
  openedEvent: PotOpenedEvent;
  openedAt: Placed;
  answers: AnswerBooks[];
  entries: Map<string, EntryFacts>;
  recorded: Data<"CakeRecorded">[];
  /** Sprint 51: the chain slot each `recorded` event landed at, in the same order (a touch's recording slot). */
  recordedSlots: bigint[];
  resolved: { data: Data<"CakeResolved">; at: Placed } | null;
  contested: boolean;
  final: boolean;
  voided: VoidReason;
  finalized: Data<"PotFinalized"> | null;
  finalizedSlot: bigint | null;
  cancelled: boolean;
  closed: { data: Data<"PotClosed">; at: Placed } | null;
  fee: Data<"PotFeeCollected"> | null;
  share: Data<"PotCreatorShareSettled"> | null;
  /** Sprint 51's fix round: a `PotPrizeAdded` landed (the books' prize is more than the opening's). */
  prizeAdded: boolean;
  prizes: Data<"PotPrizeSettled">[];
  complete: boolean;
  /** Sprint 52: a typed guess's joins and its `PotTallied` events, in order (kept for no other format): the guess view's inputs. */
  guessJoins: Data<"PotJoined">[];
  guessTallies: Data<"PotTallied">[];
};

const zero = (): AnswerBooks => ({
  ...{ pool: 0n, late: 0n, turbo: 0n, lateTurbo: 0n, weighted: 0n },
  ...{ wallets: new Set(), joins: 0 },
});

/** The entries' key: one wallet's money on one answer. */
export const entryKey = (baker: string, answer: number) => `${baker}:${answer}`;

/** Folds `events` (one opening's, in `seq` order, `PotOpened` first); null when they hold no `PotOpened`. */
export function foldPot(events: readonly Placed[], explained: ReadonlySet<number> = new Set()): Facts | null {
  const first = events[0];
  if (first?.event.name !== "PotOpened") return null;
  const opened = first.event.data;
  const facts: Facts = {
    ...{ opened, openedEvent: first.event, openedAt: first, entries: new Map() },
    answers: Array.from({ length: opened.answerCount }, zero),
    ...{
      recorded: [],
      recordedSlots: [],
      resolved: null,
      contested: false,
      final: false,
      voided: VoidReason.None,
      finalized: null,
    },
    ...{ finalizedSlot: null, cancelled: false, closed: null, fee: null, share: null, prizes: [], complete: true },
    prizeAdded: false,
    guessJoins: [],
    guessTallies: [],
  };
  const seqs = new Set<number>(explained);
  for (const p of events) {
    const e = p.event;
    seqs.add(Number(potSeq(e)));
    if (e.name === "PotJoined") join(facts, p, e.data);
    else if (e.name === "PotTallied") tally(facts, e.data);
    else if (e.name === "PotEntrySettled")
      settle(facts, e.data, `${e.key.signature}.${e.key.ixIndex}.${e.key.innerIndex}`);
    else if (e.name === "CakeRecorded") (facts.recorded.push(e.data), facts.recordedSlots.push(e.slot));
    else if (e.name === "CakeResolved") resolve(facts, p, e.data);
    else if (e.name === "PotPrizeAdded")
      facts.prizeAdded = true; // a sponsor's or the creator's prize: pot-pending.ts holds back
    else if (e.name === "PotContestOpened") facts.contested = true;
    else if (e.name === "PotConfirmed") facts.final = true;
    else if (e.name === "PotVoided") Object.assign(facts, { final: true, voided: e.data.voidReason });
    else if (e.name === "PotReread") facts.final ||= e.data.done;
    else if (e.name === "PotContestDecided") decide(facts, e.data);
    else if (e.name === "PotFinalized") finalize(facts, e.data, e.slot);
    else if (e.name === "PotFeeCollected") facts.fee = e.data;
    else if (e.name === "PotCreatorShareSettled") facts.share = e.data;
    else if (e.name === "PotPrizeSettled") facts.prizes.push(e.data);
    else if (e.name === "PotCancelled") Object.assign(facts, { cancelled: true, voided: VoidReason.CreatorCancelled });
    else if (e.name === "PotClosed") facts.closed = { data: e.data, at: p };
  }
  let top = -1;
  for (const s of seqs) if (s > top) top = s;
  for (let seq = 0; seq <= top; seq++) if (!seqs.has(seq)) facts.complete = false;
  return facts;
}

function join(f: Facts, at: Placed, d: Data<"PotJoined">) {
  if (f.opened.format === Format.Guess) f.guessJoins.push(d);
  const books = f.answers[d.answer];
  const voucher = (d.flags & JOIN_FLAGS.voucher) !== 0;
  if (books) {
    books.pool += d.amount;
    books.turbo += d.turboAmount;
    books.joins += 1;
    books.wallets.add(d.baker);
  }
  const key = entryKey(d.baker, d.answer);
  const e = f.entries.get(key) ?? {
    ...{ baker: d.baker, answer: d.answer, amount: 0n, turbo: 0n, voucher: 0n, joins: 0, usd: 0n, missing: 0 },
    ...{ first: at, lastSlot: at.event.slot, settled: null },
  };
  e.amount += d.amount;
  e.turbo += d.turboAmount;
  e.joins += 1;
  e.lastSlot = at.event.slot;
  if (voucher) e.voucher += d.amount;
  else e.usd += d.usdMicros;
  if (!voucher && (d.flags & JOIN_FLAGS.priceMissing) !== 0) e.missing += 1;
  f.entries.set(key, e);
}

function tally(f: Facts, d: Data<"PotTallied">) {
  if (f.opened.format === Format.Guess) f.guessTallies.push(d);
  f.answers.forEach((a, i) => {
    a.late += d.late[i] ?? 0n;
    a.lateTurbo += d.lateTurbo[i] ?? 0n;
    a.weighted += d.weighted[i] ?? 0n;
  });
}

function settle(f: Facts, d: Data<"PotEntrySettled">, key: string) {
  const e = f.entries.get(entryKey(d.baker, d.answer));
  if (e) e.settled = { ...{ paid: d.paid, turboPaid: d.turboPaid, net: d.net, key }, ...voucherAndFee(d) };
}

const voucherAndFee = (d: Data<"PotEntrySettled">) => ({ voucherToFee: d.voucherToFee, oneSidedFee: d.oneSidedFee });

function resolve(f: Facts, at: Placed, d: Data<"CakeResolved">) {
  f.resolved = { data: d, at };
  if (d.state === CakeState.Void) f.voided = d.voidReason;
}

function decide(f: Facts, d: Data<"PotContestDecided">) {
  f.final = true;
  if (d.decision === ContestDecision.Void) f.voided = d.voidReason;
}

function finalize(f: Facts, d: Data<"PotFinalized">, slot: bigint) {
  f.finalized = d;
  f.finalizedSlot = slot;
  if (d.voidReason !== VoidReason.None) f.voided = d.voidReason;
}

export { modeOf, phaseOf, voidOf, winnersOf } from "./pot-fold-result";
