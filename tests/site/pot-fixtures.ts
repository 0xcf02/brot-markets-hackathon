/**
 * Purpose: the decoded `Pot` and `Cake` the site's pot tests read (Sprint 50): the IDL's sample bytes under the accounts'
 *          tags, every field a page reads set, so a test names only what it changes. A pot of "which rises most of BTC, SOL
 *          and ETH" opened at `OPENS`, entries closing a week and a day after, Loaf rates, a US$425 prize, no sponsor.
 * Version: 0.1.0
 * Sprint:  50 (lane qw)
 */
import * as R from "@brot/sdk/read";

import { sampleBytes } from "../brot/idl";

export const UNIT = 1_000_000_000n;
export const OPENS = 1_800_000_000n;
export const CLOSES = OPENS + 518_400n;
export const DEADLINE = OPENS + 604_800n;

const feed = (symbol: string): Uint8Array => {
  const hex = R.MAINNET_FEEDS.find(([, s]) => s === symbol)![0];
  return Uint8Array.from(hex.match(/../g)!.map((b) => Number.parseInt(b, 16)));
};

/** A Cake of `format` over `symbols`, `answers` answers, with `bounds`, in the state given. */
export function cakeOf(o: {
  format?: R.Format;
  symbols?: string[];
  answers?: number;
  bounds?: bigint[];
  orderDesc?: boolean;
  state?: R.CakeState;
  winners?: number;
  flags?: number;
}): R.Cake {
  const bytes = sampleBytes("Cake");
  bytes.set([R.ACCOUNT_TAG.cake, R.LAYOUT_VERSION.cake], 0);
  const decoded = R.viewCake({ owner: R.PROGRAM_ID, data: bytes });
  const symbols = o.symbols ?? ["Crypto.BTC/USD", "Crypto.SOL/USD", "Crypto.ETH/USD"];
  return {
    ...decoded,
    records: decoded.records.map((r, i) => (i === 0 ? { ...r, exponent: -8 } : r)),
    format: o.format ?? R.Format.MultipleChoice,
    subjectCount: symbols.length,
    answerCount: o.answers ?? symbols.length,
    state: o.state ?? R.CakeState.Open,
    winners: o.winners ?? 0,
    infoAt: 0n,
    flags: o.flags ?? 0,
    subjects: decoded.subjects.map((s, i) => ({
      ...s,
      source: R.SubjectSource.PythPrice,
      feedId: symbols[i] ? feed(symbols[i]!) : s.feedId,
    })),
    content: {
      ...decoded.content,
      orderDesc: o.orderDesc ?? false,
      bounds: [...(o.bounds ?? []), ...Array(7).fill(0n)].slice(0, 7),
    },
  };
}

/** A Pot with `money` per answer (early, full weight), in the status and currency given. */
export function potOf(o: {
  money: bigint[];
  status?: R.Status;
  currency?: R.Currency;
  fields?: Partial<R.Pot>;
}): R.Pot {
  const bytes = sampleBytes("Pot");
  bytes.set([R.ACCOUNT_TAG.pot, R.LAYOUT_VERSION.pot], 0);
  const decoded = R.decodePot({ owner: R.PROGRAM_ID, data: bytes });
  const eight = (f: (i: number) => bigint) => Array.from({ length: 8 }, (_, i) => f(i));
  return {
    ...decoded,
    status: o.status ?? R.Status.Open,
    currency: o.currency ?? R.Currency.Sol,
    voidReason: R.VoidReason.None,
    finalAt: 0n,
    answerCount: o.money.length,
    opensAt: OPENS,
    entriesCloseAt: CLOSES,
    deadlineAt: DEADLINE,
    prizeLamports: 425n * UNIT,
    openingFee: 75n * UNIT,
    creatorPrizeLamports: 0n,
    creatorPrizeBrot: 0n,
    sponsors: decoded.sponsors.map((s) => ({ ...s, amount: 0n, brotPart: 0n })),
    feeBps: 1_000,
    feeCapBps: 500,
    creatorShareBps: 100,
    oneSidedFeeBps: 100,
    winners: 0,
    books: {
      pool: eight((i) => o.money[i] ?? 0n),
      late: eight(() => 0n),
      turbo: eight(() => 0n),
      lateTurbo: eight(() => 0n),
      voucher: eight(() => 0n),
      lateVoucher: eight(() => 0n),
      weighted: eight(() => 0n),
      weightedTurbo: eight(() => 0n),
    },
    ...o.fields,
  };
}

/** The chain's clock at `unixTimestamp`. */
export const at = (unixTimestamp: bigint): R.ChainTime => ({ slot: 1n, epoch: 700n, unixTimestamp });
