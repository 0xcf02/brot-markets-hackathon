/**
 * Purpose: what a pot's route adds for the typed guess, F7 (QUESTION-FORMATS-SPEC 1.0.5 sections 6.7 and 9; Sprint 52, lane qs; the shape is
 *          api/pot-shapes-guess.ts's `PotGuessView`), pure, from the folded opening (pot-fold.ts) and the verified ask (pot-content.ts): the
 *          grid, the Cake's measured value and the radius claimed when it resolved (`CakeResolved`), the radius each counting pass tried
 *          (`PotTallied.pass` and `.radius`), the pass count, each wallet's guess as its first join carries it (public on-chain data) and, only
 *          once `pot_finalize` took a DECIDED snapshot, the confirmed radius (the last pass's: the program finalizes a guess pot only on a
 *          confirmed radius, and a backstop `Refund` has none), the winners (inside it) and each guess's distance and place. Nothing here
 *          decides: the radius is the program's, read from its own events; the money is the pot's `result`. Everything is `null` before
 *          `CakeResolved`; a void or a refund has no radius.
 * Version: 0.1.0
 * Sprint:  52 (lane qs)
 */
import { CakeState, PotSettleMode, VoidReason, type PotAsk } from "@brot/sdk/read";

import type { GuessRow, GuessState, PotGuessView } from "./api/pot-shapes-guess";
import type { Facts } from "./pot-fold";
import { lastOf, recordsOf, text, valuesOf } from "./pot-view-kit";

const abs = (n: bigint) => (n < 0n ? -n : n);

/** The pass list: each pass once, in order, with the radius it tried. */
function passesOf(f: Facts): PotGuessView["passes"] {
  const seen = new Map<number, string>();
  for (const t of f.guessTallies) seen.set(t.pass, text(t.radius)); // every tally of a pass carries the pass's one radius
  return [...seen].sort(([a], [b]) => a - b).map(([pass, radius]) => ({ pass, radius }));
}

export function guessView(f: Facts, ask: PotAsk): PotGuessView {
  const [min, max, step] = valuesOf(ask);
  const points = step! > 0n && max! > min! ? (max! - min!) / step! + 1n : 0n;
  const resolved = f.resolved?.data ?? null;
  const decided = resolved !== null && resolved.state === CakeState.Resolved;
  const measured = decided ? resolved.measured : null;
  const passes = passesOf(f);
  // Finalized as a decided pot: the program takes the snapshot only on a confirmed radius, the last pass's.
  const mode = f.finalized?.settleMode;
  const confirmed =
    decided && f.finalized !== null && f.voided === VoidReason.None && mode !== PotSettleMode.Refund
      ? (f.guessTallies.at(-1)?.radius ?? null)
      : null;
  const bakers = new Map<string, { guess: bigint; amount: bigint; at: bigint }>();
  for (const j of f.guessJoins) {
    const own = bakers.get(j.baker);
    if (own) own.amount += j.amount;
    else bakers.set(j.baker, { guess: j.guess, amount: j.amount, at: j.joinedAt });
  }
  const guesses = [...bakers].map(([baker, g]): GuessRow => {
    const distance = measured === null ? null : abs(g.guess - measured);
    return {
      ...{ baker, guess: text(g.guess), amount: text(g.amount), joined_at: text(g.at) },
      distance: distance === null ? null : text(distance),
      within: distance === null || confirmed === null ? null : distance <= confirmed,
    };
  });
  const state: GuessState =
    resolved === null
      ? "open"
      : !decided || f.voided !== VoidReason.None || mode === PotSettleMode.Refund
        ? "refunded"
        : f.finalized !== null
          ? "confirmed"
          : "counting";
  return {
    ...{ kind: "guess", grid: { min: text(min!), max: text(max!), step: text(step!), points: text(points) } },
    exponent: lastOf(recordsOf(f), [1], 0)?.d.exponents[0] ?? null,
    ...{ final: decided, measured: measured === null ? null : text(measured) },
    claimed_radius: decided ? text(resolved.radius) : null,
    ...{ passes, pass_count: passes.length, state },
    confirmed_radius: confirmed === null ? null : text(confirmed),
    winners: confirmed === null ? null : guesses.filter((g) => g.within === true).length,
    guesses,
  };
}
