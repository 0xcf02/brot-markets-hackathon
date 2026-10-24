/**
 * Purpose: the creator's figures today, this week, this month (UTC, by chain time) and all time, one block each, in
 *          "My campaigns": the entries into its campaigns, its 1% received, what opening cost, and the net (what came
 *          back to the wallet minus what opening cost). The entries of a period wait for the indexer; until it answers
 *          they read "—", and the all-time block still counts each pot read from the chain.
 * Version: 0.1.0
 * Sprint:  the creator's page (after Sprint 19's creation box)
 */
"use client";

import { MC } from "./copy";
import { netOf, signedSol, type Figures, type Grain } from "./periods";

type Block = Grain | "all";
const LINES = ["entries", "share", "paid", "net"] as const;
const valueOf = (line: (typeof LINES)[number], f: Figures): bigint => (line === "net" ? netOf(f) : f[line]);

export function PeriodBlocks(props: { current: Record<Grain, Figures>; all: Figures; entriesKnown: boolean }) {
  const blocks: [Block, Figures][] = [
    ["day", props.current.day],
    ["week", props.current.week],
    ["month", props.current.month],
    ["all", props.all],
  ];
  return (
    <div className="mc-periods">
      {blocks.map(([block, figures]) => (
        <section
          key={block}
          className="mc-period"
          aria-labelledby={`mc-period-${block}`}
          data-testid={`period-${block}`}
        >
          <h3 id={`mc-period-${block}`}>{MC.periods.blocks[block]}</h3>
          <dl>
            {LINES.map((line) => (
              <div key={line} className={line === "net" ? "net" : undefined}>
                <dt>{MC.periods.rows[line]}</dt>
                <dd className="num">
                  {line === "entries" && block !== "all" && !props.entriesKnown
                    ? "—"
                    : signedSol(valueOf(line, figures))}
                </dd>
              </div>
            ))}
          </dl>
        </section>
      ))}
    </div>
  );
}
