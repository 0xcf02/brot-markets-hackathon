/**
 * Purpose: the frame of a campaign page that has an event theme (event-theme.ts): the block whose
 *          `data-event-theme` switches the page's colours (styles/ui/event-islanddao.css), the event's ribbon, the
 *          partner's wordmark and Baked in the event's outfit above the page, the hem of palms below it, and Baked's
 *          outfit for as long as the page is on screen (lib/mascot/outfit.ts). The page inside is the usual one.
 * Version: 0.1.0 (2026-11-10: IslandDAO V5's final day)
 * Sprint:  the IslandDAO check-in mirror (2026-11-09)
 */
"use client";

import { useEffect, type CSSProperties, type ReactNode } from "react";

import { asset } from "@/lib/base-path";
import { setMascotOutfit } from "@/lib/mascot/outfit";
import type { EventTheme } from "./event-theme";

/** IslandDAO's palm, small, beside the ribbon's words. */
function Palm() {
  return (
    <svg width="14" height="14" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
      <path d="M11 23c0-6 0-11 2-16l2 1c-2 5-2 9-2 15z" />
      <path d="M13 7C10 3 5 3 2 6c4-1 7 0 10 2zm0 0c1-4 5-6 9-5-3 1-6 3-8 6zm0 0c4 0 7 3 8 7-2-3-5-5-9-5z" />
    </svg>
  );
}

export function EventIsland({ theme, children }: { theme: EventTheme; children: ReactNode }) {
  useEffect(() => {
    setMascotOutfit(theme.outfit);
    return () => setMascotOutfit(null);
  }, [theme.outfit]);
  const hem = { "--ev-hem": `url(${asset("/img/islanddao/palm-hem.svg")})` } as CSSProperties;
  return (
    <div className="ev-island" data-event-theme={theme.key}>
      <div className="ev-hero">
        <span className="ev-ribbon">
          <Palm />
          {theme.ribbon}
        </span>
        <div className="ev-mark">
          {/* eslint-disable-next-line @next/next/no-img-element -- the partner's wordmark, already sized */}
          <img
            className="ev-logo"
            src={asset(theme.logo.src as `/${string}`)}
            alt={theme.logo.alt}
            width={theme.logo.width}
            height={theme.logo.height}
          />
          {/* eslint-disable-next-line @next/next/no-img-element -- Baked's sprite, already sized */}
          <img
            className="ev-baked"
            src={asset(`/mascot/${theme.outfit}/approve.png`)}
            alt=""
            width={440}
            height={280}
          />
        </div>
      </div>
      {children}
      <div className="ev-hem" style={hem} aria-hidden="true" />
    </div>
  );
}
