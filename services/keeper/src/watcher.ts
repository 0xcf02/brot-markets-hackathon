/**
 * Purpose: the standby's continuous feed watcher. Every interval it lists the open campaigns, keeps the price ones
 *          (their sponsored feed moves between the primary's 60 s cycles, so the watcher checks them every few
 *          seconds), and tries the resolve task on each. It sends only while `mayResolve()` is true: the standby
 *          gate, which the lead's standby code decides. Overlapping ticks are skipped; errors are reported, never
 *          thrown, and the loop goes on.
 *          Since Sprint 46 (P-1c), a price campaign on gold or an equity past its deadline is left to the cycle, which
 *          reads its feed and waits for its first update after the deadline (feed-wait.ts): the watcher would void it.
 * Version: 0.2.0 (Sprint 46: P-1c's campaigns left to the cycle)
 * Sprint:  07 (standby keeper and watchdog); 46 (lane qs)
 */
import { bytesToHex, feedHoursOf, ReaderKind, type Cluster } from "@brot/sdk/read";

import type { OpenCampaign } from "./campaigns";
import type { AttemptResult } from "./resolve";

export type WatcherOptions = {
  /** Sprint 46: the keeper's build, whose feed lists name gold and equities (devnet's when absent). */
  cluster?: Cluster;
  intervalMs: number;
  listOpen: () => Promise<OpenCampaign[]>;
  resolveOne: (open: OpenCampaign) => Promise<AttemptResult>;
  mayResolve: () => boolean;
  onAttempt?: (result: AttemptResult) => void;
  onError?: (detail: string) => void;
};

export type Watcher = { stop(): void; tick(): Promise<void>; ticks(): number };

/** A feed that is not priced around the clock on `cluster`'s lists (gold, an equity). */
const windowed = (cluster: Cluster, open: OpenCampaign) => {
  const hours = feedHoursOf(cluster, bytesToHex(open.campaign.feedId));
  return hours === "Gold" || hours === "Equities";
};

/**
 * Only price campaigns: the other kinds are read by the primary's cycle, not by the watcher; so is, since Sprint 46, a
 * price campaign on gold or an equity once its deadline has passed (`nowSecs`, this machine's clock).
 */
export function priceCampaigns(
  open: OpenCampaign[],
  cluster: Cluster = "devnet",
  nowSecs: bigint = BigInt(Math.floor(Date.now() / 1_000)),
): OpenCampaign[] {
  return open.filter(
    (item) =>
      item.campaign.kind === ReaderKind.PriceTouch && !(nowSecs > item.campaign.deadlineAt && windowed(cluster, item)),
  );
}

/** A tick waits while the previous one still runs, so two never overlap. */
export function shouldSkipTick(running: boolean): boolean {
  return running;
}

const errorText = (error: unknown): string => (error instanceof Error ? error.message : String(error));

export function startWatcher(options: WatcherOptions): Watcher {
  let running = false;
  let stopped = false;
  let count = 0;

  const tick = async (): Promise<void> => {
    if (stopped || shouldSkipTick(running)) return;
    running = true;
    count++;
    try {
      const open = priceCampaigns(await options.listOpen(), options.cluster);
      for (const item of open) {
        if (stopped || !options.mayResolve()) break;
        try {
          const result = await options.resolveOne(item);
          options.onAttempt?.(result);
        } catch (error) {
          options.onError?.(errorText(error));
        }
      }
    } catch (error) {
      options.onError?.(errorText(error));
    } finally {
      running = false;
    }
  };

  const timer = setInterval(() => void tick(), options.intervalMs);
  return {
    stop() {
      stopped = true;
      clearInterval(timer);
    },
    tick,
    ticks: () => count,
  };
}
