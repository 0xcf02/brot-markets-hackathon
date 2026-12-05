/**
 * Purpose: the two boxes beside the home page's carousel (the approved prototype's `.home-side`): "Closing soon" and
 *          "Answered recently" (which campaigns each lists: side-lists.ts; since 2026-11-14 the closed ones are
 *          answers too), each answer with where its payout is. Loading draws skeleton rows; nothing to show says so.
 * Version: 0.2.0 (2026-11-14: the closed campaigns answer too; the lists in side-lists.ts)
 * Sprint:  10 (campaign list), in the UI overhaul; outside the roadmap, 2026-11-14
 */
import type { ReactNode } from "react";

import { cardKey } from "@/features/campaigns/card-key";
import { CardRow } from "@/features/campaigns/card-row";
import type { Card } from "@/features/campaigns/model";
import { relative, soon } from "@/features/campaigns/when";
import { HOME } from "./copy";
import { answeredRecently, closingSoon } from "./side-lists";
import { kindAnswers } from "@/features/cake/view";

function Box({ id, title, loading, children }: { id: string; title: string; loading: boolean; children: ReactNode }) {
  return (
    <section className="home-box" aria-labelledby={id} aria-busy={loading || undefined}>
      <h2 id={id}>{title}</h2>
      <div className="home-rows">{children}</div>
    </section>
  );
}

const Skeleton = () => (
  <>
    {[0, 1, 2, 3].map((k) => (
      <div key={k} className="home-skel-row" aria-hidden="true">
        <span className="skel home-sk s" />
        <span>
          <span className="skel home-sk w9" />
          <span className="skel home-sk w4" />
        </span>
        <span className="skel home-sk big" />
      </div>
    ))}
  </>
);

function answer(card: Card, now: bigint): ReactNode {
  const names = card.cake?.names ?? kindAnswers(card.kind); // Sprint 49: kind 19 by its answers' names
  const result = card.outcome === "Yes" ? names.yes : card.outcome === "No" ? names.no : null;
  const tone = card.outcome === "Yes" ? "yes" : "no";
  const reading = card.chip === "in_review" || card.chip === "contested";
  const chip = result ? (
    <span className={`chip ${tone}`}>{reading ? `Read: ${result}` : result}</span>
  ) : (
    <span className="chip state state-void">Voided</span>
  );
  const where =
    card.chip === "in_review" && card.reviewEndsAt !== null
      ? `pays ${relative(card.reviewEndsAt, now)}`
      : card.chip === "contested"
        ? "payout paused"
        : card.chip === "void" || card.chip === "refunded" || !result
          ? "refunded"
          : "paid";
  return (
    <>
      {chip}
      <em className={card.chip === "in_review" ? "warn" : undefined}>{where}</em>
    </>
  );
}

export function HomeSide({ cards, now, loading }: { cards: readonly Card[]; now: bigint; loading: boolean }) {
  const open = closingSoon(cards, now);
  const done = answeredRecently(cards, now);
  return (
    <div className="home-side">
      <Box id="home-closing" title={HOME.closing} loading={loading}>
        {loading ? (
          <Skeleton />
        ) : open.length ? (
          open.map((c) => (
            <CardRow
              key={c.id}
              card={c}
              soon={soon(c.entriesCloseAt, now)}
              right={
                <>
                  <strong className="num">{c.yesShare === null ? "–" : `${Math.round(c.yesShare * 100)}%`}</strong>
                  <em className={soon(c.entriesCloseAt, now) ? "soon" : undefined}>
                    closes {relative(c.entriesCloseAt ?? now, now)}
                  </em>
                </>
              }
            />
          ))
        ) : (
          <p className="home-none">{HOME.nothingOpen}</p>
        )}
      </Box>
      <Box id="home-answered" title={HOME.answered} loading={loading}>
        {loading ? (
          <Skeleton />
        ) : done.length ? (
          done.map((c) => <CardRow key={cardKey(c)} card={c} right={answer(c, now)} />)
        ) : (
          <p className="home-none">{HOME.nothingAnswered}</p>
        )}
      </Box>
    </div>
  );
}
