/**
 * Purpose: the review step of a pot join, drawn from what was prepared (split from ./pot-join-panel.tsx in Sprint 53): the answer by its
 *          own text, or for a typed guess the guess READ BACK from the signed bytes (never the typed text) with the note that it is public
 *          and permanent, the lines the wallet will show, and "Sign in wallet" for exactly that message. A guess panel whose bytes name no
 *          readable guess offers nothing to sign: one failure notice and a way back (Sprint 53, red team L7b).
 * Version: 0.1.0
 * Sprint:  53 (lane qw)
 */
import { Button } from "@/components/ui/button";
import { Notice } from "@/components/ui/notice";
import { POT_COPY } from "./copy";
import { POT_FAILED, saidText } from "./copy-open";
import { GUESS } from "./guess-copy";
import type { JoinFlow } from "./join-flow";

type Guess = { mine: { guess: bigint; text: string } | null; show: (value: bigint) => string };

export function PotJoinReview(props: {
  shown: Extract<JoinFlow, { step: "review" }>;
  guess: Guess | undefined;
  /** The review's line for an answer pot ("Your answer: ..."); a guess pot says its guess instead. */
  answerName: string;
  onSign: () => void;
  onBack: () => void;
}) {
  const { shown, guess } = props;
  const J = POT_COPY.join_;
  const guessRead = shown.ready.guess ?? null;
  if (guess !== undefined && guessRead === null)
    return (
      <div className="grid gap-2" data-testid="pot-review-unreadable">
        <Notice tone="warn">{saidText(POT_FAILED.prepared)}</Notice>
        <Button variant="secondary" onClick={props.onBack}>
          {J.back}
        </Button>
      </div>
    );
  return (
    <div className="grid gap-2" data-testid="pot-review">
      <p className="text-sm font-semibold">
        {guess && guessRead !== null ? `${GUESS.label}: ${guess.show(guessRead)}` : props.answerName}
      </p>
      {guess && !guess.mine ? (
        <p className="text-sm text-muted" data-testid="guess-review-note">
          {GUESS.reviewNote[0]} {GUESS.reviewNote[1]}
        </p>
      ) : null}
      <p className="text-sm">{J.lead}</p>
      <ul className="grid gap-1 text-sm">
        {shown.ready.summary.lines.map((line) => (
          <li key={line}>{line}</li>
        ))}
      </ul>
      <div className="flex gap-2">
        <Button onClick={props.onSign}>{J.sign}</Button>
        <Button variant="secondary" onClick={props.onBack}>
          {J.back}
        </Button>
      </div>
    </div>
  );
}
