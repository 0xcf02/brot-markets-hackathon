/**
 * Purpose: the Victory Screen's rules (asked by Ronaldo on 2026-11-12; his answers of 2026-11-13): what a baker put
 *          into one campaign and what came back, both from the program's events, and whether that is a win. What went
 *          in counts every join's amount, a voucher's included [FD 2026-11-13], and the Turbo paid on top; what came
 *          back is `EntrySettled.amount + turbo_amount`, as My entries counts it. A win is strictly more back than in,
 *          so a refund never opens the screen and an entry on both sides that lost money gets none.
 *          A win read from the chain keeps its settlement's event key, which a shared link names (share-link.ts).
 * Version: 0.2.0 (the settlement's key; 0.1.1, the joins are whole when they add up to the entry's totals)
 * Sprint:  outside the roadmap (the Victory Screen, Brioche card #100)
 */
import { Side, type DecodedEvent } from "@brot/sdk/read";

export type Win = {
  /** What went in, by side (a voucher's part included), the Turbo on top, and the voucher's part alone. */
  put: { yes: bigint; no: bigint; turbo: bigint; voucher: bigint };
  /** `EntrySettled`: the pot's payout and the Turbo's. */
  back: { amount: bigint; turbo: bigint };
  /** When the settlement landed (seconds), when the node said. */
  settledAt: bigint | null;
  /** The settlement's event (its transaction and instruction), when read from the chain: what a shared link names. */
  key?: { signature: string; ix: number; inner: number };
};

export const enteredOf = (w: Win): bigint => w.put.yes + w.put.no + w.put.turbo;
export const receivedOf = (w: Win): bigint => w.back.amount + w.back.turbo;
export const isWin = (w: Win): boolean => enteredOf(w) > 0n && receivedOf(w) > enteredOf(w);
export const netOf = (w: Win): bigint => receivedOf(w) - enteredOf(w);

/** What came back over what went in: one decimal under 100× ("3.4×"), whole numbers above ("120×"), rounded down. */
export function multipleOf(w: Win): string {
  const entered = enteredOf(w);
  if (entered === 0n) return "–";
  const tenths = (receivedOf(w) * 10n) / entered;
  if (tenths >= 1000n) return `${(tenths / 10n).toLocaleString("en-US")}×`;
  return `${tenths / 10n}.${tenths % 10n}×`;
}

/**
 * A My entries row's win, from what it already summed (received.ts): its sides (a voucher's part included) and Turbo,
 * and what reached the baker. `null` unless settled and more came back than went in.
 */
export function winOfRow(
  sides: { yes: bigint; no: bigint; turbo?: bigint; voucher?: bigint },
  received: { asBaker: bigint; turbo: bigint; entrySettled: boolean },
): Win | null {
  if (!received.entrySettled) return null;
  const win: Win = {
    put: { yes: sides.yes, no: sides.no, turbo: sides.turbo ?? 0n, voucher: sides.voucher ?? 0n },
    back: { amount: received.asBaker - received.turbo, turbo: received.turbo },
    settledAt: null,
  };
  return isWin(win) ? win : null;
}

/** The sides the baker held, as the screen names them: "YES", "NO" or "YES and NO" (kind 19: its answers' names). */
export function sidesOf(w: Win, names: { yes: string; no: string } = { yes: "YES", no: "NO" }): string {
  if (w.put.yes > 0n && w.put.no > 0n) return `${names.yes} and ${names.no}`;
  return w.put.no > 0n ? names.no : names.yes;
}

type Join = Extract<DecodedEvent, { name: "EntryAdded" | "VoucherUsed" }>;
type Settled = Extract<DecodedEvent, { name: "EntrySettled" }>;

// By slot only: within one slot the order given is kept (the history's own, newest first), since an instruction's
// index orders events inside one transaction, never across transactions.
const newestFirst = (a: DecodedEvent, b: DecodedEvent) => (a.slot === b.slot ? 0 : a.slot > b.slot ? -1 : 1);

const isJoin = (e: DecodedEvent): e is Join => e.name === "EntryAdded" || e.name === "VoucherUsed";

/**
 * `baker`'s latest settled entry in `campaign`, from events newest first within a slot (as the history is read; slots
 * are sorted here): the newest `EntrySettled`, then the joins older than it, until their amounts add up to the entry's
 * totals, which every join reports as they stand after it (`entry_yes`, `entry_no`), or until an older settlement (an
 * earlier opening of the same address). Joins newer than the settlement belong to a later opening that is not
 * settled, and are left out. `complete` says the joins read add up to the newest one's totals, so the sums are whole;
 * `win` is `null` with no settlement. A join's `is_first` is no stop: it marks the campaign's first baker, and every
 * join of that wallet carries it.
 */
export function walkWin(
  events: readonly DecodedEvent[],
  campaign: string,
  baker: string,
): { win: Win | null; complete: boolean } {
  const mine = events
    .filter((e) => (e.data as { campaign?: string }).campaign === campaign)
    .filter((e) => (e.data as { baker?: string }).baker === baker)
    .sort(newestFirst);
  let settled: Settled | null = null;
  let whole: { yes: bigint; no: bigint } | null = null;
  let complete = false;
  const put = { yes: 0n, no: 0n, turbo: 0n, voucher: 0n };
  for (const event of mine) {
    if (event.name === "EntrySettled") {
      if (settled) break;
      settled = event;
      continue;
    }
    if (!settled || !isJoin(event)) continue;
    whole ??= { yes: event.data.entryYes, no: event.data.entryNo };
    if (event.data.side === Side.Yes) put.yes += event.data.amount;
    else put.no += event.data.amount;
    put.turbo += event.data.turboAmount;
    if (event.name === "VoucherUsed") put.voucher += event.data.amount;
    if (put.yes === whole.yes && put.no === whole.no) {
      complete = true;
      break;
    }
  }
  if (!settled) return { win: null, complete: false };
  const win: Win = {
    put,
    back: { amount: settled.data.amount, turbo: settled.data.turboAmount },
    settledAt: settled.blockTime,
    key: { signature: settled.key.signature, ix: settled.key.ixIndex, inner: settled.key.innerIndex },
  };
  return { win, complete };
}

export const winFrom = (events: readonly DecodedEvent[], campaign: string, baker: string): Win | null =>
  walkWin(events, campaign, baker).win;
