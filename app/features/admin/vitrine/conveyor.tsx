/**
 * Purpose: the conveyor, the page's story in one row: ten loaves on a belt, from raw dough ("Sent") to a dark crust
 *          ("At the table"), each with how many leads reached that step and what share of its base kept going: the
 *          step before, except that "Visited" is measured against "Opened", since link scanners inflate "Clicked"
 *          (the service names each step's base, and the share says which when it is not the step before).
 *          The step that keeps the smallest share is marked "leaks most", in words and not by colour alone. The loaves
 *          are an inline SVG, so the page needs no image for them.
 * Version: 0.3.0 (2026-11-03: ten steps with Call asked, each kept share against its base; 0.2.0, 2026-11-03: Deck
 *          and Croissant in place of Asked)
 * Sprint:  Vitrine, the outreach dashboard (2026-11-02)
 */
import { Card } from "@/components/ui/card";
import { cx } from "@/components/ui/cx";
import { pct, share, STEP, whole } from "./copy";
import type { Overview } from "./schemas";

/** From dough to a dark crust, one shade per step (BRAND.md's orange sits at the fourth). */
const CRUST = [
  "#f4e6c8",
  "#efd6a2",
  "#e9c27c",
  "#eea546",
  "#d48f3f",
  "#c77f35",
  "#b36a28",
  "#a35d23",
  "#8c4b1d",
  "#7d4019",
] as const;

function Loaf({ bake }: { bake: number }) {
  const fill = CRUST[Math.min(bake, CRUST.length - 1)];
  return (
    <svg viewBox="0 0 64 40" className="h-10 w-16" aria-hidden="true">
      <path
        d="M4 34 C4 14 18 6 32 6 C46 6 60 14 60 34 Z"
        fill={fill}
        stroke="#10151c"
        strokeOpacity="0.35"
        strokeWidth="1.5"
      />
      <path
        d="M18 18 l6 -5 M30 16 l6 -5 M42 18 l6 -5"
        stroke="#10151c"
        strokeOpacity={bake > 3 ? 0.55 : 0.3}
        strokeWidth="2"
        strokeLinecap="round"
      />
      <rect x="2" y="34" width="60" height="4" rx="2" fill="#10151c" fillOpacity="0.18" />
    </svg>
  );
}

export function Conveyor({ conveyor }: { conveyor: Overview["conveyor"] }) {
  const { steps, warm, leakiest } = conveyor;
  return (
    <Card as="section" aria-labelledby="vitrine-conveyor" className="space-y-4 p-5" data-testid="vitrine-conveyor">
      <h2 id="vitrine-conveyor" className="panel-head">
        The conveyor
        <span className="hint">every lead since the first send · {whole(warm)} warm on the side</span>
      </h2>
      <ol className="m-0 grid list-none grid-cols-2 gap-3 p-0 sm:grid-cols-5 xl:grid-cols-10">
        {steps.map((s, i) => {
          const base = s.base === null ? undefined : steps.find((b) => b.step === s.base);
          const kept = base ? share(s.count, base.count) : null;
          const of = base && base !== steps[i - 1] ? `of ${STEP[base.step].label}` : "kept";
          const leak = s.step === leakiest;
          return (
            <li
              key={s.step}
              data-testid={`step-${s.step}`}
              className={cx(
                "relative flex min-w-0 flex-col items-center gap-1 rounded-sm border p-3 text-center",
                leak ? "border-error bg-danger-bg" : "border-line",
              )}
            >
              <Loaf bake={STEP[s.step].bake} />
              <p className="m-0 font-display text-2xl leading-none font-bold">{whole(s.count)}</p>
              <p className="m-0 text-[13px] font-semibold">{STEP[s.step].label}</p>
              <p className="m-0 text-[11px] text-dim">{STEP[s.step].note}</p>
              {kept !== null ? (
                <p className={cx("m-0 text-[11px] font-semibold", leak ? "text-error" : "text-muted")}>
                  {pct(kept)} {of}
                  {leak ? " · leaks most" : ""}
                </p>
              ) : null}
            </li>
          );
        })}
      </ol>
      <div
        aria-hidden="true"
        className="h-1.5 rounded-full bg-[repeating-linear-gradient(90deg,var(--color-line)_0_12px,transparent_12px_20px)]"
      />
    </Card>
  );
}
