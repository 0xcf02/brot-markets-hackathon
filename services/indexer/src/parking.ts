/**
 * Purpose: the ingest's parked signatures (Sprint 46, lane qs, the fix round; red team H2 and L3): one whose event is
 *          undecodable (a known event with an enum value no variant names) is a root: nothing of it is written, the
 *          campaigns it touches are frozen (db/skipped.ts keeps them so in the file), and it is read again on a back-off
 *          (1 minute, doubling to 6 hours [PROP]), never on every refresh. A later signature that touches a frozen
 *          campaign is parked behind it, read once, and read again only when its root decodes. Every other signature
 *          is ingested as before. In memory: a restart reads every parked signature once more (each is still pending,
 *          a root first, in the chain's order), which is how a release that knows the value takes them up. The
 *          undecodable event is alerted once, when its root is first parked.
 * Version: 0.1.0
 * Sprint:  46 (the question expansion's services, lane qs)
 */
import { accountKeysOf, type RpcTransaction } from "@brot/sdk/read";

/** [PROP] A root's re-reads: a minute, doubling to six hours. */
export const PARK_FIRST_MS = 60_000;
export const PARK_MAX_MS = 6 * 3_600_000;

export type Parking = {
  /** Whether `signature` waits: a root before its next re-read, or a signature behind a frozen campaign. */
  waits(signature: string): boolean;
  /** Whether a transaction touches a campaign a root froze. */
  touchesFrozen(tx: RpcTransaction): boolean;
  /** Parks a root with the campaigns it freezes; true the first time (the caller alerts then), false on a re-read. */
  root(signature: string, frozen: readonly string[]): boolean;
  isRoot(signature: string): boolean;
  /** Parks a signature behind the frozen campaigns. */
  behind(signature: string): void;
  /** A root decoded: its campaigns thaw, and every signature behind a root is read again. */
  release(signature: string): void;
  /** The frozen campaigns now, and the parked signatures' count. */
  frozen(): string[];
  count(): number;
};

export function createParking(now: () => number = Date.now): Parking {
  const roots = new Map<string, { campaigns: readonly string[]; delayMs: number; nextAt: number }>();
  const behind = new Set<string>();
  const frozenNow = () => new Set([...roots.values()].flatMap((r) => r.campaigns));
  return {
    waits: (signature) => behind.has(signature) || (roots.get(signature)?.nextAt ?? 0) > now(),
    touchesFrozen(tx) {
      const frozen = frozenNow();
      return frozen.size > 0 && accountKeysOf(tx).some((key) => frozen.has(key));
    },
    root(signature, frozen) {
      const known = roots.get(signature);
      const delayMs = known ? Math.min(PARK_MAX_MS, known.delayMs * 2) : PARK_FIRST_MS;
      roots.set(signature, { campaigns: frozen, delayMs, nextAt: now() + delayMs });
      return known === undefined;
    },
    isRoot: (signature) => roots.has(signature),
    behind: (signature) => void behind.add(signature),
    release(signature) {
      roots.delete(signature);
      behind.clear();
    },
    frozen: () => [...frozenNow()].sort(),
    count: () => roots.size + behind.size,
  };
}
