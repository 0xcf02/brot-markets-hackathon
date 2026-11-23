/**
 * Purpose: holds back a price campaign's `resolve_campaign` simulation while the program would refuse it again for
 *          the same reason (RPC credits, round 2, 2026-11-20). Before its deadline, a price campaign resolves only
 *          from a YES proof: the sponsored account the keeper offers. Some refusals of that proof depend only on the
 *          account's bytes, the campaign and the proof window, never on the clock moving forward:
 *          - `ProofStale` for an account published longer ago than 60 s, or posted too many slots ago; it only ages;
 *          - `ProofDoesNotTouch`, `ProofOutsideWindow`, `PriceExponentChanged` and `PriceNonPositive`.
 *          Such a refusal is simulated again only when something it depends on changes, or when its wait is over.
 *          Things that count as a change: new account bytes, a new `eventSeq`, the window closing, or another
 *          refusal reason. The first refusal of a state holds nothing; the same refusal again waits 30 s, then
 *          doubled, up to 10 min (`REFUSAL_CAP_MS`). The state comes from the cycle's head batch, but the refusal
 *          from `simulateTransaction`, which may be served by a node a slot behind that still holds the previous
 *          write: a touch the head batch saw is therefore simulated again at the next cycle before anything waits
 *          (review of PR #181). A wait ends `REFUSAL_SLACK_MS` early, so a cycle started late (the indexer's seed
 *          runs before every tenth) does not push the retry one cycle further.
 *          Any write to the sponsored account changes its bytes, so a touch it shows is simulated at the next cycle.
 *          That is within the 60 s a proof stays valid. The cap only bounds how late a change this file cannot see
 *          is noticed. Once the window closes (deadline + 60 s), the NO or the void is offered at the next cycle.
 *          Every other refusal, `NotResolvableYet` and every other kind are simulated each cycle, as before.
 * Version: 0.2.0 (the first refusal of a state holds nothing; the slack; 0.1.0, round 2)
 * Sprint:  outside the roadmap (the one devnet key on Helius's Free plan, round 2, 2026-11-20)
 */
import {
  PRICE_RULES,
  ReaderKind,
  readPriceUpdate,
  type Campaign,
  type ChainTime,
  type FetchedAccount,
} from "@brot/sdk/read";

/** The proof's age bound and the wait after the deadline (`PROOF_DELAY_SECONDS`, readers/price_touch/proof.rs). */
const PROOF_DELAY_SECONDS = 60n;
export const REFUSAL_BASE_MS = 30_000;
export const REFUSAL_CAP_MS = 600_000;
/** How early a wait ends: the indexer's seed, before every tenth cycle, has a 5 s timeout (usdc-escrows.ts). */
export const REFUSAL_SLACK_MS = 5_000;

/** The proof refusals that hold while the account's bytes, the campaign and the window do not change. */
const STABLE = new Set([
  "ProofStale",
  "ProofDoesNotTouch",
  "ProofOutsideWindow",
  "PriceExponentChanged",
  "PriceNonPositive",
]);

const hex = (bytes: Uint8Array) => Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");

/**
 * What a held refusal depends on, or `null` when the campaign is never held: not a price-touch campaign, its window
 * already closed, or no sponsored account to read.
 */
export function holdState(campaign: Campaign, metric: FetchedAccount | null, chain: ChainTime): string | null {
  if (campaign.kind !== ReaderKind.PriceTouch || !metric) return null;
  if (chain.unixTimestamp > campaign.deadlineAt + PROOF_DELAY_SECONDS) return null;
  return `${campaign.eventSeq}:${metric.owner}:${hex(metric.data)}`;
}

/**
 * True when `reason` cannot change while `holdState` does not. A `ProofStale` from an account published more than
 * 60 s ahead of the clock is not held: it becomes fresh as the clock catches up.
 */
export function holdable(reason: string | null, campaign: Campaign, metric: FetchedAccount | null, chain: ChainTime) {
  if (!reason || !STABLE.has(reason) || !metric) return false;
  if (reason !== "ProofStale") return true;
  try {
    const reading = readPriceUpdate(metric.owner, metric.data, Uint8Array.from(campaign.feedId));
    return reading.publishTime - chain.unixTimestamp <= PRICE_RULES.maxClockLeadSeconds;
  } catch {
    return false;
  }
}

type Held = { state: string; reason: string; failures: number; until: number };

/** Per campaign: the state and reason it was refused with, and until when it waits. */
export class RefusalHold {
  private readonly held = new Map<string, Held>();

  constructor(
    private readonly baseMs = REFUSAL_BASE_MS,
    private readonly capMs = REFUSAL_CAP_MS,
    private readonly slackMs = REFUSAL_SLACK_MS,
  ) {}

  /** True when `campaign` should be simulated now: never held, its state changed, or its wait is (nearly) over. */
  ready(campaign: string, state: string | null, now: number): boolean {
    const held = this.held.get(campaign);
    if (!held || state === null || held.state !== state) return true;
    return now + this.slackMs >= held.until;
  }

  /**
   * After a simulation: a stable refusal seen for the first time is only remembered (simulated again at the next
   * cycle); repeated unchanged, it waits longer each time. Anything else clears the campaign.
   */
  record(campaign: string, state: string | null, reason: string | null, stable: boolean, now: number): void {
    if (state === null || !stable || reason === null) {
      this.held.delete(campaign);
      return;
    }
    const last = this.held.get(campaign);
    const failures = last && last.state === state && last.reason === reason ? last.failures + 1 : 1;
    const wait = failures === 1 ? 0 : Math.min(this.baseMs * 2 ** (failures - 2), this.capMs);
    this.held.set(campaign, { state, reason, failures, until: now + wait });
  }

  /** Forgets the campaigns no longer open. */
  keepOnly(open: ReadonlySet<string>): void {
    for (const key of [...this.held.keys()]) if (!open.has(key)) this.held.delete(key);
  }

  /** Campaigns held now, for /healthz. */
  waiting(now: number): number {
    return [...this.held.values()].filter((h) => now < h.until).length;
  }
}
