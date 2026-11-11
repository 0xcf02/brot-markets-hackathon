/**
 * Purpose: what the page counts and what it still cannot see, said plainly so no partner reads a zero as a fact.
 *          Counted now: replies (the mailbox reader, people apart from out-of-offices), calls asked (the investor
 *          page's scheduling), and clicks named for what they are (link scanners included; Visited is only browsers
 *          that ran the page). Still blind: which Discord member is which lead, and the app's own visits. Then the
 *          machine's pulse: people who replied (automatic answers as an aside), when Listmonk, /welcome and the
 *          mailbox last sent an event (the mailbox's is its newest reply filed, so a quiet inbox ages it too), since
 *          when the collector counts, and how many addresses are suppressed, so a silent pipe shows as old, not as
 *          calm. The words are in copy.ts (SPOTS).
 * Version: 0.2.0 (2026-11-03: replies and calls counted, link scanners named, the mailbox's pulse)
 * Sprint:  Vitrine, the outreach dashboard (2026-11-02)
 */
import { Card } from "@/components/ui/card";
import { SPOTS, whole } from "./copy";
import type { Overview } from "./schemas";
import { When } from "./when";

function Spots({ title, rows }: { title: string; rows: readonly (readonly [string, string])[] }) {
  return (
    <div className="space-y-1.5">
      <p className="m-0 text-xs font-semibold text-dim">{title}</p>
      <ul className="m-0 list-none space-y-1.5 p-0 text-xs">
        {rows.map(([what, why]) => (
          <li key={what}>
            <span className="font-semibold">{what}</span> <span className="text-muted">— {why}.</span>
          </li>
        ))}
      </ul>
    </div>
  );
}

function Pulse({ label, iso }: { label: string; iso: string | null }) {
  return (
    <div>
      <dt className="text-dim">{label}</dt>
      <dd className="m-0">
        <When iso={iso} />
      </dd>
    </div>
  );
}

export function BlindSpots({ machine }: { machine: Overview["machine"] }) {
  return (
    <Card as="section" aria-labelledby="vitrine-blind" className="space-y-4 p-5" data-testid="vitrine-blind">
      <h2 id="vitrine-blind" className="panel-head">
        Blind spots and the machine
      </h2>
      <Spots title={SPOTS.countedTitle} rows={SPOTS.counted} />
      <Spots title={SPOTS.blindTitle} rows={SPOTS.blind} />
      <dl className="m-0 grid grid-cols-2 gap-3 border-t border-line pt-3 text-xs">
        <div className="col-span-2" data-testid="blind-replies">
          <dt className="text-dim">{SPOTS.replies}</dt>
          <dd className="m-0">
            <span className="font-display text-2xl font-bold">{whole(machine.replies.people)}</span>{" "}
            <span className="text-dim">{SPOTS.auto(machine.replies.auto)}</span>
          </dd>
        </div>
        <Pulse label={SPOTS.pulse.listmonk} iso={machine.lastListmonk} />
        <Pulse label={SPOTS.pulse.welcome} iso={machine.lastWelcome} />
        <Pulse label={SPOTS.pulse.mailbox} iso={machine.lastMailbox} />
        <Pulse label={SPOTS.pulse.since} iso={machine.collectorSince} />
        <div>
          <dt className="text-dim">{SPOTS.pulse.suppressed}</dt>
          <dd className="m-0">{whole(machine.suppressed)}</dd>
        </div>
      </dl>
    </Card>
  );
}
