/**
 * Purpose: the ingest (proposal §2.7; Sprint 08 DoD), the indexer's one writer. A refresh lists the program's new
 *          signatures at `finalized` back to the checkpoint (listing.ts), then reads the pending ones oldest first
 *          (`getTransaction`, JSON, up to the SDK's MAX_TRANSACTION_VERSION) and writes each in one SQLite transaction
 *          (ingest-write.ts: its events, the projections it touches, its state, the checkpoint). A transaction the node
 *          answers null for holds the later ones, so the chain's order holds, until its tries run out; then it is
 *          skipped and counted. One the node cannot return in a version this client reads (-32015) is skipped at once
 *          (the review's F1). A failed call only stops the refresh, and never costs a try. Last, the referral tables,
 *          the points and the home page's order (derived.ts). Nothing about a visitor is ever stored.
 *          Since Sprint 46 (lane qs; QUESTION-FORMATS-SPEC 1.0.2 sections 9, 15, 18): an event the cluster's build does
 *          not know is skipped, recorded (db/skipped.ts), counted (`unknown`) and alerted (`onUnknown`); a signature with
 *          an undecodable event writes nothing, freezes the campaigns it touches, is alerted once and re-read on a
 *          back-off, and a later one touching a frozen campaign waits behind it (parking.ts), every other campaign going
 *          on. A gap a skipped event explains is closed (gaps.ts); any other is listed again on a back-off, 15 s
 *          doubling to 6 hours [PROP], never once per refresh. At the first refresh, the signatures whose skipped events
 *          the build now reads are read again (`releaseKnown`), which replaces a rebuild.
 * Version: 0.7.0 (the fix round: the undecodable parked, the skipped recorded, the gaps' back-off; red team H2, M4,
 *          diff audit L-1; 0.6.0, Sprint 46: unknown events; 0.5.0, Sprint 31: the v5 records; 0.4.0, Sprint 16)
 * Sprint:  08 (indexer, API, relay and points); 14 (referral, lane L14R); 16 (the review's F1); 31 (indexer v3); 46
 */
import { PROGRAM_ID, type Cluster, type SolanaRpc } from "@brot/sdk/read";

import type { Partner } from "@brot/sdk/schemas";

import type { AheadEvent, UnknownEvent } from "../../keeper/src/unknown-events";
import { frozenCampaigns, releaseKnown } from "./db/skipped";
import type { Store } from "./db/store";
import { refreshDerived, type OnP1Mismatch } from "./derived";
import { createRelist, gapIn, potsIn, relistable } from "./gaps";
import { signatureWriter, type Pending } from "./ingest-write";
import { checkpointOf, keepListed, listNewer, type ListOptions } from "./listing";
import { liveReader, type ReadLive } from "./live";
import { createParking } from "./parking";
import { isFailed, isUnreadable, readTransaction } from "./read-tx";
import { refreshReferrals } from "./referral/project";

export type IngestOptions = Partial<ListOptions> & {
  maxTries?: number;
  atOnce?: number;
  readLive?: ReadLive;
  /** The launch partners the ranking highlights (content/partners.json), read before each ranking. */
  partners?: () => readonly Partner[];
  /** The build the indexer reads (`INDEXER_CLUSTER`, the SDK's `clusterFromName`); devnet's by default. */
  cluster?: Cluster;
  /** Each event skipped as unknown, and each undecodable one once (its `why` says which), for the alert. */
  onUnknown?: (event: UnknownEvent) => void;
  /** Sprint 57: each event stored that the build does not have (once per signature read); the alert de-duplicates by discriminator. */
  onAhead?: (event: AheadEvent) => void;
  /** A live campaign whose P-1 byte differs from the one rebuilt from the events (derived.ts). */
  onP1Mismatch?: OnP1Mismatch;
  /** The Crumbs netting's cutoff, Unix seconds (`INDEXER_CRUMBS_NET_FROM`, crumbs-net.ts); unset: today's rule. */
  crumbsNetFrom?: number | null;
  /** The longest wait between two listings of a gap no skipped event explains (6 hours [PROP]). */
  gapMaxMs?: number;
  now?: () => number;
};
export type IngestReport = {
  listed: number;
  processed: number;
  /** A transaction did not read back: the later ones wait for it. */
  waiting: boolean;
  skipped: number;
  /** Transactions the node cannot return in a version this client reads (-32015): skipped and counted (F1). */
  unreadable: number;
  /** Sprint 46: events the cluster does not know, skipped and alerted; signatures parked; campaigns frozen. */
  unknown: number;
  parked: number;
  frozen: string[];
  /** Campaign addresses whose rows are not complete after this refresh (a gap, or frozen). */
  gaps: string[];
  /** The name of a read or a gap's listing that failed in this refresh (a timeout, a node error). */
  readError: string | null;
  /** The live read behind the points and the ranking failed: both stay as they were. */
  pointsError: string | null;
  /** A block position or the referral tables could not be read or rewritten (referral/project.ts). */
  referralError: string | null;
};

const nameOf = (caught: unknown) => (caught instanceof Error ? caught.name : "Error");

export function createIngest(rpc: SolanaRpc, store: Store, options: IngestOptions = {}) {
  const list: ListOptions = { pageSize: options.pageSize ?? 1_000, timeoutMs: options.timeoutMs ?? 20_000 };
  const [maxTries, atOnce, cluster] = [options.maxTries ?? 5, options.atOnce ?? 4, options.cluster ?? "devnet"];
  const readLive = options.readLive ?? liveReader(rpc, list.timeoutMs);
  const partners = options.partners ?? (() => []);
  const [gapMaxMs, now] = [options.gapMaxMs ?? 6 * 3_600_000, options.now ?? Date.now];
  const write = signatureWriter(store, cluster, options.crumbsNetFrom ?? null);
  const read = (sig: string) => readTransaction(rpc, sig, list.timeoutMs);
  const [parking, relist] = [createParking(now), createRelist(now, gapMaxMs)];
  let started = false;

  /**
   * Reads and writes the pending signatures in chain order, `atOnce` reads in flight; parked ones are passed by. When a
   * root decodes, the signatures behind it are read in the same refresh (one more pass).
   */
  async function processPending(report: IngestReport, touched: Set<string>, again = true): Promise<void> {
    const released = parking.count();
    await pendingPass(report, touched);
    if (again && !report.waiting && parking.count() < released) await processPending(report, touched, false);
  }

  async function pendingPass(report: IngestReport, touched: Set<string>): Promise<void> {
    const pending = (
      store.db
        .query("SELECT signature, slot, ord, tries FROM signatures WHERE state = 'pending' ORDER BY ord")
        .all() as Pending[]
    ).filter((p) => !parking.waits(p.signature));
    for (let i = 0; i < pending.length; i += atOnce) {
      const slice = pending.slice(i, i + atOnce);
      const read_ = await Promise.all(slice.map((p) => read(p.signature)));
      for (const [j, p] of slice.entries()) {
        const tx = read_[j];
        if (isUnreadable(tx)) {
          store.db.run("UPDATE signatures SET state = 'skipped' WHERE signature = ?", [p.signature]);
          report.unreadable += 1; // never a stop: the later ones are read
          continue;
        }
        if (isFailed(tx)) {
          report.readError = tx.failed; // the node did not answer: no try is spent, the refresh stops here
          report.waiting = true;
          return;
        }
        if (tx !== null) {
          if (!parking.isRoot(p.signature) && parking.touchesFrozen(tx)) {
            parking.behind(p.signature);
            continue;
          }
          const written = await write(p, tx);
          if (written.undecodable.length > 0) {
            if (parking.root(p.signature, written.frozen)) for (const u of written.undecodable) options.onUnknown?.(u);
            continue;
          }
          if (parking.isRoot(p.signature)) parking.release(p.signature);
          for (const at of written.touched) touched.add(at);
          for (const event of written.unknown) options.onUnknown?.(event);
          for (const event of written.ahead) options.onAhead?.(event);
          report.unknown += written.unknown.length;
          report.processed += 1;
          continue;
        }
        const tries = p.tries + 1;
        if (tries >= maxTries) {
          store.db.run("UPDATE signatures SET state = 'skipped', tries = ? WHERE signature = ?", [tries, p.signature]);
          report.skipped += 1;
          continue;
        }
        store.db.run("UPDATE signatures SET tries = ? WHERE signature = ?", [tries, p.signature]);
        report.waiting = true;
        return;
      }
    }
  }

  /** A gap: the address's own signatures, listed whole; new ones kept, skipped ones read once more; then a back-off. */
  async function refetch(at: string): Promise<void> {
    const found = await listNewer(rpc, at, null, list);
    let queued = keepListed(store, found, null);
    const retry = store.db.prepare("UPDATE signatures SET state = 'pending' WHERE signature = ? AND state = 'skipped'");
    store.tx(() => {
      for (const s of found) queued += retry.run(s.signature).changes;
    });
    relist.listed(at, queued);
  }

  /** Addresses with a gap, kept across refreshes; on the first refresh, every address the file holds is checked. */
  let gapped: Set<string> | null = null;
  const withGap = (addresses: Iterable<string>) => new Set([...addresses].filter((at) => gapIn(store, at)));

  return {
    async refresh(): Promise<IngestReport> {
      const report: IngestReport = {
        ...{ listed: 0, processed: 0, waiting: false, skipped: 0, unreadable: 0, unknown: 0, parked: 0, frozen: [] },
        ...{ gaps: [], readError: null, pointsError: null, referralError: null },
      };
      if (!started) store.tx(() => void releaseKnown(store.db, cluster));
      started = true;
      const stored = store.db.query("SELECT DISTINCT campaign FROM events WHERE campaign IS NOT NULL").all();
      const known = (stored as { campaign: string }[]).map((r) => r.campaign);
      gapped ??= withGap([...known, ...frozenCampaigns(store.db), ...potsIn(store)]);
      const fresh = await listNewer(rpc, PROGRAM_ID, checkpointOf(store, "program"), list);
      report.listed = keepListed(store, fresh, "program");
      const touched = new Set<string>();
      await processPending(report, touched);
      const toFix = [...withGap([...touched, ...gapped])].filter((at) => relistable(store, at) && relist.due(at));
      if (toFix.length > 0 && !report.waiting) {
        for (const at of toFix) await refetch(at).catch((caught: unknown) => void (report.readError = nameOf(caught)));
        await processPending(report, touched);
      }
      gapped = withGap([...touched, ...gapped, ...parking.frozen()]);
      relist.keep(gapped);
      [report.gaps, report.parked, report.frozen] = [[...gapped].sort(), parking.count(), parking.frozen()];
      report.referralError = await refreshReferrals(rpc, store, list.timeoutMs);
      try {
        await refreshDerived(store, readLive, partners(), options.onP1Mismatch);
      } catch (caught) {
        report.pointsError = nameOf(caught);
      }
      return report;
    },
  };
}
