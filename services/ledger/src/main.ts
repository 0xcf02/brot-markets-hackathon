/**
 * Purpose: the ledger service's entry point (V5-PROGRAM-SPEC 1.0 §9.1, §9.2; Sprint 31): opens (creating on the first
 *          start) its domain files in LEDGER_DATA_DIR, each refused if it is not that domain's; serves `/healthz` and
 *          the team's private price routes on its loopback port (server.ts); and records SOL/USD every
 *          LEDGER_PRICE_POLL_MS from its source (prices/), unless the source is `off`. The payout ledgers are the
 *          commands' (scripts/payouts/), which a person runs; the service never prepares, signs or sends a payout and
 *          holds no key that can move money (A-1). Logs one JSON line per price read that wrote or failed, with names
 *          and counts only, never a URL, a key or a wallet.
 * Version: 0.0.1
 * Sprint:  31 (the ledger service)
 *
 * Run: LEDGER_DATA_DIR=/path/outside/repo LEDGER_PRICE_RPC_URL=... bun services/ledger/src/main.ts
 */
import { mkdirSync } from "node:fs";
import { rpcFor } from "@brot/sdk/read";

import { loadLedgerConfig } from "./config";
import { BD, CRUMBS, fileOf, LEVAIN, PRICES, SPONSORS } from "./domains";
import { createPriceRecorder } from "./prices/recorder";
import { chainSource, hermesSource, type PriceSource } from "./prices/sources";
import { createLedgerHandler, serveLedger } from "./server";
import { openDomain } from "./store";

const config = loadLedgerConfig();
mkdirSync(config.dataDir, { recursive: true, mode: 0o700 });
const kept = [
  { file: "prices.sqlite", spec: PRICES },
  { file: "bd.sqlite", spec: BD },
  { file: "sponsors.sqlite", spec: SPONSORS },
  { file: "crumbs.sqlite", spec: CRUMBS },
  { file: "levain.sqlite", spec: LEVAIN },
].map(({ file, spec }) => ({ file, spec, store: openDomain(fileOf(config.dataDir, file), spec) }));
const prices = kept[0]!.store;
const log = (fields: Record<string, unknown>) =>
  console.log(JSON.stringify({ ts: new Date().toISOString(), ...fields }));

const source: PriceSource | null =
  config.priceSource === "chain"
    ? chainSource(rpcFor(config.priceRpcUrl!), config.timeoutMs)
    : config.priceSource === "hermes"
      ? hermesSource({ url: config.hermesUrl, apiKey: config.hermesApiKey!, timeoutMs: config.timeoutMs })
      : null;
const recorder = source ? createPriceRecorder(prices, source) : null;

serveLedger(
  createLedgerHandler({
    prices,
    domains: () => kept.map((k) => ({ domain: k.spec.name, file: k.file, version: k.spec.version })),
    recorder: () => recorder?.state() ?? null,
    adminToken: config.adminToken,
  }),
  { hostname: config.host, port: config.port },
);
log({
  event: "start",
  listen: `${config.host}:${config.port}`,
  priceSource: config.priceSource,
  pollMs: config.pricePollMs,
});

if (recorder)
  for (;;) {
    const r = await recorder.record();
    if (r.written || r.error) log({ event: r.error ? "price-error" : "price", error: r.error });
    await Bun.sleep(config.pricePollMs);
  }
