/**
 * Purpose: the icon service's decisions for one mint (Sprint 43 §7.2, items 4 and 5): a hidden mint has no icon and its
 *          file goes; a fresh cached picture is served, a fresh failure is no icon; a stale picture is served at once
 *          while it is fetched again behind it; anything else is fetched now, once per mint however many requests wait
 *          on it, if the limits let it start (limits.ts), else no icon for now. A fetch reads the mint's uri on-chain
 *          (metadata.ts), then the picture (fetch-icon.ts), and records the outcome: the picture, or the failure's
 *          reason for a day. An RPC failure is not recorded, so the next request asks again; nor, since the security
 *          review (L2), an address that is not a mint yet, so asking for a mint before it exists cannot blank it for a
 *          day. `purgeHidden` forgets every hidden mint's file when the list is read again (M2), whether or not anyone
 *          asks for it. The counts by outcome are kept for the log line (main.ts): names only, never a mint or a URL.
 * Version: 0.2.0 (the security review: `not_mint` not kept, the hidden purged, the client's network; 0.1.0)
 * Sprint:  43 (the token beside its ticker)
 */
import type { Icon } from "./fetch-icon";
import { IconRefused } from "./guarded-get";
import type { Hidden } from "./hidden";
import type { Client, FetchKind, Limiter } from "./limits";
import type { ReadUri } from "./metadata";
import type { Store, Stored } from "./store";

/** What a request gets: the picture, or none, cached briefly (`short`) or not at all (`busy`: over a limit). */
export type Answer = { icon: Stored } | { none: "short" | "busy" };

export type IconsDeps = {
  store: Store;
  hidden: Hidden;
  limiter: Limiter;
  readUri: ReadUri;
  fetchIcon: (uri: string) => Promise<Icon>;
  /** Unix seconds. */
  now: () => number;
};

export type Icons = {
  serve(mint: string, client: Client | null): Promise<Answer>;
  /** Fetches `mint` when it has no fresh entry, as the prefetch does; true when a fetch ran. */
  warm(mint: string): Promise<boolean>;
  /** Forgets every hidden mint's row and file. */
  purgeHidden(): void;
  counts(): Readonly<Record<string, number>>;
};

/** Outcomes that are not recorded: the next request asks again. */
const UNRECORDED = new Set(["rpc", "not_mint"]);

export function createIcons(deps: IconsDeps): Icons {
  const inFlight = new Map<string, Promise<Stored | null>>();
  const counts: Record<string, number> = {};
  const count = (name: string) => (counts[name] = (counts[name] ?? 0) + 1);

  /** One fetch of `mint`, recorded; null when it failed. */
  async function fetchNow(mint: string): Promise<Stored | null> {
    try {
      const icon = await deps.fetchIcon(await deps.readUri(mint));
      count("ok");
      return deps.store.putOk(mint, icon.bytes, icon.type, deps.now());
    } catch (error) {
      const reason = error instanceof IconRefused ? error.reason : "internal";
      count(reason);
      if (!UNRECORDED.has(reason)) deps.store.putFail(mint, reason, deps.now());
      return null;
    }
  }

  /** Joins the fetch of `mint` under way, or starts one if the limits allow; `undefined` when they do not. */
  function fetchOnce(mint: string, kind: FetchKind, client: Client | null): Promise<Stored | null> | undefined {
    const running = inFlight.get(mint);
    if (running) return running;
    const release = deps.limiter.start(kind, client);
    if (release === null) {
      count(`limited_${kind}`);
      return undefined;
    }
    const run = fetchNow(mint).finally(() => {
      release();
      inFlight.delete(mint);
    });
    inFlight.set(mint, run);
    return run;
  }

  return {
    counts: () => ({ ...counts }),
    purgeHidden() {
      for (const mint of deps.hidden.current()) deps.store.forget(mint);
    },
    async serve(mint, client) {
      if (deps.hidden.current().has(mint)) {
        deps.store.forget(mint);
        return { none: "short" };
      }
      const entry = deps.store.get(mint);
      if (entry && deps.store.fresh(entry, deps.now())) {
        const icon = deps.store.read(entry);
        if (icon) return { icon };
        if (entry.outcome !== "ok") return { none: "short" };
      } else if (entry?.outcome === "ok") {
        const stale = deps.store.read(entry);
        if (stale) {
          fetchOnce(mint, "demand", client)?.catch(() => undefined);
          return { icon: stale };
        }
      }
      const run = fetchOnce(mint, "demand", client);
      if (run === undefined) return { none: "busy" };
      const icon = await run;
      return icon ? { icon } : { none: "short" };
    },
    async warm(mint) {
      if (deps.hidden.current().has(mint)) return false;
      const entry = deps.store.get(mint);
      if (entry && deps.store.fresh(entry, deps.now())) return false;
      const run = fetchOnce(mint, "prefetch", null);
      if (run === undefined) return false;
      await run;
      return true;
    },
  };
}
