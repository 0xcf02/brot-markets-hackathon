/**
 * Purpose: the picture of a typed guess's guesses (QUESTION-FORMATS-SPEC 1.0.6 section 14; Sprint 52 [PROP how]): how many guesses there are and
 *          where they lie along the grid, as bars of one colour and one weight (every guess equal in prominence, no money and no wallet
 *          drawn), the visitor's own guess marked from the browser's own read (it is passed in; no request carries the wallet), and,
 *          once there is a result, the value and the winning band. Pure drawing from the numbers it is given; nothing is read here.
 * Version: 0.1.0
 * Sprint:  52 (lane qw)
 */
import { GUESS } from "./guess-copy";
import { guessBins, BINS } from "./guess-bins";
import { guessText, type GuessGridView } from "./guess-model";

const WIDTH = 600;
const HEIGHT = 72;

const xOf = (grid: GuessGridView, v: bigint): number => {
  const span = grid.max - grid.min;
  if (span <= 0n) return 0;
  const clamped = v < grid.min ? grid.min : v > grid.max ? grid.max : v;
  return (Number(((clamped - grid.min) * 10_000n) / span) / 10_000) * WIDTH;
};

export function GuessStrip(props: {
  grid: GuessGridView;
  guesses: readonly bigint[];
  /** How many guesses the pot holds (the route's `guess_count`), `null` when it does not say. */
  total?: number | null;
  mine: bigint | null;
  measured: bigint | null;
  radius: bigint | null;
}) {
  const { grid, measured, radius } = props;
  const bins = guessBins(grid, props.guesses);
  const tallest = Math.max(1, ...bins);
  const bar = WIDTH / BINS;
  const band =
    measured !== null && radius !== null
      ? { from: xOf(grid, measured > radius ? measured - radius : 0n), to: xOf(grid, measured + radius) }
      : null;
  // The picture draws the values the read API served (at most 2,000), which can be fewer than the pot's guesses: its label counts the
  // pot's guesses (`total`, the route's `guess_count`) and says how many of them are drawn when not all (Sprint 53, red team L11).
  const drawn = props.guesses.length;
  const total = Math.max(props.total ?? drawn, drawn);
  const label = GUESS.pictureLabel(
    total,
    drawn,
    guessText(grid.min, grid.exponent),
    guessText(grid.max, grid.exponent),
  );
  return (
    <figure className="grid gap-1" data-testid="guess-strip">
      <svg viewBox={`0 0 ${WIDTH} ${HEIGHT}`} role="img" aria-label={label} className="w-full">
        {band ? (
          <rect
            x={band.from}
            y={0}
            width={Math.max(2, band.to - band.from)}
            height={HEIGHT}
            fill="currentColor"
            opacity={0.12}
          />
        ) : null}
        {bins.map((n, i) =>
          n === 0 ? null : (
            <rect
              key={i}
              x={i * bar + 1}
              y={HEIGHT - (n / tallest) * (HEIGHT - 8)}
              width={bar - 2}
              height={(n / tallest) * (HEIGHT - 8)}
              fill="currentColor"
              opacity={0.55}
            />
          ),
        )}
        {measured !== null ? (
          <line
            x1={xOf(grid, measured)}
            x2={xOf(grid, measured)}
            y1={0}
            y2={HEIGHT}
            stroke="currentColor"
            strokeWidth={2}
          />
        ) : null}
        {props.mine !== null ? (
          <line
            x1={xOf(grid, props.mine)}
            x2={xOf(grid, props.mine)}
            y1={0}
            y2={HEIGHT}
            stroke="currentColor"
            strokeWidth={2}
            strokeDasharray="4 3"
          />
        ) : null}
      </svg>
      <figcaption className="text-xs text-muted">
        {label}
        {props.mine !== null ? ` · ${GUESS.yours}: ${guessText(props.mine, grid.exponent)} (dashed)` : ""}
        {measured !== null ? ` · ${GUESS.value}: ${guessText(measured, grid.exponent)} (solid)` : ""}
      </figcaption>
    </figure>
  );
}
