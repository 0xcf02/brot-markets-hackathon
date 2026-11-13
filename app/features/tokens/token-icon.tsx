/**
 * Purpose: a token's picture at 20 px (Sprint 43 §7.1): a neutral disc with the ticker's first letter, drawn in CSS,
 *          and a picture over it once it loads: the icon service's for a mint, our own file for a Pyth feed (`feed`:
 *          no mint, feed-icons.ts; never chosen by a token's own ticker, which its creator writes). No icon, or one
 *          the service refused, is the normal case, not an error: the picture's
 *          request answers 404 and the disc stays, with nothing said. The image is decorative (`alt=""`): the ticker
 *          and the mint beside it say what the token is.
 * Version: 0.2.0 (the feeds' own logos; 0.1.0, Sprint 43)
 * Sprint:  43 (the token beside its ticker); outside the roadmap, 2026-11-12
 */
"use client";

import { useState } from "react";

import { feedIconUrl } from "./feed-icons";
import { tokenIconUrl } from "./icon-url";

export function TokenIcon({ mint, ticker, feed = false }: { mint: string; ticker: string | null; feed?: boolean }) {
  const [failed, setFailed] = useState<string | null>(null);
  const src = feed ? feedIconUrl(ticker) : tokenIconUrl(mint);
  const letter = (ticker ?? "?").slice(0, 1).toUpperCase();
  return (
    <span className="token-icon" aria-hidden="true">
      <span className="token-icon-letter">{letter}</span>
      {src && failed !== src ? (
        // eslint-disable-next-line @next/next/no-img-element -- a 20 px picture from our own origin, never optimised
        <img src={src} alt="" width={20} height={20} loading="lazy" decoding="async" onError={() => setFailed(src)} />
      ) : null}
    </span>
  );
}
