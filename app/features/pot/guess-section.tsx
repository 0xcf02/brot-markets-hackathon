/**
 * Purpose: a typed guess's section of the pot's page, in place of the answers (QUESTION-FORMATS-SPEC 1.0.6 sections 6.7 and 14; Sprint 52): what may
 *          be typed on the grid, that guesses are public on-chain, that where the value lands decides what a guess pays (no figure,
 *          never a floor), the standing, the wallet's own guess, the picture of where the guesses lie (when the read API serves them),
 *          the measured value, the radius and the winners in plain words, and the 30-day backstop. The words are ./guess-copy.ts's, every
 *          one [PROP]; drawn only for a pot whose format is on (./gate.ts). The model (./guess-model.ts) decides every line.
 * Version: 0.3.0 (Sprint 53 fix round: no pays line or count for an unpaid pot, the count only after a split; 0.2.0 a one-sided pot's own line; 0.1.0)
 * Sprint:  52 (lane qw); 53
 */
import { GUESS } from "./guess-copy";
import type { GuessPage } from "./guess-model";
import { GuessStrip } from "./guess-strip";
import type { GuessRead } from "./use-guess-view";

const said = (s: readonly [string, string]) => (
  <>
    {s[0]} <span className="text-muted">{s[1]}</span>
  </>
);

export function GuessSection({ page, read }: { page: GuessPage; read: GuessRead | null }) {
  const view = page.view;
  return (
    <section className="panel grid gap-2" aria-label="Guesses" data-testid="guess-section">
      <p className="text-sm">{said(page.gridLine)}</p>
      <p className="text-sm" data-testid="guess-public">
        {said(page.publicNote)}
      </p>
      {page.unpaid ? null : <p className="text-sm text-muted">{said(page.paysLine)}</p>}
      <p className="text-sm text-muted">{page.standing}</p>
      {page.mine ? (
        <p className="text-sm" data-testid="guess-mine">
          {said(GUESS.oneEach(page.mine.text, page.mine.money))}
        </p>
      ) : null}
      {read ? (
        <GuessStrip
          grid={page.grid}
          guesses={read.guesses}
          total={read.guessCount}
          mine={page.mine?.guess ?? null}
          measured={page.measured}
          radius={page.radius}
        />
      ) : null}
      {page.measuredLine ? <p className="text-sm font-semibold">{page.measuredLine}</p> : null}
      {page.radiusLine ? <p className="text-sm">{said(page.radiusLine)}</p> : null}
      {page.oneSided ? (
        <p className="text-sm" data-testid="guess-one-sided">
          {page.oneSided}
        </p>
      ) : null}
      {read?.winners !== null && read?.winners !== undefined && view?.confirmed && page.shared ? (
        <p className="text-sm">{GUESS.winners(read.winners)}</p>
      ) : null}
      {page.backstopLine ? <p className="text-sm text-muted">{page.backstopLine}</p> : null}
    </section>
  );
}
