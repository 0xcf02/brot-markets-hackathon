/**
 * Purpose: the indexer's entry point (Sprint 08): opens its SQLite file, serves its read routes on its loopback port
 *          (api/), and runs the ingest every INDEXER_POLL_MS, or sooner when `logsSubscribe` hints that the program has
 *          a new finalized transaction (wake.ts: a hint only; the ingest still reads at finalized). After each
 *          refresh, the creator's own entry alert (alerts.ts) and the switch alert (switch-alerts.ts); before each, content/partners.json again. On a loop of
 *          its own, the evidence of the sponsored feeds (feeds.ts). Logs one JSON line per refresh with counts and
 *          named errors only, never the RPC or WebSocket URL; `/healthz` carries the same state. Since Sprint 32 it
 *          first records its RPC's cluster stamp in the file (cluster.ts: the genesis hash, `fork:` before it for a
 *          Surfpool fork; db/store.ts's `stampGenesis`), and refuses to start on a file another cluster built. Since
 *          2026-11-18 a watched feed account's change wakes the feed loop (feed-wake.ts). Since round 3 (2026-11-23) one
 *          `rpc-minute` line a minute counts its RPC calls by method. Since 0.4.4 an uncaught error, the boot's genesis read
 *          included, is told redacted (keeper/scripts/redact-errors.ts): Bun printed a failed fetch with the keyed URL.
 * Version: 0.4.4 (the boot's error without the RPC URL; 0.4.3, round 3: the call count; 0.4.2, 2026-11-18: the feed wake; 0.4.1, Sprint 37 lane s37c: the switch alert; 0.4.0, Sprint 32: the cluster stamp; 0.3.0, the wake-up, the
 *          feeds, the alert, the partners, the health)
 * Sprint:  08 (indexer, API, relay and points); 32; 37 (lane s37c); 53's carried lows (worked ahead of Sprint 54)
 *
 * Run: INDEXER_RPC_URL=... INDEXER_DB_PATH=/path/outside/repo/indexer.sqlite bun services/indexer/src/main.ts
 */
import { createRpcCalls, rpcFor } from "@brot/sdk/read";

import { describeWithStack, installRedactingHandler } from "../../keeper/scripts/redact-errors";
import { aheadDetail, aheadKey, unknownDetail, unknownKey } from "../../keeper/src/unknown-events";
import { cakeUnreadableAlert, createAlerter, creatorEntryWatch } from "./alerts";
import { serveApi } from "./api/server";
import { checkClusterStamp, clusterStampOf } from "./cluster";
import { loadIndexerConfig } from "./config";
import { stampCutoff } from "./db/cutoff";
import { openStore, stampGenesis } from "./db/store";
import { accountSubscriber, createFeedWake } from "./feed-wake";
import { createFeedRecorder } from "./feeds";
import { createIngest } from "./ingest";
import { createPartners } from "./partners";
import { backfillPots } from "./pot-backfill";
import { switchWatch } from "./switch-alerts";
import { voucherWatch } from "./voucher-alerts";
import { createWaker, followLogs, logsSubscriber } from "./wake";

/** No refresh follows the last one by less than this, however many hints arrive. */
const MIN_GAP_MS = 2_000;

installRedactingHandler("the indexer", describeWithStack); // first: a bare run has no launcher to cut the keyed URL
const config = loadIndexerConfig();
const store = openStore(config.dbPath);
const calls = createRpcCalls(); // round 3: one `rpc-minute` line a minute, the calls by method
const rpc = rpcFor(config.rpcUrl, calls);
const stamp = await clusterStampOf(rpc, config.timeoutMs);
// Sprint 57 (A4's early sign): the RPC must be the cluster INDEXER_CLUSTER names, before the file is stamped or a row written.
checkClusterStamp(stamp, process.env.INDEXER_CLUSTER);
stampGenesis(store, stamp);
// Sprint 46's fix round: the Crumbs cutoff is pinned to the file; an environment that disagrees stops the start.
stampCutoff(store, config.crumbsNetFrom);
const partners = createPartners(config.partnersFile);
const alerter = createAlerter();
// Sprint 51's fix round: the columns an upgrade added, filled once from the stored events; a pot that will not project is
// skipped and alerted, never a stop of the start (the delta round: the marker waits, the next start tries it again).
backfillPots(
  store,
  config.cluster,
  (pot, error) =>
    void alerter.alert("cake_unreadable", `${pot}:backfill`, {
      ...{ pot, stage: "backfill", error: error instanceof Error ? error.name : "error" }, // the name only, never a message
    }),
);
// Sprint 46 (lane qs): an event the cluster's build does not know is skipped, alerted once per kind of it, and the
// ingest goes on; an undecodable one parks its signature and freezes its campaigns; the Crumbs netting applies from
// its cutoff only; a live campaign's P-1 byte that the events did not rebuild is alerted.
const ingest = createIngest(rpc, store, {
  ...{ timeoutMs: config.timeoutMs, partners: () => partners.current(), cluster: config.cluster },
  crumbsNetFrom: config.crumbsNetFrom,
  onUnknown: (u) =>
    void alerter.alert(u.why === "undecodable" ? "undecodable_event" : "unknown_event", unknownKey(u), {
      ...unknownDetail(u, config.cluster),
    }),
  // Sprint 57 (A4): a mainnet-configured indexer reads an upgraded program's events; one notice per discriminator, the event stored.
  onAhead: (a) => void alerter.alert("event_ahead_of_build", aheadKey(a), { ...aheadDetail(a, config.cluster) }),
  onP1Mismatch: (m) => void alerter.alert("void_class_mismatch", m.address, { ...m }),
});
const feeds = createFeedRecorder(rpc, store, config.timeoutMs);
const watch = creatorEntryWatch(store, alerter);
const switches = switchWatch(store, alerter);
const vouchers = voucherWatch(store, alerter);
const waker = createWaker(MIN_GAP_MS);
const nameOf = (caught: unknown) => (caught instanceof Error ? caught.name : "Error");
const log = (fields: Record<string, unknown>) =>
  console.log(JSON.stringify({ ts: new Date().toISOString(), ...fields }));
setInterval(() => {
  const counts = calls.take();
  if (counts) log({ event: "rpc-minute", counts });
}, 60_000).unref();
const health = {
  last_refresh_at: null as string | null,
  last_refresh_error: null as string | null,
  logs: config.wsUrl ? "connecting" : "off",
  feeds_error: null as string | null,
};

serveApi(
  store,
  { hostname: config.apiHost, port: config.apiPort },
  {
    corsOrigin: config.corsOrigin,
    health: () => ({ ...health, partners_error: partners.lastError() }),
    adminToken: config.adminToken,
    cluster: config.cluster,
    // Sprint 49's fix round: one alert per kind 19 opening whose stored Cake event does not decode (runbook:
    // deploy/vps/runbooks/cake-unreadable.md); its item says null and the lists still answer.
    onCakeUnreadable: cakeUnreadableAlert(alerter),
  },
);
log({
  event: "start",
  cluster: config.cluster,
  crumbsNetFrom: config.crumbsNetFrom,
  pollMs: config.pollMs,
  feedPollMs: config.feedPollMs,
  api: `${config.apiHost}:${config.apiPort}`,
});

if (config.wsUrl)
  void followLogs(logsSubscriber(config.wsUrl), waker, {
    signal: new AbortController().signal,
    log: (fields) => {
      health.logs = fields.event === "logs-subscribed" ? "subscribed" : "retrying";
      log(fields);
    },
  });

// Since 2026-11-18: a watched account's change wakes the feed loop, whose timer is then a safety net (feed-wake.ts).
const feedWake = createFeedWake({ subscriberOf: config.wsUrl ? accountSubscriber(config.wsUrl) : null, log });
void (async function feedLoop() {
  let woke = "start";
  for (;;) {
    try {
      // Round 3: a notification's bytes are stored as they came; only what is due is read (feed-wake.ts).
      const given = feedWake.take();
      const { accounts, read, ...r } = await feeds.record({
        given,
        mustRead: (at) => feedWake.mustRead(at, woke),
        published: (account, time) => feedWake.published(account, time),
      });
      feedWake.read(read);
      feedWake.watch(accounts);
      health.feeds_error = null;
      if (r.written > 0 || r.refused.length > 0) log({ event: "feeds", ...r, read: read.length });
    } catch (caught) {
      health.feeds_error = nameOf(caught);
      log({ event: "feeds-error", error: health.feeds_error });
    }
    woke = await feedWake.wait(config.feedPollMs);
  }
})();

let woken = "start";
for (;;) {
  partners.refresh();
  try {
    const r = await ingest.refresh();
    const alerts = watch.check() + switches.check() + vouchers.check();
    health.last_refresh_at = new Date().toISOString();
    health.last_refresh_error = r.readError ?? r.pointsError ?? r.referralError;
    const counts = { gaps: r.gaps.length, frozen: r.frozen.length };
    log({ event: "refresh", woken, ...r, ...counts, alerts, partnersError: partners.lastError() });
  } catch (caught) {
    health.last_refresh_error = nameOf(caught);
    log({ event: "refresh-error", error: health.last_refresh_error });
  }
  woken = await waker.wait(config.pollMs);
}
