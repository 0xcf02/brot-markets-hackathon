/**
 * Purpose: a pot question as the LiteSVM tests name it and the kit's own oracle of its content hash and question key
 *          (QUESTION-FORMATS-SPEC 1.0.5 sections 4.1, 4.2 and 8.2): node's SHA-256, independent of the program's
 *          `pots/content.rs`. Split out of ./questions-pot-kit.ts, which re-exports it.
 * Version: 0.1.0
 * Sprint:  49 (the pot's accounts, opening, joins and review; the fix round)
 */
import { createHash } from "node:crypto";

import { address, type Address } from "@solana/kit";

import { encode } from "./layouts";
import * as P from "./program";
import { feedBytes, FEEDS, Format, onGrid, Source } from "./questions-cake-kit";
import { CAKE_CONTENT, CAKE_SUBJECT } from "./structs-questions";

export const ZERO = address("11111111111111111111111111111111");
export const WEEK = 7n * P.DAY;
export const E8 = 100_000_000n;
/** This build's one pair: F4 on Pyth prices. The three devnet feeds with fixtures, in ascending feed id order. */
export const CHOICE = ["BTC", "SOL", "ETH"] as const;
/** BTC's capture under another feed's own id: a subject with no capture of its own (every listed feed but BTC, SOL and ETH). */
const asFeed = (feed: keyof typeof FEEDS) => `pyth-btc-usd-devnet@${FEEDS[feed].id}`;
export const FIXTURE = {
  BTC: "pyth-btc-usd-devnet",
  SOL: "pyth-sol-usd-devnet",
  ETH: "pyth-eth-usd-devnet",
  /** A fourth price subject of a race: WBTC/USD (feed id c9d8..., below BTC's in ascending order). */
  WBTC: asFeed("WBTC"),
  PYTH: asFeed("PYTH"),
  USDC: asFeed("USDC"),
  USDT: asFeed("USDT"),
  JITOSOL: asFeed("JITOSOL"),
  BONK: asFeed("BONK"),
  WIF: asFeed("WIF"),
  XAU: asFeed("XAU"),
} as const;

/** A pot question as a test names it: F4 on the three feeds by default. */
export type PotAsk = {
  format?: number;
  feeds?: readonly (keyof typeof FEEDS)[];
  /** Raw subject arguments in place of `feeds` (a refusal's). */
  subjects?: Record<string, number>[];
  deadlineAt: bigint;
  usdc?: boolean;
  orderDesc?: number;
  values?: bigint[];
  epochStart?: bigint;
  epochEnd?: bigint;
  /** A Clock subject (F5 on an epoch's average slot time) in place of prices. */
  clock?: boolean;
  answerCount?: number;
  subjectCount?: number;
  operators?: Address[];
  /** DBC curves (question 68, F4 on stamps), in ascending address order: one subject each, and a last answer "none". */
  curves?: Address[];
  /** Sprint 51: each subject's `field` and `direction` (a race's absolute or percent target and its way; F9's slot or epoch). */
  marks?: { field?: number; direction?: number; group?: number; feed_index?: number }[];
  /** Sprint 54: DAMM v2 or CLMM pools whose fee counters are the subjects (questions 67, 81 and 100), in ascending address order. */
  counters?: { pool: Address; source?: number; field?: number }[];
};

const subjectsOf = (a: PotAsk) =>
  a.subjects ??
  (a.counters
    ? a.counters.map((c) => ({ source: c.source ?? Source.DammV2Fees, field: c.field ?? 0 }))
    : a.curves
      ? a.curves.map(() => ({ source: Source.DbcGraduation }))
      : a.clock
        ? [{ source: Source.Clock }]
        : (a.feeds ?? CHOICE).map((f) => ({ source: Source.PythPrice, feed_index: FEEDS[f].index })));

/** `PotQuestion` (206 bytes) of `a`. */
export function questionOf(a: PotAsk) {
  const named = subjectsOf(a).map((s, i) => ({ ...s, ...(a.marks?.[i] ?? {}) }));
  return {
    format: a.format ?? Format.MultipleChoice,
    subject_count: a.subjectCount ?? named.length,
    answer_count: a.answerCount ?? named.length + (a.curves ? 1 : 0),
    content: {
      deadline_at: a.deadlineAt,
      epoch_start: a.epochStart ?? 0n,
      epoch_end: a.epochEnd ?? 0n,
      order_desc: a.orderDesc ?? 0,
      values: Array.from({ length: 8 }, (_, i) => a.values?.[i] ?? 0n),
    },
    subjects: Array.from({ length: 10 }, (_, i) => named[i] ?? {}),
  };
}

/** The formats of the pot's family by their numbers (the Rust `Format`); `Format` of the Cake kit stops at F4. */
export const PotFormat = { MultipleChoice: 2, Ranges: 3, Race: 4, When: 5, HowMany: 6, Ranking: 7, Guess: 8 } as const;
/** The pot formats measured from a baseline: their opening enters the hash (section 4.1); a race on percent targets too. */
const FROM_BASELINE: number[] = [PotFormat.MultipleChoice, PotFormat.HowMany, PotFormat.Ranking];
const fromBaseline = (a: PotAsk, format: number) =>
  !!a.counters ||
  FROM_BASELINE.includes(format) ||
  (format === PotFormat.Race && !a.curves && a.marks?.[0]?.field === 1);

/** The compact content's `values` as the canonical content holds them: targets for a race, a guess's three, bounds. */
function valuesOf(format: number, v: bigint[] = []) {
  const at = (i: number) => v[i] ?? 0n;
  if (format === PotFormat.Race) return { targets: [0, 1, 2, 3].map(at) };
  if (format === PotFormat.Guess) return { guess_min: at(0), guess_max: at(1), guess_step: at(2) };
  return { bounds: [0, 1, 2, 3, 4, 5, 6].map(at), threshold: at(7) };
}

/**
 * The kit's oracle of the pot's content hash: the head, `opens_at` on the 300 s grid for a format measured from a
 * baseline (F4, F10, F11) and zero for a level format, the deadline, the canonical content's rest, ten stored
 * subjects.
 */
export function potHashOf(a: PotAsk, at: bigint): Uint8Array {
  const curves = a.curves;
  const counters = a.counters;
  const feeds = counters
    ? (counters as never[])
    : curves
      ? (curves as never[])
      : a.clock
        ? (["CLOCK"] as never[])
        : (a.feeds ?? CHOICE);
  const format = a.format ?? Format.MultipleChoice;
  const opensAt = at - (((at % 60n) + 60n) % 60n);
  const content = encode(CAKE_CONTENT, {
    opens_at: opensAt,
    deadline_at: a.deadlineAt,
    epoch_start: a.epochStart ?? 0n,
    epoch_end: a.epochEnd ?? 0n,
    currency: a.usdc ? 1 : 0,
    order_desc: a.orderDesc ?? 0,
    ...valuesOf(format, a.values),
  });
  const head = new Uint8Array(16);
  const view = new DataView(head.buffer);
  view.setBigInt64(0, fromBaseline(a, format) && !curves ? onGrid(opensAt) : 0n, true);
  view.setBigInt64(8, a.deadlineAt, true);
  const hash = createHash("sha256")
    .update(Uint8Array.of(format, feeds.length, a.answerCount ?? feeds.length + (curves ? 1 : 0)))
    .update(head)
    .update(content.subarray(16));
  for (let i = 0; i < 10; i++) {
    const feed = feeds[i];
    const stored =
      counters && feed
        ? encode(CAKE_SUBJECT, {
            source: counters[i]!.source ?? Source.DammV2Fees,
            field: counters[i]!.field ?? 0,
            account: counters[i]!.pool,
            feed_id: new Uint8Array(32),
          })
        : curves && feed
          ? encode(CAKE_SUBJECT, {
              source: Source.DbcGraduation,
              account: feed as never,
              feed_id: new Uint8Array(32),
              ...(a.marks?.[i] ?? {}),
            })
          : a.clock && feed
            ? encode(CAKE_SUBJECT, {
                source: Source.Clock,
                account: ZERO,
                feed_id: new Uint8Array(32),
                ...(a.marks?.[i] ?? {}),
              })
            : feed
              ? encode(CAKE_SUBJECT, {
                  source: Source.PythPrice,
                  account: ZERO,
                  feed_id: feedBytes(FEEDS[feed].id),
                  ...(a.marks?.[i] ?? {}),
                })
              : new Uint8Array(68);
    hash.update(stored);
  }
  return new Uint8Array(hash.digest());
}

/** The pot's question key: `sha256("pot", content_hash, currency)`. */
export const potKeyOf = (a: PotAsk, at: bigint) =>
  new Uint8Array(
    createHash("sha256")
      .update(new TextEncoder().encode("pot"))
      .update(potHashOf(a, at))
      .update(Uint8Array.of(a.usdc ? 1 : 0))
      .digest(),
  );
