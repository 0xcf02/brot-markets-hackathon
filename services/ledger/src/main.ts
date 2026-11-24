/**
 * Purpose: the ledger service's entry point (V5-PROGRAM-SPEC 1.0 §9.1, §9.2; Sprint 31): opens (creating on the first
 *          start) its domain files in LEDGER_DATA_DIR, each refused if it is not that domain's; for the chain source,
 *          checks the RPC's genesis hash against LEDGER_CLUSTER first, as the keeper does (keeper/src/cluster-check.ts;
 *          the fix round), so a mistyped URL never records another cluster's price; serves /healthz and the team's
 *          private price routes on its loopback port (server.ts); and records SOL/USD every LEDGER_PRICE_POLL_MS from
 *          its source (prices/), unless the source is `off`. Once the recorder has written no new row for 120 s it
 *          writes a `ledger_price_stale` alert line on the journal (the keeper's alerter, de-duplicated; runbook
 *          deploy/vps/runbooks/ledger-price-stale.md). The payout ledgers are the commands' (scripts/payouts/), which a
 *          person runs; the service never prepares, signs or sends a payout and holds no key that can move money (A-1).
 *          Logs one JSON line per price read that wrote or failed, with names and counts only, never a URL, a key or a
 *          wallet. Since Sprint 32, with LEDGER_INDEXER_PATH (the indexer's file, opened read-only and refused unless
 *          built from LEDGER_CLUSTER; how the server shares it is G-server's), the Crumbs routes (crumbs/routes.ts),
 *          which log nothing; and each domain file bound to LEDGER_CLUSTER (store.ts), another cluster's refused.
 *          Since Sprint 33, the team panel's routes and a BD's own statement (panel/mount.ts), which log nothing.
 *          Since Sprint 38, with LEDGER_KEYS_ENABLED=on only, the API keys' file and routes (keys/mount.ts), mounted
 *          ahead of the panel's, and their hourly purge (counts only on the journal). Since 2026-11-18, with the chain
 *          source, a change of the SOL/USD account wakes the recorder (prices/wake.ts), and the timer is a safety net
 *          (LEDGER_PRICE_SAFETY_MS) while that subscription is live. Since round 3 (2026-11-23) one `rpc-minute` line a
 *          minute counts its RPC calls by method.
 * Version: 0.5.1 (round 3: the call count; 0.5.0, 2026-11-18: the account wake; 0.4.0, Sprint 38: the API keys; 0.3.0,
 *          Sprint 33: the panel's routes)
 * Sprint:  31 (the ledger service); 32; 33; 38
 *
 * Run: LEDGER_DATA_DIR=/path/outside/repo LEDGER_PRICE_RPC_URL_FILE=... bun services/ledger/src/main.ts
 */
import { mkdirSync } from "node:fs";
import { createRpcCalls, rpcFor } from "@brot/sdk/read";

import { createAlerter } from "../../keeper/src/alert";
import { checkCluster } from "../../keeper/src/cluster-check";
import { loadLedgerConfig } from "./config";
import { createCrumbsRoutes } from "./crumbs/routes";
import { BD, CRUMBS, fileOf, LEVAIN, PRICES, SPONSORS } from "./domains";
import { createPriceRecorder, PRICE_STALE_SECONDS } from "./prices/recorder";
import { chainSource, hermesSource, type PriceSource } from "./prices/sources";
import { priceSubscriber, startPriceWake } from "./prices/wake";
import { createLedgerHandler, serveLedger } from "./server";
import { mountKeys } from "./keys/mount";
import { mountPanel } from "./panel/mount";
import { openIndexer } from "./statements/facts";
import { openDomain } from "./store";

const config = loadLedgerConfig();
const log = (fields: Record<string, unknown>) =>
  console.log(JSON.stringify({ ts: new Date().toISOString(), ...fields }));

// Round 3: the chain source's calls by method, one `rpc-minute` line a minute.
const calls = createRpcCalls();
setInterval(() => {
  const counts = calls.take();
  if (counts) log({ event: "rpc-minute", counts });
}, 60_000).unref();

let source: PriceSource | null = null;
if (config.priceSource === "chain") {
  const rpc = rpcFor(config.priceRpcUrl!, calls);
  try {
    await checkCluster(rpc, config.cluster, config.timeoutMs, "LEDGER_CLUSTER");
  } catch (caught) {
    log({
      event: "refused",
      error: caught instanceof Error && caught.name === "ClusterMismatch" ? caught.message : "the genesis read failed",
    });
    process.exit(1);
  }
  source = chainSource(rpc, config.timeoutMs);
} else if (config.priceSource === "hermes")
  source = hermesSource({ url: config.hermesUrl, apiKey: config.hermesApiKey!, timeoutMs: config.timeoutMs });

mkdirSync(config.dataDir, { recursive: true, mode: 0o700 });
const kept = [
  { file: "prices.sqlite", spec: PRICES },
  { file: "bd.sqlite", spec: BD },
  { file: "sponsors.sqlite", spec: SPONSORS },
  { file: "crumbs.sqlite", spec: CRUMBS },
  { file: "levain.sqlite", spec: LEVAIN },
].map(({ file, spec }) => ({
  ...{ file, spec },
  store: openDomain(fileOf(config.dataDir, file), spec, { cluster: config.cluster }), // bound to LEDGER_CLUSTER
}));
const prices = kept[0]!.store;
const recorder = source ? createPriceRecorder(prices, source) : null;
const alerter = createAlerter();
const indexer = config.indexerPath === null ? null : openIndexer(config.indexerPath, config.cluster);
const crumbs =
  indexer === null
    ? null
    : createCrumbsRoutes({
        ...{ indexer, prices, crumbs: kept[3]!.store },
        cluster: config.cluster,
        now: () => Math.floor(Date.now() / 1_000),
      });
const files = { bd: kept[1]!.store, sponsors: kept[2]!.store, levain: kept[4]!.store };
const panel = mountPanel({ config, files, prices, crumbs: kept[3]!.store, indexer });
// Sprint 38: the API keys, only with LEDGER_KEYS_ENABLED=on; their prefix is the panel's plus `keys/`, so it goes first.
const keys = mountKeys(config, { log });

serveLedger(
  createLedgerHandler({
    prices,
    domains: () => [
      ...kept.map((k) => ({ domain: k.spec.name, file: k.file, version: k.spec.version })),
      ...keys.domain,
    ],
    recorder: () => recorder?.state() ?? null,
    adminToken: config.adminToken,
  }),
  { hostname: config.host, port: config.port },
  crumbs,
  [...keys.mounted, ...panel],
);
log({
  event: "start",
  listen: `${config.host}:${config.port}`,
  priceSource: config.priceSource,
  cluster: config.cluster,
  pollMs: config.pricePollMs,
  priceWake: config.priceWsUrl !== null && recorder !== null,
  crumbs: crumbs !== null,
  keys: config.keysEnabled,
});

const wake = startPriceWake({
  subscribe: recorder && config.priceWsUrl ? priceSubscriber(config.priceWsUrl) : null,
  signal: new AbortController().signal,
  log,
});
let woke = "start";
if (recorder)
  for (;;) {
    // Round 3: after a notification, its bytes are stored and nothing is read (prices/wake.ts); otherwise one read.
    const given = wake.take();
    const r = await recorder.record(woke === "logs" ? given : []);
    if (r.noteRefused) log({ event: "price-note-refused", error: r.noteRefused });
    if (r.written || r.error) log({ event: r.error ? "price-error" : "price", error: r.error });
    if (r.stale) {
      const s = recorder.state();
      alerter.alert("ledger_price_stale", "sol-usd", {
        ...{ source: s.source, staleSeconds: PRICE_STALE_SECONDS, lastWrittenAt: s.lastWrittenAt },
        lastError: s.lastError,
      });
    }
    woke = await wake.wait(config.pricePollMs, config.priceSafetyMs);
  }
