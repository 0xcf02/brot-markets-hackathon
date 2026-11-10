/**
 * Purpose: the shop window's bell: the last things people (not scanners) did, newest first: a click, the deck's gate,
 *          a form, a Croissant asked for, a call asked for or booked, a person's reply (never an out-of-office), an
 *          unsubscribe. A lead is its code and category.
 * Version: 0.2.0 (2026-11-03: a call's step in words)
 * Sprint:  Vitrine, the outreach dashboard (2026-11-02)
 */
import { Card } from "@/components/ui/card";
import { eventOf } from "./copy";
import type { Overview } from "./schemas";
import { When } from "./when";

export function Feed({ feed }: { feed: Overview["feed"] }) {
  return (
    <Card as="section" aria-labelledby="vitrine-feed" className="space-y-3 p-5" data-testid="vitrine-feed">
      <h2 id="vitrine-feed" className="panel-head">
        Just now
      </h2>
      {feed.length === 0 ? (
        <p className="m-0 text-sm text-muted">Nothing yet.</p>
      ) : (
        <ol className="m-0 list-none space-y-2 p-0">
          {feed.map((e, i) => (
            <li key={`${e.at}-${i}`} className="text-xs">
              <span className="text-dim">
                <When iso={e.at} />
              </span>{" "}
              <code className="font-mono">{e.code ?? "someone"}</code>
              {e.category !== null ? <span className="text-dim"> (cat. {e.category})</span> : null}{" "}
              {eventOf(e.type, e.detail)}
            </li>
          ))}
        </ol>
      )}
    </Card>
  );
}
