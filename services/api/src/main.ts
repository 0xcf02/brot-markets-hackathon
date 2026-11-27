/**
 * Purpose: the read API's entry point. Reads its settings, takes a chain snapshot at start and then every
 *          API_REFRESH_MS, reads the program's new history and the hide list for the leaderboard on a loop of their own
 *          (Sprint 13), the names file with it and the display price on a loop of its own (Sprint 08), and serves
 *          /api/v1 on the loopback address, the indexer's read routes forwarded to API_INDEXER_URL (the founder's
 *          routing answer (a)). Logs one JSON line per refresh, never the RPC URL, a key or a wallet. Since Sprint 31,
 *          after each snapshot, the indexer's team labels of the live openings (team-labels.ts). Since Sprint 34 the
 *          Crumbs routes go to API_LEDGER_URL (crumbs-proxy.ts), each request with its connection's address, which the
 *          proxy turns into a salted key and never keeps or logs. Since Sprint 38, with API_KEYS_ENABLED=on only, the
 *          keyed API (keyed/routes.ts): keys checked by the ledger at API_LEDGER_URL, proven both ways by
 *          API_KEYS_SECRET_FILE, joins prepared through API_RPC_URL; on, it refuses to start without its settings
 *          (keyed/config.ts); the start line says `keys` true or false. Since Sprint 43, token pictures go to the icon
 *          service at API_ICONS_URL (icons-proxy.ts), each request with the same kind of salted client key.
 *          Since Sprint 46, an event the build does not know is skipped by the history and alerted (`unknown_event`),
 *          and so is an account of the program's that the SDK refuses (`undecodable_event`, from every listing).
 *          Since Sprint 51, after each snapshot also the indexer's two facts of each pot opening (pot-openings.ts).
 *          Since the
 *          hardening of 2026-11-17 every request meets the API's own rate limit first and each route's cache policy
 *          last (edge.ts, visitor-gate.ts, swept every ten seconds), and the indexer's routes go through a short
 *          micro-cache (indexer-cache.ts, API_INDEXER_CACHE_MS). Since the RPC credit cut of 2026-11-18 the snapshot
 *          carries what did not change (snapshot-carry.ts), and the history loop turns after each snapshot and reads the
 *          chain only when its gate says so (history-gate.ts). Since round 3 (2026-11-23), one `rpc-minute` line a
 *          minute counts its RPC calls by method.
 * Version: 0.11.1 (merge of `main`: round 3, the call count; and, on `main`, 0.11.0, 2026-11-18: the carried snapshot,
 *          the history gate; 0.10.0, 2026-11-17: the rate limit, the cache policy, the micro-cache; this branch's own
 *          0.11.0, Sprint 51: the pot openings; 0.10.0, Sprint 46: unknown events; 0.9.0, Sprint 43: the icons route;
 *          0.8.1, Sprint 38's fix round: the keyed settings; 0.8.0, the keyed API)
 * Sprint:  08 (indexer and API, hackathon MVP); 13; 31; 34; 38; 43; 46; 51; security hardening, 2026-11-17; RPC credit
 *          cut
 *
 * Run: API_RPC_URL=... bun services/api/src/main.ts
 */
import { createRpcCalls, rpcFor } from "@brot/sdk/read";

import { createAlerter } from "../../keeper/src/alert";
import { unknownDetail, unknownKey } from "../../keeper/src/unknown-events";
import { loadApiConfig } from "./config";
import { createCrumbsProxy } from "./crumbs-proxy";
import { createEdge } from "./edge";
import { createHidden } from "./hidden";
import { createHistory } from "./history";
import { createHistoryGate, createTicks } from "./history-gate";
import { createIconsProxy } from "./icons-proxy";
import { cachedIndexer } from "./indexer-cache";
import { createIndexerProxy } from "./indexer-proxy";
import { loadKeyedConfig } from "./keyed/config";
import { createKeyLedger } from "./keyed/ledger";
import { sdkPrepare } from "./keyed/join";
import { createKeyedHandler } from "./keyed/routes";
import { createNames } from "./names";
import { createPotOpenings } from "./pot-openings";
import { createPrice } from "./price";
import { pythSource } from "./price-source";
import { createHandler } from "./routes";
import { createSnapshotter } from "./snapshot-carry";
import { createStore } from "./store";
import { createTeamLabels } from "./team-labels";
import { createVisitorGate } from "./visitor-gate";

const config = loadApiConfig();
// Sprint 38's fix round: on, the keyed API refuses to start without its secret, the ledger, the client address and the
// tunnel secret, the error naming the missing setting.
const keyed = loadKeyedConfig(config);
// Round 3: the calls by method, one `rpc-minute` line a minute (the history's own RPC, when set, apart).
const [calls, historyCalls] = [createRpcCalls(), createRpcCalls()];
const rpc = rpcFor(config.rpcUrl, calls);
// Sprint 46: the keeper's alerter (as the ledger's), for an event the API's build does not know or cannot decode, and
// for an account of the program's that the SDK refuses: skipped, alerted once per kind of it in a window, never shown.
const alerter = createAlerter();
const refused = (address: string, kind: string, error: string) =>
  void alerter.alert("undecodable_event", `account:${address}`, { account: address, account_kind: kind, error });
const snapshots = createSnapshotter({ onUndecodable: refused });
const store = createStore(rpc, snapshots.take);
const labels = createTeamLabels(config.indexerUrl);
const potOpenings = createPotOpenings(config.indexerUrl);
// The history can read through its own RPC (API_HISTORY_RPC_URL), so its bursts never spend the snapshot's rate limit.
const history = createHistory(config.historyRpcUrl ? rpcFor(config.historyRpcUrl, historyCalls) : rpc, {
  perRefresh: config.historyPerRefresh,
  cluster: config.build,
  onUnknown: (u) =>
    void alerter.alert(u.why === "undecodable" ? "undecodable_event" : "unknown_event", unknownKey(u), {
      ...unknownDetail(u, config.build),
    }),
});
const historyGate = createHistoryGate({ mark: snapshots.mark });
const ticks = createTicks();
const hidden = createHidden(config.hiddenFile);
const names = await createNames(config.namesFile);
const unixNow = () => BigInt(Math.floor(Date.now() / 1_000));
const price = createPrice({ pyth: pythSource(rpc), now: unixNow });
const handle = createHandler(store, {
  corsOrigin: config.corsOrigin,
  cluster: config.cluster,
  history,
  hidden,
  names,
  price,
  now: unixNow,
  entriesSwitch: config.entriesSwitch,
  indexer: cachedIndexer(createIndexerProxy(config.indexerUrl), { ttlMs: config.indexerCacheMs }),
  icons: createIconsProxy(config.iconsUrl, { trustCf: config.trustCfConnectingIp, tunnelSecret: config.tunnelSecret }),
  labels,
  potOpenings,
  crumbs: createCrumbsProxy(config.ledgerUrl, {
    trustCf: config.trustCfConnectingIp,
    tunnelSecret: config.tunnelSecret,
  }),
  // Sprint 38: the keyed API only with API_KEYS_ENABLED=on; off, it is not built and its paths are unknown paths.
  keyed: keyed.enabled
    ? createKeyedHandler({
        ...{ store, labels, ledger: createKeyLedger(config.ledgerUrl, keyed.secret) },
        ...{
          prepare: sdkPrepare(config.rpcUrl, calls),
          trustCf: config.trustCfConnectingIp,
          tunnelSecret: config.tunnelSecret,
        },
      })
    : undefined,
});

// The hardening of 2026-11-17: the rate limit before every route, the cache policy after it.
const gate = createVisitorGate({
  settings: config.gate,
  trustCf: config.trustCfConnectingIp,
  tunnelSecret: config.tunnelSecret,
  cors: config.corsOrigin,
  keyed: keyed.enabled,
});
setInterval(() => gate.sweep(), 10_000);
const serve = createEdge(gate, handle, config.corsOrigin);

// development: false whatever NODE_ENV says, so no error page can ever show a stack trace (the security review, M1/M2).
Bun.serve({
  hostname: config.host,
  port: config.port,
  fetch: (request, server) => serve(request, server.requestIP(request)?.address ?? null),
  development: false,
});
console.log(
  JSON.stringify({
    ts: new Date().toISOString(),
    event: "start",
    host: config.host,
    port: config.port,
    tunnelSecret: config.tunnelSecret !== null,
    keys: keyed.enabled,
  }),
);

const log = (fields: Record<string, unknown>) =>
  console.log(JSON.stringify({ ts: new Date().toISOString(), ...fields }));
const pause = () => new Promise((done) => setTimeout(done, config.refreshMs));
setInterval(() => {
  const [counts, own] = [calls.take(), historyCalls.take()];
  if (counts || own) log({ event: "rpc-minute", counts: counts ?? {}, ...(own ? { history: own } : {}) });
}, 60_000).unref();

/** The campaign snapshot, which the site's lists and entry panel depend on: never waits for the history. */
async function snapshotLoop() {
  for (;;) {
    await store.refresh();
    ticks.fire(); // the history loop's turn, never awaited
    await labels.refresh();
    await potOpenings.refresh();
    const snap = store.current();
    log({
      event: store.lastError() ? "refresh-error" : "refresh",
      error: store.lastError(),
      campaigns: snap?.rows.length ?? null,
      asOfSlot: snap ? snap.asOfSlot.toString() : null,
      labelsError: labels.lastError(),
      potOpeningsError: potOpenings.lastError(),
    });
    await pause();
  }
}

/** The program's history and the hide list, for the leaderboard only, after each snapshot (or every four refresh
 * periods if none comes); the chain only when the gate says so. A failed read keeps what was read; only the error's
 * name is logged (a message can carry the RPC URL), and never a wallet. */
async function historyLoop() {
  for (;;) {
    hidden.refresh();
    names.refresh();
    if (historyGate.due(history)) {
      const error = await history.refresh().then(
        () => null,
        (caught: unknown) => (caught instanceof Error ? caught.name : "Error"),
      );
      historyGate.ran();
      log({
        event: error ? "history-error" : "history",
        error,
        events: history.events().length,
        complete: history.complete(),
        skipped: history.skipped(),
        hidden: hidden.current().size,
        hiddenError: hidden.lastError(),
      });
    }
    await ticks.next(config.refreshMs * 4);
  }
}

/** The display price, every API_PRICE_REFRESH_MS: its source and a named error. */
async function priceLoop() {
  for (;;) {
    await price.refresh();
    log({
      event: price.lastError() ? "price-error" : "price",
      source: price.current()?.source ?? null,
      error: price.lastError(),
    });
    await new Promise((done) => setTimeout(done, config.priceRefreshMs));
  }
}

void snapshotLoop();
void historyLoop();
void priceLoop();
