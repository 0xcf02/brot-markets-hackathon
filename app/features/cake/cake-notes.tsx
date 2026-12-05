/**
 * Purpose: a kind 19 campaign's lines in its page's header (QUESTION-FORMATS-SPEC 1.0.3 sections 3.4, 6.3, 7.9 and 14):
 *          the measured period, "From the opening (date, time) to <date>", never "this week"; while entries are open,
 *          how much of it has passed (section 14's elapsed-time sentence); a stake pool question's epochs; the Cake
 *          that holds what it reads; a house demonstration's sentence; and the manipulable sentence when the Cake reads
 *          a source anyone with money can move (a donation to a stake pool's reserve, question 55). Nothing for any
 *          other kind.
 * Version: 0.1.0
 * Sprint:  47 (lane qw: the Cake and kind 19)
 */
import { Clock, Info, TriangleAlert } from "lucide-react";
import { ledgerSentenceOfRule, MANIPULABLE, usedSubjects, type Cake } from "@brot/sdk/read";

import { utc } from "@/features/campaign-page/format";
import { CAKE_COPY } from "./copy";
import { cakeEpochs, cakeFlags, elapsedLine, elapsedPercent } from "./view";

/** What Brot counts, by the rule the Cake's first subject names (the SDK's `ledgerSentenceOfRule`; proposals, hidden while R3 is off). */
const ledgerLine = (cake: Cake) => {
  const sentence = ledgerSentenceOfRule(usedSubjects(cake)[0]?.field ?? -1);
  return sentence === null ? null : { line: sentence.line.en, tip: sentence.tip.en };
};

const short = (a: string) => `${a.slice(0, 4)}…${a.slice(-4)}`;

export function CakeNotes(props: {
  cake: Cake | null;
  cakeAddress: string;
  open: boolean;
  chainNow: bigint;
  /** The chain's epoch: a pool question's elapsed share counts its epochs (the fix round's item 7). */
  chainEpoch?: bigint;
}) {
  const { cake } = props;
  if (!cake) return null;
  const flags = cakeFlags(cake);
  const { opensAt, deadlineAt } = cake.content;
  const epochs = cakeEpochs(cake);
  return (
    <div className="cp-cake mt-3 space-y-1 text-sm" data-testid="cake-notes">
      <p className="m-0" data-testid="cake-period">
        <Clock className="mr-1 inline size-3.5" aria-hidden="true" />
        {epochs ? CAKE_COPY.periodEpochs(epochs) : CAKE_COPY.period(utc(opensAt), utc(deadlineAt))}
      </p>
      {props.open ? (
        <p className="m-0 text-muted" data-testid="cake-elapsed">
          {elapsedLine(elapsedPercent(cake, props.chainNow, props.chainEpoch))}
        </p>
      ) : null}
      <p className="m-0 text-xs text-muted" data-testid="cake-line">
        {CAKE_COPY.cake(short(props.cakeAddress))}
      </p>
      {flags.demo ? (
        <div role="note" className="cp-creator mt-3" data-testid="cake-demo">
          <Info className="size-4" aria-hidden="true" />
          <p>
            <b>{CAKE_COPY.demo}</b>
          </p>
        </div>
      ) : null}
      {flags.ledger ? (
        <div role="note" className="cp-creator mt-3" data-testid="cake-ledger-count">
          <Info className="size-4" aria-hidden="true" />
          <p>
            <b>{ledgerLine(cake)?.line}</b>
            <br />
            {ledgerLine(cake)?.tip}
          </p>
        </div>
      ) : null}
      {flags.manipulable ? (
        <div role="note" className="cp-creator mt-3" data-testid="manipulable">
          <TriangleAlert className="size-4" aria-hidden="true" />
          <p>
            <b>{MANIPULABLE["anyone-with-money"].en}</b>
          </p>
        </div>
      ) : null}
    </div>
  );
}
