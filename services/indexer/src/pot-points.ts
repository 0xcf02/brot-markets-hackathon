/**
 * Purpose: the ranking point on a pot (QUESTION-FORMATS-SPEC 1.0.5 section 7.6, Q-17 [FD 2026-11-16]: "one point per
 *          question, only when every one of the wallet's entries is on a winning answer (a tied one included), so a hedge
 *          never scores"; Sprint 50, lane qs), pure, from the program's events and, for two facts they do not carry, a
 *          context the caller gives, so the indexer's `points` table and the read API's leaderboard, which both read
 *          events, give each wallet the same line when they give the same context. Per opening of a pot (`<pot>#<n>`,
 *          `PotOpened` counting): a wallet that entered it has `entered` 1; `decided` 1 once the snapshot says `Split`,
 *          `OneSided` or `NobodyRight` (a `Refund` is a void: nobody is right or wrong); and `points` 1 only on a `Split`
 *          whose winners hold every answer the wallet entered, its voucher-funded entries counted as its own, as a
 *          campaign's are. A one-sided pot scores nothing, as it does today (every entry came back), and a `NobodyRight`
 *          pot has no winner. Left out: a house demonstration, or a house pot the caller cannot tell is not one
 *          (`demo` null: "maybe", section 7.9) [ORCH 2026-11-25, A: another house pot scores as a paid one does]; and a
 *          point to a pot's opener only where its question can be moved by whoever opened it, as a campaign's creator is
 *          left out only where the creator can control the result (the founder's answer 3a, sdk read/points.ts
 *          `creatorCanControl`: every source but a Pyth price and the Clock) [ORCH 2026-11-25, B]; with no context the
 *          opener scores (as a campaign's does whose opening was never read) and a house pot is a maybe. Events after an
 *          opening's `PotClosed` belong to no opening that was read and score nothing. Late joins are not told apart: no
 *          format built so far locks a pot while entries are open (a join after the lock is refused), so none comes back
 *          late; the races of Sprint 51 will need `PotTallied` and the entry's address.
 * Version: 0.2.0 (the fix round: A and B above, no point from events after a close; 0.1.0)
 * Sprint:  50 (lane qs: the pot)
 */
import { Origin, PotSettleMode, type DecodedEvent, type PointsRow } from "@brot/sdk/read";

type Stake = { wallets: Map<string, Set<number>> };
type Opening = Stake & { opener: string; house: boolean; mode: PotSettleMode | null; winners: number; closed: boolean };

/** What the events do not carry: whether an opening is a house demonstration (null: maybe) and whether its opener can move it. */
export type PotContext = {
  demo?: (pot: string, opening: number) => boolean | null;
  openerControls?: (pot: string, opening: number) => boolean;
};

/** One row per wallet that entered a pot, in the SDK's shape (`points`, `entered`, `decided`); unsorted. */
export function potPointsRows(events: readonly DecodedEvent[], ctx: PotContext = {}): PointsRow[] {
  const count = new Map<string, number>();
  const open = new Map<string, Opening>();
  const rows = new Map<string, PointsRow>();
  const at = (wallet: string) =>
    rows.get(wallet) ?? rows.set(wallet, { wallet, points: 0, entered: 0, decided: 0 }).get(wallet)!;
  for (const event of events) {
    if (event.name === "PotOpened") {
      const n = (count.get(event.data.pot) ?? 0) + 1;
      count.set(event.data.pot, n);
      const house = event.data.origin === Origin.House;
      const opener = event.data.opener;
      open.set(`${event.data.pot}#${n}`, { wallets: new Map(), opener, house, mode: null, winners: 0, closed: false });
    } else if (event.name === "PotJoined" || event.name === "PotFinalized" || event.name === "PotClosed") {
      const o = open.get(`${event.data.pot}#${count.get(event.data.pot) ?? 0}`);
      if (!o || o.closed) continue;
      if (event.name === "PotClosed") o.closed = true;
      else if (event.name === "PotFinalized")
        Object.assign(o, { mode: event.data.settleMode, winners: event.data.winners });
      else if (event.data.amount > 0n)
        (o.wallets.get(event.data.baker) ?? o.wallets.set(event.data.baker, new Set()).get(event.data.baker)!).add(
          event.data.answer,
        );
    }
  }
  for (const [key, o] of open) {
    const [pot, n] = [key.slice(0, key.lastIndexOf("#")), Number(key.slice(key.lastIndexOf("#") + 1))];
    if ((ctx.demo?.(pot, n) ?? (o.house ? null : false)) !== false) continue;
    const controls = ctx.openerControls?.(pot, n) ?? false;
    for (const [wallet, answers] of o.wallets) {
      const row = at(wallet);
      row.entered += 1;
      if (o.mode === null || o.mode === PotSettleMode.Refund) continue;
      row.decided += 1;
      const right = [...answers].every((a) => ((o.winners >> a) & 1) === 1);
      if (o.mode === PotSettleMode.Split && right && !(controls && wallet === o.opener)) row.points += 1;
    }
  }
  return [...rows.values()];
}
/** The SDK's table and the pots' rows summed by wallet, highest points first, then by address (`pointsTable`'s order). */
export function withPotPoints(table: readonly PointsRow[], pots: readonly PointsRow[]): PointsRow[] {
  if (pots.length === 0) return [...table];
  const sum = new Map<string, PointsRow>();
  for (const r of [...table, ...pots]) {
    const row =
      sum.get(r.wallet) ?? sum.set(r.wallet, { wallet: r.wallet, points: 0, entered: 0, decided: 0 }).get(r.wallet)!;
    row.points += r.points;
    row.entered += r.entered;
    row.decided += r.decided;
  }
  return [...sum.values()].sort(
    (a, b) => b.points - a.points || (a.wallet < b.wallet ? -1 : a.wallet > b.wallet ? 1 : 0),
  );
}
