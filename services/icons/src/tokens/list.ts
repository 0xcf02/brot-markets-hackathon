/**
 * Purpose: the token list as the icon service keeps and serves it (Sprint 43 §7.4): built at start and again every
 *          `ICONS_TOKENS_MS` (an hour by default) from scan.ts's reads and build.ts's checks, the last good one kept in
 *          memory when a pass fails, and served whole as JSON with an ETag, so the browser filters it and what a
 *          creator types never leaves the browser. After each pass the openable tokens' icons are warmed, so the list
 *          does not spend the visitors' on-demand fetches. Logs counts and an error's name only.
 * Version: 0.1.0
 * Sprint:  43 (finding a token by its ticker)
 */
import { createHash } from "node:crypto";

import type { SolanaRpc } from "@brot/sdk/read";

import { buildList, floorOf, solPriceOf, usdcOf, worthReading, type TokenList } from "./build";
import { findPools, readContext, readPools } from "./scan";

export type Served = { body: string; etag: string; built: TokenList };
export type TokenLists = {
  /** The last list built, or null before the first pass succeeds. */
  current(): Served | null;
  /** One pass; resolves to the list built, or throws and keeps the last. */
  refresh(): Promise<TokenList>;
};

/** The pools read whole are those whose quote side reaches a tenth of the floor (a list, not every pool). */
export const READ_FRACTION = 10;

export function createTokenLists(o: {
  rpc: SolanaRpc;
  mainnet: boolean;
  now?: () => number;
  warm?: (mint: string) => Promise<unknown>;
}): TokenLists {
  let served: Served | null = null;
  const now = o.now ?? (() => Math.floor(Date.now() / 1_000));
  return {
    current: () => served,
    async refresh() {
      const ctx = await readContext(o.rpc);
      const found = await findPools(o.rpc, o.mainnet, usdcOf(ctx));
      const minUsd = Math.max(1, Math.floor(floorOf(ctx).floorUsd / READ_FRACTION));
      const reads = await readPools(o.rpc, worthReading(found, solPriceOf(ctx.solUsd), minUsd), o.mainnet);
      const built = buildList(reads, ctx, o.mainnet, now());
      const body = JSON.stringify(built);
      served = { body, etag: `"${createHash("sha256").update(body).digest("hex").slice(0, 32)}"`, built };
      if (o.warm) for (const t of built.tokens) if (t.openable) await o.warm(t.mint).catch(() => undefined);
      return built;
    },
  };
}
