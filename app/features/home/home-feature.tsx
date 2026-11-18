/**
 * Purpose: the home page's "Open now" carousel (the approved prototype's `.home-feature`, home-mosaic.js): the
 *          top-ranked listed campaigns that take entries, up to five, as a scroll-snap track with arrows, dots and a
 *          Pause button (no "1 of 5" since 0.1.1, Ronaldo, 2026-11-13; each dot still names its place for a screen
 *          reader). It moves by itself as use-carousel-motion.ts says (a phone too since 0.1.3; a touch rests it)
 *          and a swipe sets the current slide. A phone (use-phone.ts) gets the founder's "Market Mobile" slide
 *          (home-phone.tsx, 2026-11-14), one to a screen, with "Open now" and the arrows in each slide, so this head
 *          steps aside once there are slides; its track lends the slides its rows, so every slide's head is as tall
 *          as the tallest sentence and nothing jumps between slides. Baked perches above its middle, beside the
 *          subtitle's end, so the top line sits close.
 * Version: 0.1.3 (a phone's carousel moves, and its heads line up; 0.1.2, the phone's slide; 0.1.1, the position
 *          and its extra headroom gone; 0.1.0, the carousel)
 * Sprint:  10 (campaign list), in the UI overhaul; outside the roadmap, 2026-11-13, 14 and 16
 */
"use client";

import Link from "next/link";
import { useCallback, useRef, useState } from "react";
import { ArrowLeft, ArrowRight, Pause, Play, Plus, TrendingUp } from "lucide-react";

import type { Card } from "@/features/campaigns/model";
import type { Readings } from "@/features/campaigns/use-readings";
import { HOME } from "./copy";
import { HomeEmpty } from "./home-empty";
import { HomePhone } from "./home-phone";
import { HomeSlide } from "./home-slide";
import { useCarouselMotion } from "./use-carousel-motion";
import { usePhone } from "./use-phone";

type Props = {
  cards: readonly Card[];
  loading: boolean;
  now: bigint;
  readings: Readings;
};

export function HomeFeature({ cards, loading, now, readings }: Props) {
  const n = cards.length;
  const phone = usePhone();
  const track = useRef<HTMLDivElement>(null);
  const [at, setAt] = useState(0);
  const steering = useRef(0);
  const current = Math.min(at, Math.max(0, n - 1));

  const go = useCallback(
    (k: number) => {
      const el = track.current;
      if (!el || n === 0) return;
      const next = (k + n) % n;
      const slide = el.children[next] as HTMLElement | undefined;
      steering.current = performance.now() + 900; // the scroll this causes is ours, not a swipe
      el.scrollTo({ left: (slide?.offsetLeft ?? 0) - (el.children[0] as HTMLElement).offsetLeft, behavior: "smooth" });
      setAt(next);
    },
    [n],
  );

  const forward = useCallback(() => go(current + 1), [go, current]);
  const { root, auto, held, toggle, handlers } = useCarouselMotion(n, forward);

  const onScroll = () => {
    const el = track.current;
    if (!el || performance.now() < steering.current) return;
    const first = (el.children[0] as HTMLElement | undefined)?.offsetLeft ?? 0;
    let best = 0;
    [...el.children].forEach((child, k) => {
      const d = Math.abs((child as HTMLElement).offsetLeft - first - el.scrollLeft);
      const b = Math.abs((el.children[best] as HTMLElement).offsetLeft - first - el.scrollLeft);
      if (d < b) best = k;
    });
    if (best !== current) setAt(best);
  };

  return (
    <section
      ref={root}
      className="home-feature"
      aria-roledescription="carousel"
      aria-labelledby="home-open-now"
      aria-busy={loading || undefined}
      data-perch="home-feature"
      data-perch-x="0.5"
      data-perch-size="1"
      data-perch-say="Open now."
      {...handlers}
    >
      {phone && n > 0 && !loading ? (
        // Each phone slide says "Open now" and carries its own arrows; the heading stays for a screen reader.
        <h2 id="home-open-now" className="sr-only">
          {HOME.openNow}
        </h2>
      ) : (
      <div className="home-feature-head">
        <h2 id="home-open-now">
          <TrendingUp className="size-[15px]" aria-hidden="true" />
          {HOME.openNow}
        </h2>
        {n > 1 ? (
          <>
            <div className="home-pager">
              {auto ? (
                <button
                  type="button"
                  className="icon-btn home-play"
                  aria-label={held ? "Play the slides" : "Pause the slides"}
                  onClick={toggle}
                >
                  {held ? <Play className="size-3.5" aria-hidden="true" /> : <Pause className="size-3.5" aria-hidden="true" />}
                </button>
              ) : null}
              <button type="button" className="icon-btn" aria-label="Previous campaign" onClick={() => go(current - 1)}>
                <ArrowLeft className="size-[15px]" aria-hidden="true" />
              </button>
              <span className="home-dots">
                {cards.map((c, k) => (
                  <button
                    key={c.id}
                    type="button"
                    aria-label={`Campaign ${k + 1} of ${n}: ${c.asset ?? c.title}`}
                    aria-current={k === current}
                    onClick={() => go(k)}
                  />
                ))}
              </span>
              <button type="button" className="icon-btn" aria-label="Next campaign" onClick={() => go(current + 1)}>
                <ArrowRight className="size-[15px]" aria-hidden="true" />
              </button>
            </div>
          </>
        ) : null}
      </div>
      )}
      {loading ? (
        <div className="home-skel skel flex-1" aria-hidden="true" />
      ) : n ? (
        <div className={phone ? "home-track hp-track" : "home-track"} ref={track} onScroll={onScroll}>
          {cards.map((card, k) =>
            phone ? (
              <HomePhone
                key={card.id}
                card={card}
                index={k}
                total={n}
                active={k === current}
                now={now}
                reading={readings.get(card.id)}
                onGo={go}
              />
            ) : (
              <HomeSlide
                key={card.id}
                card={card}
                index={k}
                total={n}
                active={k === current}
                now={now}
                reading={readings.get(card.id)}
              />
            ),
          )}
        </div>
      ) : (
        <HomeEmpty
          text={HOME.noOpen}
          action={
            <Link className="btn" href="/open">
              <Plus className="size-[15px]" aria-hidden="true" />
              {HOME.open}
            </Link>
          }
        />
      )}
    </section>
  );
}
