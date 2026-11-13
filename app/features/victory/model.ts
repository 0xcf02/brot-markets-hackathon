/**
 * Purpose: the Victory Screen's rules (asked by Ronaldo on 2026-11-12; his answers of 2026-11-13): what a baker put
 *          into one campaign and what came back, both from the program's events, and whether that is a win. What went
 *          in counts every join's amount, a voucher's included [FD 2026-11-13], and the Turbo paid on top; what came
 *          back is `EntrySettled.amount + turbo_amount`, as My entries counts it. A win is strictly more back than in,
 *          so a refund never opens the screen and an entry on both sides that lost money gets none.
 * Version: 0.1.0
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

/** The sides the baker held, as the screen names them: "YES", "NO" or "YES and NO". */
export function sidesOf(w: Win): string {
  if (w.put.yes > 0n && w.put.no > 0n) return "YES and NO";
  return w.put.no > 0n ? "NO" : "YES";
}

type Join = Extract<DecodedEvent, { name: "EntryAdded" | "VoucherUsed" }>;
type Settled = Extract<DecodedEvent, { name: "EntrySettled" }>;

// By slot only: within one slot the order given is kept (the history's own, newest first), since an instruction's
// index orders events inside one transaction, never across transactions.
const newestFirst = (a: DecodedEvent, b: DecodedEvent) => (a.slot === b.slot ? 0 : a.slot > b.slot ? -1 : 1);

const isJoin = (e: DecodedEvent): e is Join => e.name === "EntryAdded" || e.name === "VoucherUsed";

/**
 * `baker`'s latest settled entry in `campaign`, from events newest first within a slot (as the history is read; slots
 * are sorted here): the newest `EntrySettled`, then the joins
 * older than it, up to the entry's first join or an older settlement (an earlier opening of the same address). Joins
 * newer than the settlement belong to a later opening that is not settled, and are left out. `complete` says the walk
 * reached that first join or older settlement, so the sums are whole; `win` is `null` with no settlement.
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
  let complete = false;
  const put = { yes: 0n, no: 0n, turbo: 0n, voucher: 0n };
  for (const event of mine) {
    if (event.name === "EntrySettled") {
      if (settled) {
        complete = true;
        break;
      }
      settled = event;
      continue;
    }
    if (!settled || !isJoin(event)) continue;
    if (event.data.side === Side.Yes) put.yes += event.data.amount;
    else put.no += event.data.amount;
    put.turbo += event.data.turboAmount;
    if (event.name === "VoucherUsed") put.voucher += event.data.amount;
    if (event.data.isFirst) {
      complete = true;
      break;
    }
  }
  if (!settled) return { win: null, complete: false };
  const win = { put, back: { amount: settled.data.amount, turbo: settled.data.turboAmount }, settledAt: settled.blockTime };
  return { win, complete };
}

export const winFrom = (events: readonly DecodedEvent[], campaign: string, baker: string): Win | null =>
  walkWin(events, campaign, baker).win;
