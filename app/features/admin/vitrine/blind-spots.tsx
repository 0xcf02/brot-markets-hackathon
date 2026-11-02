/**
 * Purpose: what the page cannot see yet, said plainly so no partner reads a zero as a fact: replies (the mailbox is
 *          not wired to the database), calls booked (waits on the scheduling link), which Discord member is which lead,
 *          and the app's own Umami. And the machine's pulse: when Listmonk and /welcome last sent an event, since when
 *          the collector counts, and how many addresses are suppressed, so a silent pipe shows as old, not as calm.
 * Version: 0.1.0
 * Sprint:  Vitrine, the outreach dashboard (2026-11-02)
 */
import { Card } from "@/components/ui/card";
import { whole } from "./copy";
import type { Overview } from "./schemas";
import { When } from "./when";

const SPOTS = [
  ["Replies", "the mailbox is not wired to the database yet, so replies are not counted"],
  ["Calls booked", "waits on the scheduling link"],
  ["Discord ↔ lead", "a verified member is not matched to a lead yet"],
  ["App visits", "Umami counts the site, not the app under /dev0x"],
] as const;

export function BlindSpots({ machine }: { machine: Overview["machine"] }) {
  return (
    <Card as="section" aria-labelledby="vitrine-blind" className="space-y-4 p-5" data-testid="vitrine-blind">
      <h2 id="vitrine-blind" className="panel-head">
        Blind spots and the machine
      </h2>
      <ul className="m-0 list-none space-y-1.5 p-0 text-xs">
        {SPOTS.map(([what, why]) => (
          <li key={what}>
            <span className="font-semibold">{what}</span> <span className="text-muted">— {why}.</span>
          </li>
        ))}
      </ul>
      <dl className="m-0 grid grid-cols-2 gap-3 border-t border-line pt-3 text-xs">
        <div>
          <dt className="text-dim">Last Listmonk event</dt>
          <dd className="m-0">
            <When iso={machine.lastListmonk} />
          </dd>
        </div>
        <div>
          <dt className="text-dim">Last /welcome event</dt>
          <dd className="m-0">
            <When iso={machine.lastWelcome} />
          </dd>
        </div>
        <div>
          <dt className="text-dim">Counting since</dt>
          <dd className="m-0">
            <When iso={machine.collectorSince} />
          </dd>
        </div>
        <div>
          <dt className="text-dim">Suppressed addresses</dt>
          <dd className="m-0">{whole(machine.suppressed)}</dd>
        </div>
      </dl>
    </Card>
  );
}
