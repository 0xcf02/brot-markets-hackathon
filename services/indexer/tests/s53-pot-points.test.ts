/**
 * Purpose: a typed guess's ranking point (Sprint 53, lane qs; Sprint 52's delta red team M4): in a guess pot every entry is on answer 0 and the program writes
 *          `winners = 1`, so the point goes only to a wallet whose own guess (its first join's) is within the confirmed radius (the last counting pass's
 *          `PotTallied.radius`) of the value the Cake measured (`CakeResolved.measured`), not to every wallet that entered. A pass 0 tally (a refund's rent
 *          tally) is no pass; a refunded pot scores nothing; a pot with no counting pass is no guess pot and keeps the answers' rule; an opener who can move
 *          its question is left out as before. Pure, on events; the same function feeds the `points` table and the read API's leaderboard.
 * Version: 0.1.0
 * Sprint:  53 (lane qs)
 */
import { describe, expect, test } from "bun:test";
import { CakeState, Format, Origin, PotSettleMode, type DecodedEvent } from "@brot/sdk/read";

import { potPointsRows } from "../src/pot-points";

const [POT, OPENER] = ["PotAddr", "Opener"];
const E8 = 100_000_000n;
const wallets = ["A", "B", "C", "D", "E"];
const guesses = [140n, 150n, 155n, 190n, 100n].map((g) => g * E8);
let n = 0;
const ev = (name: string, data: Record<string, unknown>) =>
  ({ name, data, key: { signature: `s${n++}`, ixIndex: 0, innerIndex: -1 }, slot: BigInt(n), blockTime: null }) as unknown as DecodedEvent;

/** A counting tally of the pot's five entries: `seq` rises with each, the pass's one tally completes its entries (`entriesTallied` 5). */
const tally = (pass: number, radius: bigint) => ev("PotTallied", { pot: POT, pass, radius, seq: BigInt(n), entriesTallied: 5, countTotal: 10, countWithin: 1, countInside: 0 }); // Sprint 54 (delta L2): a confirming pass's own counts
function life(o: { radius?: bigint | null; mode?: PotSettleMode; measured?: bigint; extra?: DecodedEvent[]; format?: Format } = {}) {
  const events = [ev("PotOpened", { pot: POT, opener: OPENER, origin: Origin.Paid, format: o.format ?? Format.Guess })];
  for (const [i, wallet] of wallets.entries())
    events.push(ev("PotJoined", { pot: POT, baker: wallet, answer: 0, amount: 1n, guess: guesses[i]! }));
  events.push(ev("CakeResolved", { owner: POT, state: CakeState.Resolved, measured: o.measured ?? 150n * E8, radius: 40n * E8 }));
  events.push(ev("PotTallied", { pot: POT, pass: 0, radius: 99n * E8, seq: 99n, entriesTallied: 5 })); // a rent tally: no pass
  if (o.radius !== null) {
    events.push(tally(1, 40n * E8));
    events.push(tally(2, o.radius ?? 5n * E8)); // the last counting pass's radius is the confirmed one
  }
  events.push(ev("PotFinalized", { pot: POT, settleMode: o.mode ?? PotSettleMode.Split, winners: 1 }), ...(o.extra ?? []));
  return events;
}
const points = (events: DecodedEvent[]) => wallets.map((w) => potPointsRows(events).find((r) => r.wallet === w));

describe("a guess pot's ranking point goes to the guesses inside the confirmed radius", () => {
  test("measure 150, radius 5: the guesses 150 and 155 score, the three outside do not, all five entered and were decided", () => {
    const rows = points(life());
    expect(rows.map((r) => r?.points)).toEqual([0, 1, 1, 0, 0]);
    expect(rows.map((r) => [r?.entered, r?.decided])).toEqual(Array(5).fill([1, 1]));
  });

  test("the boundary is inside: a radius of 10 takes 140 as well; a radius of 0 takes only the exact guess", () => {
    expect(points(life({ radius: 10n * E8 })).map((r) => r?.points)).toEqual([1, 1, 1, 0, 0]);
    expect(points(life({ radius: 0n })).map((r) => r?.points)).toEqual([0, 1, 0, 0, 0]);
  });

  test("a refunded pot scores nothing and is no decision; a GUESS pot with no counting pass in the store scores nobody (it scored every wallet)", () => {
    expect(points(life({ mode: PotSettleMode.Refund, radius: null })).map((r) => [r?.points, r?.decided])).toEqual(Array(5).fill([0, 0]));
    // The opening says it is a guess; no counting pass is stored (the tallies skipped or parked: an indexer older than the event): no radius, no point.
    expect(points(life({ radius: null })).map((r) => [r?.points, r?.entered, r?.decided])).toEqual(Array(5).fill([0, 1, 1]));
    // A pass that is not whole (a tally of the pass missing) is no confirmed radius either.
    const short = life();
    short.splice(short.findIndex((e) => e.name === "PotTallied" && (e.data as { pass: number }).pass === 2), 1, ev("PotTallied", { pot: POT, pass: 2, radius: 5n * E8, seq: BigInt(n), entriesTallied: 4 }));
    expect(points(short).map((r) => r?.points)).toEqual([0, 0, 0, 0, 0]);
  });

  test("L2 (Sprint 54): the confirming pass absent from the store and the pass before it whole and FAILED: its claim scores nobody (the program paid 150 and 155)", () => {
    const events = life();
    const failed = ev("PotTallied", { pot: POT, pass: 1, radius: 40n * E8, seq: BigInt(n), entriesTallied: 5, countTotal: 10, countWithin: 0, countInside: 0 });
    const pass = (e: DecodedEvent) => e.name === "PotTallied" && (e.data as { pass: number }).pass;
    const without = events.filter((e) => pass(e) !== 1 && pass(e) !== 2);
    without.splice(without.findIndex((e) => e.name === "PotFinalized"), 0, failed);
    expect(points(without).map((r) => [r?.points, r?.decided])).toEqual(Array(5).fill([0, 1])); // before the fix: [1, 1, 1, 1, 0]-shaped points for the failed claim's 40
    // and with the confirming pass present the same pot scores the two guesses inside its radius
    const whole = [...without];
    whole.splice(whole.findIndex((e) => e.name === "PotFinalized"), 0, tally(2, 5n * E8));
    expect(points(whole).map((r) => r?.points)).toEqual([0, 1, 1, 0, 0]);
  });

  test("a pot that is not a guess keeps the answers' rule: the winners' mask decides", () => {
    expect(points(life({ radius: null, format: Format.MultipleChoice })).map((r) => r?.points)).toEqual([1, 1, 1, 1, 1]);
  });

  test("the first join's guess is the wallet's (the program keeps one guess a wallet)", () => {
    const again = ev("PotJoined", { pot: POT, baker: "D", answer: 0, amount: 1n, guess: 150n * E8 });
    const events = life();
    events.splice(7, 0, again); // after every first join: D's second join names a winning guess and changes nothing
    expect(points(events).map((r) => r?.points)).toEqual([0, 1, 1, 0, 0]);
  });
});
