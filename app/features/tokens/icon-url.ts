/**
 * Purpose: where the site asks for a token's picture (Sprint 43 §7.2): the read API's `/api/v1/icons/<mint>`, served
 *          by Brot's icon service (services/icons), never the token creator's own URL, so a visitor's browser contacts
 *          no host the creator chose. On v5.brot.markets the API is the site's own origin, so `img-src 'self'` holds; a
 *          build whose API is another origin adds that one origin to `img-src` (next.config.ts). Pure.
 * Version: 0.1.0
 * Sprint:  43 (the token beside its ticker)
 */
import { API_BASE } from "@/lib/api-client";

const BASE58 = /^[1-9A-HJ-NP-Za-km-z]{32,44}$/;

/** The picture's URL for `mint`, or null for anything that is not a base58 address. */
export const tokenIconUrl = (mint: string, base: string = API_BASE): string | null =>
  BASE58.test(mint) ? `${base.replace(/\/+$/, "")}/api/v1/icons/${mint}` : null;
