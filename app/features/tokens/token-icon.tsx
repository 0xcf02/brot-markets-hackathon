/**
 * Purpose: a token's picture at 20 px (Sprint 43 §7.1): a neutral disc with the ticker's first letter, drawn in CSS,
 *          and the icon service's picture over it once it loads. No icon, or one the service refused, is the normal
 *          case, not an error: the picture's request answers 404 and the disc stays, with nothing said. The image is
 *          decorative (`alt=""`): the ticker and the mint beside it say what the token is.
 * Version: 0.1.0
 * Sprint:  43 (the token beside its ticker)
 */
"use client";

import { useState } from "react";

import { tokenIconUrl } from "./icon-url";

export function TokenIcon({ mint, ticker }: { mint: string; ticker: string | null }) {
  const [failed, setFailed] = useState<string | null>(null);
  const src = tokenIconUrl(mint);
  const letter = (ticker ?? "?").slice(0, 1).toUpperCase();
  return (
    <span className="token-icon" aria-hidden="true">
      <span className="token-icon-letter">{letter}</span>
      {src && failed !== mint ? (
        // eslint-disable-next-line @next/next/no-img-element -- a 20 px picture from our own API, never optimised
        <img src={src} alt="" width={20} height={20} loading="lazy" decoding="async" onError={() => setFailed(mint)} />
      ) : null}
    </span>
  );
}
