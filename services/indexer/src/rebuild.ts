/**
 * Purpose: the rebuild (proposal §2.7; Sprint 08 DoD, X1.3): the program's whole history replayed into a new file, from
 *          its first signature, through the same ingest; the result must equal the live file (`dump`, the evidence
 *          tables aside). It never touches the live file: it refuses a path that already exists and leaves the swap to
 *          the operator. It refreshes until nothing is pending, or gives up after `maxRefreshes` and says so. Since
 *          Sprint 32 it stamps the new file with `stamp` before anything is read (the command: its RPC's cluster stamp,
 *          cluster.ts; db/store.ts's `stampGenesis`).
 *          Since Sprint 46 the command reads the live indexer's `INDEXER_CLUSTER` and `INDEXER_CRUMBS_NET_FROM` too,
 *          and since its fix round pins that cutoff to the new file (db/cutoff.ts); given the live file as a second
 *          argument, it refuses an environment whose cutoff differs from the one the live file is stamped with, so a
 *          rebuild in another shell never moves a past result.
 * Version: 0.4.0 (the fix round: the cutoff pinned and checked; 0.3.0, Sprint 46: the build and the Crumbs cutoff;
 *          0.2.0, Sprint 32: the cluster stamp)
 * Sprint:  08 (indexer, API, relay and points); 32; 46
 *
 * Run: INDEXER_RPC_URL=... bun services/indexer/src/rebuild.ts <new file> [<live file>]
 */
import { existsSync } from "node:fs";
import { rpcFor, type SolanaRpc } from "@brot/sdk/read";

import { checkClusterStamp, clusterStampOf } from "./cluster";
import { indexerBuild } from "./config";
import { netCutoffOf } from "./crumbs-net";
import { cutoffOf, stampCutoff } from "./db/cutoff";
import { openStore, stampGenesis, type Store } from "./db/store";
import { createIngest, type IngestOptions, type IngestReport } from "./ingest";

export type Rebuilt = { store: Store; refreshes: number; complete: boolean; last: IngestReport };

const pendingIn = (store: Store) =>
  (store.db.query("SELECT count(*) AS n FROM signatures WHERE state = 'pending'").get() as { n: number }).n;

export async function rebuild(
  rpc: SolanaRpc,
  path: string,
  options: IngestOptions & { maxRefreshes?: number; stamp?: string } = {},
): Promise<Rebuilt> {
  if (path !== ":memory:" && existsSync(path)) throw new Error("a rebuild writes a new file; this one exists");
  const store = openStore(path);
  if (options.stamp !== undefined) stampGenesis(store, options.stamp);
  stampCutoff(store, options.crumbsNetFrom ?? null);
  const ingest = createIngest(rpc, store, options);
  const maxRefreshes = options.maxRefreshes ?? 10;
  let refreshes = 0;
  let last: IngestReport;
  do {
    last = await ingest.refresh();
    refreshes += 1;
  } while ((last.listed > 0 || pendingIn(store) > 0) && refreshes < maxRefreshes);
  return { store, refreshes, complete: pendingIn(store) === 0 && last.gaps.length === 0, last };
}

/** Refuses a cutoff that differs from the one the live file is stamped with (none stamped: unset). */
export function checkCutoffAgainst(liveFile: string, crumbsNetFrom: number | null): void {
  const live = openStore(liveFile, { readonly: true });
  try {
    const stamped = cutoffOf(live);
    if (stamped !== crumbsNetFrom)
      throw new Error(
        `the live file counts Crumbs net from ${stamped ?? "unset"}, the environment ${crumbsNetFrom ?? "unset"}`,
      );
  } finally {
    live.close();
  }
}

if (import.meta.main) {
  const rpcUrl = process.env.INDEXER_RPC_URL?.trim();
  const [path, liveFile] = process.argv.slice(2);
  if (!rpcUrl || !path)
    throw new Error("usage: INDEXER_RPC_URL=... bun services/indexer/src/rebuild.ts <new file> [<live file>]");
  const rpc = rpcFor(rpcUrl);
  // Sprint 46: the live indexer's build and Crumbs cutoff, so the rebuilt file equals it.
  const cluster = indexerBuild(process.env.INDEXER_CLUSTER);
  const crumbsNetFrom = netCutoffOf(process.env.INDEXER_CRUMBS_NET_FROM);
  if (liveFile) checkCutoffAgainst(liveFile, crumbsNetFrom);
  const stamp = await clusterStampOf(rpc);
  checkClusterStamp(stamp, process.env.INDEXER_CLUSTER); // Sprint 57: a rebuild reads the cluster the live indexer is set for
  const { store, refreshes, complete, last } = await rebuild(rpc, path, { stamp, cluster, crumbsNetFrom });
  console.log(JSON.stringify({ event: "rebuilt", refreshes, complete, skipped: last.skipped, gaps: last.gaps.length }));
  store.close();
}
