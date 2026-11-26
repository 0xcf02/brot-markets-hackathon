/**
 * Purpose: a wallet's own pot rows with the wallet nowhere in a URL (Sprint 51; the privacy review's option (a), approved
 *          2026-11-26): "My entries" and "My wins" used to ask the read API for `/wallets/<wallet>/pot-entries`, which put the
 *          wallet into a logged path. The rows are built here, in the browser, from what needs no wallet: the open and the closed
 *          pots' lists (the same answer for everyone), the wallet's `PotEntry` accounts read over RPC for the pots still on chain
 *          (open and settling), and, for a pot already settled, the wallet's own `PotEntrySettled` events from its transaction
 *          history, which is the only place that remains of an entry the settlement closed. A settled event belongs to the
 *          opening that closed first at or after its slot (an address can be asked again); with none it belongs to the pot still
 *          on chain only when it landed after that opening's entries closed, else it belongs to no opening on the page and is
 *          dropped, never put under another opening of the same address (fix round item 4). What a settled entry put in is what
 *          it was paid less what it netted. Pure: ./own-reads.ts reads the inputs.
 * Version: 0.2.0 (fix round: openings of one address never mixed; 0.1.0)
 * Sprint:  51 (lane qw)
 */
import type { DecodedEvent, PotEntry } from "@brot/sdk/read";
import type { PotSummary, PotWalletRow } from "@brot/sdk/schemas";

type Part = {
  answer: number;
  /** What the wallet put in on this answer; for a settled entry, what it was paid less what it netted. */
  amount: bigint;
  turbo: bigint;
  joins: number;
  paid: bigint | null;
  turboPaid: bigint | null;
  net: bigint | null;
  slot: bigint;
};

const SETTLED = "PotEntrySettled";

/** The wallet's settled entries in `events`, each with the slot it landed in. */
function settledParts(events: readonly DecodedEvent[]): { event: DecodedEvent; part: Part }[] {
  return events.flatMap((e) =>
    e.name === SETTLED
      ? [
          {
            event: e,
            part: {
              answer: e.data.answer,
              amount: e.data.paid + e.data.turboPaid - e.data.net,
              turbo: 0n,
              joins: 0,
              paid: e.data.paid,
              turboPaid: e.data.turboPaid,
              net: e.data.net,
              slot: e.slot,
            },
          },
        ]
      : [],
  );
}

/**
 * Whether a settled entry belongs to the opening still on chain: only when it landed after that opening's entries closed (a
 * settlement comes after the close, an older opening's settlements came before the address could be asked again). An event with
 * no block time cannot be placed, so it never goes under the opening on chain (never mixed, fix round item 4).
 */
export function belongsToLive(e: Pick<DecodedEvent, "blockTime">, live: Pick<PotSummary, "entries_close_at">): boolean {
  return e.blockTime !== null && e.blockTime >= BigInt(live.entries_close_at);
}

/** The opening that closed first at or after `slot`, among `closed`; `undefined` for none. */
export function closedOpeningOf(pot: string, slot: bigint, closed: readonly PotSummary[]): PotSummary | undefined {
  return closed
    .filter(
      (c) => c.pot === pot && c.closed_slot !== null && c.closed_slot !== undefined && BigInt(c.closed_slot) >= slot,
    )
    .sort((a, b) => (BigInt(a.closed_slot!) < BigInt(b.closed_slot!) ? -1 : 1))[0];
}

/**
 * The summary a settled entry belongs to: the opening that closed first at or after its slot, else the one on chain when the
 * entry is not older than it; with neither, none (the entry is dropped, never put under another opening of the address).
 */
function openingOf(e: DecodedEvent, open: ReadonlyMap<string, PotSummary>, closed: readonly PotSummary[]) {
  const pot = (e.data as { pot: string }).pot;
  const found = closedOpeningOf(pot, e.slot, closed);
  if (found) return found;
  const live = open.get(pot);
  return live && belongsToLive(e, live) ? live : null;
}

const text = (n: bigint) => n.toString();

/** One summary's row from the wallet's parts in it. */
function rowOf(s: PotSummary, parts: readonly Part[]): PotWalletRow {
  const byAnswer = [...parts].sort((a, b) => a.answer - b.answer || (a.slot < b.slot ? -1 : 1));
  const paidAny = byAnswer.filter((p) => p.paid !== null);
  const settled = byAnswer.length > 0 && byAnswer.every((p) => p.paid !== null);
  const slots = byAnswer.map((p) => p.slot).filter((x) => x > 0n);
  return {
    pot: s.pot,
    opening: s.opening,
    phase: s.phase,
    cancelled: s.cancelled,
    settle_mode: s.settle_mode ?? null,
    void_reason: s.void_reason ?? null,
    winners: s.winners ?? null,
    house_demo: s.house_demo ?? null,
    currency: s.currency,
    answers: byAnswer.map((p) => ({
      answer: p.answer,
      amount: text(p.amount),
      turbo: text(p.turbo),
      joins: p.joins,
      paid: p.paid === null ? null : text(p.paid),
      turbo_paid: p.turboPaid === null ? null : text(p.turboPaid),
      net: p.net === null ? null : text(p.net),
    })),
    put_in: text(byAnswer.reduce((sum, p) => sum + p.amount + p.turbo, 0n)),
    received: text(paidAny.reduce((sum, p) => sum + (p.paid ?? 0n) + (p.turboPaid ?? 0n), 0n)),
    net: settled ? text(byAnswer.reduce((sum, p) => sum + (p.net ?? 0n), 0n)) : null,
    settled,
    first_slot: text(slots.length ? slots.reduce((a, b) => (a < b ? a : b)) : 0n),
    last_slot: text(slots.length ? slots.reduce((a, b) => (a > b ? a : b)) : 0n),
    names: s.names ?? null,
    entries_close_at: s.entries_close_at,
    review_ends_at: s.review_ends_at ?? null,
  };
}

/**
 * The wallet's rows: one per opening it has an entry in. `entries` are its `PotEntry` accounts of the pots on chain, by pot;
 * `events` its `PotEntrySettled` events. Rows of a pot still unsettled come first, then the newest settled.
 */
export function ownPotRows(a: {
  open: readonly PotSummary[];
  closed: readonly PotSummary[];
  entries: ReadonlyMap<string, readonly PotEntry[]>;
  events: readonly DecodedEvent[];
}): PotWalletRow[] {
  const open = new Map(a.open.map((s) => [s.pot, s] as const));
  const parts = new Map<string, { summary: PotSummary; parts: Part[] }>();
  const put = (s: PotSummary, part: Part) => {
    const key = `${s.pot}:${s.opening}`;
    const held = parts.get(key) ?? { summary: s, parts: [] };
    held.parts.push(part);
    parts.set(key, held);
  };
  for (const [pot, held] of a.entries) {
    const s = open.get(pot);
    if (!s) continue;
    for (const e of held)
      put(s, {
        answer: e.answer,
        amount: e.amount,
        turbo: e.turbo,
        joins: e.joinCount,
        paid: null,
        turboPaid: null,
        net: null,
        slot: 0n,
      });
  }
  for (const { event, part } of settledParts(a.events)) {
    const s = openingOf(event, open, a.closed);
    if (s) put(s, part);
  }
  return [...parts.values()]
    .map((h) => rowOf(h.summary, h.parts))
    .sort((x, y) => Number(x.settled) - Number(y.settled) || (BigInt(x.last_slot) < BigInt(y.last_slot) ? 1 : -1));
}
