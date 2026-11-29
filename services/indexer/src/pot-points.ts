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
 *          Since Sprint 53 (red team M4; the fix round: a pot the OPENING says is a guess, whether or not a pass was stored): in a typed guess's pot the point goes only to a wallet whose own guess is
 *          within the confirmed radius of the measured value (`CakeResolved.measured`, the last pass's confirmed radius: `guess-confirmed.ts`, the wallet's first
 *          `PotJoined.guess`), not to every wallet that entered: the program writes every answer a winner there, so the winners' mask told nothing.
 * Version: 0.4.0 (Sprint 53's fix round: a guess by its opening, the pass's last tally; 0.3.0, the guess pot's point by the wallet's own guess; 0.2.0, the fix round: A and B above, no point from events after a close; 0.1.0)
 * Sprint:  50 (lane qs: the pot); 53
 */
import { CakeState, Format, Origin, PotSettleMode, type DecodedEvent, type PointsRow } from "@brot/sdk/read";

import { confirmedOf } from "./guess-confirmed";

type Stake = { wallets: Map<string, Set<number>> };
/** A typed guess's facts (`isGuess`: the opening says so; `guess`: each wallet's first guess; `tallies`: its counting tallies; `measured`: the Cake's value, once resolved). */
type Tallies = Parameters<typeof confirmedOf>[0];
type Guess = { isGuess: boolean; guess: Map<string, bigint>; tallies: Tallies[number][]; measured: bigint | null };
type Opening = Stake & Guess & { opener: string; house: boolean; mode: PotSettleMode | null; winners: number; closed: boolean };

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
      const fresh = { wallets: new Map(), guess: new Map(), tallies: [], measured: null, isGuess: event.data.format === Format.Guess };
      open.set(`${event.data.pot}#${n}`, { ...fresh, opener, house, mode: null, winners: 0, closed: false });
    } else if (event.name === "CakeResolved" || event.name === "PotTallied") {
      // A typed guess's facts (Sprint 53, M4): the measured value, and the radius of the last counting pass (pass 0 is no pass).
      const pot = event.name === "CakeResolved" ? event.data.owner : event.data.pot;
      const o = open.get(`${pot}#${count.get(pot) ?? 0}`);
      if (!o || o.closed) continue;
      if (event.name === "CakeResolved") o.measured = event.data.state === CakeState.Resolved ? event.data.measured : null;
      else if (event.data.pass >= 1) o.tallies.push(event.data); // the confirmed radius is read from the pass's LAST tally, once it is whole (guess-confirmed.ts)
    } else if (event.name === "PotJoined" || event.name === "PotFinalized" || event.name === "PotClosed") {
      const o = open.get(`${event.data.pot}#${count.get(event.data.pot) ?? 0}`);
      if (!o || o.closed) continue;
      if (event.name === "PotClosed") o.closed = true;
      else if (event.name === "PotFinalized")
        Object.assign(o, { mode: event.data.settleMode, winners: event.data.winners });
      else if (event.data.amount > 0n) {
        if (!o.guess.has(event.data.baker)) o.guess.set(event.data.baker, event.data.guess); // one guess a wallet: its first join's
        (o.wallets.get(event.data.baker) ?? o.wallets.set(event.data.baker, new Set()).get(event.data.baker)!).add(
          event.data.answer,
        );
      }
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
      // A guess pot has one column and the program marks every answer a winner, so who is right is the wallet's own guess: inside the confirmed
      // radius of the measured value (the three the pot's route reads). A guess pot with no complete counting pass in the store (its tallies skipped,
      // parked or not yet seen) gives NO wallet the point (the fix round, red team L5: it gave every wallet one); a pot that is not a guess keeps the mask.
      const g = o.guess.get(wallet);
      const radius = o.isGuess ? confirmedOf(o.tallies, o.guess.size) : null;
      const right = o.isGuess
        ? radius !== null && o.measured !== null && g !== undefined && (g > o.measured ? g - o.measured : o.measured - g) <= radius
        : [...answers].every((a) => ((o.winners >> a) & 1) === 1);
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
