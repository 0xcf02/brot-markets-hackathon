/**
 * Purpose: the indexer's kind 19 test chain (QUESTION-FORMATS-SPEC 1.0.3 sections 4.1 and 9; Sprint 47, lane qs): the
 *          Cake's four events as `cake_create`, `cake_record`, `cake_resolve` and `cake_release` write them (a duel of
 *          two Pyth prices by default, the Cake's own `seq` from 0), a kind 19 `CampaignOpened` whose metric account is
 *          the Cake, and a landed transaction that lists the Cake and its campaign among its accounts, as the program's
 *          instructions do. Each is a `FakeEvent` for ./fake-chain.ts's `txOf`.
 * Version: 0.1.0
 * Sprint:  47 (lane qs)
 */
import { CakeState, Format, ReaderKind, SubjectSource, VoidReason, type RpcTransaction } from "@brot/sdk/read";

import { CREATOR, opened, resolved, txOf, type FakeEvent } from "./fake-chain";

/** The Cake's moments: the opening's minute and the deadline. */
export const OPENS = 1_800_000_000n;
export const DEADLINE = 1_800_600_000n;
/** Two Pyth feed ids, and a stake pool's account (base58). */
export const FEED_A = new Uint8Array(32).fill(0xa1);
export const FEED_B = new Uint8Array(32).fill(0xb2);

type Subject = { source: SubjectSource; key: Uint8Array };
const EMPTY: Subject = { source: SubjectSource.PythPrice, key: new Uint8Array(32) };

/** `CakeCreated`: a duel of two prices unless `over` says otherwise (`flags` 1 is a house demonstration). */
export function cakeCreated(cake: string, owner: string, over: Record<string, unknown> = {}): FakeEvent {
  const subjects = (over.subjects as Subject[] | undefined) ?? [
    { source: SubjectSource.PythPrice, key: FEED_A },
    { source: SubjectSource.PythPrice, key: FEED_B },
  ];
  const padded = [...subjects, ...Array(10 - subjects.length).fill(EMPTY)].map((s) => ({ ...s, field: 0 }));
  return {
    name: "CakeCreated",
    data: {
      ...{ cake, owner, seq: 0n, contentHash: new Uint8Array(32).fill(3), format: Format.Duel },
      ...{ subjectCount: subjects.length, answerCount: 2, flags: 0, payer: CREATOR, opensAt: OPENS },
      ...{ deadlineAt: DEADLINE, birthValues: Array(10).fill(0n), birthSlot: 10n },
      ...over,
      subjects: padded,
    },
  };
}

/** One subject's record: its index, value, slot, time and exponent. */
export type Rec = { i: number; value: bigint; slot?: bigint; time: bigint; exponent?: number };

/**
 * `CakeRecorded`: `what` 0 the baselines, 1 the measures, 2 a curve's stamp, 3 a race's touch, 4 a Clock crossing, of the
 * subjects in `recs`; since Sprint 51 the event ends with the book's close (`bookClosesAt`, the deadline plus an hour unless
 * the test says) and carries the Cake's `infoAt` after the record.
 */
export function cakeRecorded(
  cake: string,
  owner: string,
  seq: bigint,
  what: number,
  recs: Rec[],
  after: { infoAt?: bigint; bookClosesAt?: bigint } = {},
): FakeEvent {
  const [values, slots, times] = [Array(10).fill(0n), Array(10).fill(0n), Array(10).fill(0n)];
  const exponents = Array(10).fill(0);
  let subjects = 0;
  for (const r of recs) {
    subjects |= 1 << r.i;
    [values[r.i], slots[r.i], times[r.i], exponents[r.i]] = [r.value, r.slot ?? 100n, r.time, r.exponent ?? -8];
  }
  return {
    name: "CakeRecorded",
    data: {
      ...{ cake, owner, seq, what, subjects, recorded: 0, values, slots, times, exponents },
      ...{ infoAt: after.infoAt ?? 0n, bookClosesAt: after.bookClosesAt ?? DEADLINE + 3_600n },
      ...{ dataHash: new Uint8Array(32), crossingSlot: 0n },
    },
  };
}

/** `CakeResolved`: `winners` bit 0 is answer 0 (YES on kind 19), bit 1 answer 1 (NO); a void names its reason. */
export function cakeResolved(cake: string, owner: string, seq: bigint, winners: number, reason?: VoidReason) {
  const state = reason === undefined ? CakeState.Resolved : CakeState.Void;
  return {
    name: "CakeResolved",
    data: {
      ...{ cake, owner, seq, state, winners, voidReason: reason ?? VoidReason.None, infoAt: 0n, eventAt: DEADLINE },
      ...{ measured: 0n, radius: 0n, resolvedAt: DEADLINE + 120n, resolvedSlot: 900n },
    },
  } as FakeEvent;
}

export const cakeReleased = (cake: string, lamports = 15_100_000n): FakeEvent => ({
  name: "CakeReleased",
  data: { cake, payer: CREATOR, lamports },
});

/** A kind 19 opening on `cake`: no target, no feed. */
export const openedCake = (campaign: string, cake: string, over: Record<string, unknown> = {}) =>
  opened(campaign, {
    kind: ReaderKind.CakeAnswer,
    metricAccount: cake,
    target: 0n,
    feedId: new Uint8Array(32),
    ...over,
  });

type ResolvedMore = { reason?: VoidReason; observed?: bigint; publishTime?: bigint };

/**
 * The campaign's `CampaignResolved` on kind 19 (`outcome` 1 YES, 2 NO, 3 Void): `observed` the winners' bits (zero on a
 * void) unless `more` says otherwise, and `publishTime` the Cake's `info_at` (zero: no event).
 */
export function resolvedCake(campaign: string, seq: bigint, outcome: 1 | 2 | 3, more: ResolvedMore = {}): FakeEvent {
  const event = resolved(campaign, seq, outcome, ReaderKind.CakeAnswer);
  const bits = outcome === 1 ? 1n : outcome === 2 ? 2n : 0n;
  const data = { voidReason: more.reason ?? VoidReason.None, observedValue: more.observed ?? bits };
  return { ...event, data: { ...event.data, ...data, publishTime: more.publishTime ?? 0n } };
}

/** `txOf`, with `accounts` (the Cake, its campaign) among the transaction's accounts. */
export function txWith(name: string, slot: number, events: FakeEvent[], accounts: string[]): RpcTransaction {
  const tx = txOf(name, slot, events);
  const known = tx.transaction.message.accountKeys as string[];
  const keys = [...known, ...accounts.filter((a) => !known.includes(a))];
  return { ...tx, transaction: { ...tx.transaction, message: { ...tx.transaction.message, accountKeys: keys } } };
}
