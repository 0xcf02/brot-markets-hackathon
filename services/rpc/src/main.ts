/**
 * Purpose: brot-rpc's entry point (TP §3.5, T14; Sprint 08). Reads its settings, derives the program's ProgramData
 *          address once (A-8), and serves the relay on the loopback address for the tunnel's `/rpc` route. Calls the
 *          upstream of its own RPC account with a timeout. Sweeps idle buckets and expired answers every ten seconds.
 *          Logs one JSON line a minute with counts by outcome and the budget left, never the upstream URL, an IP, a
 *          header or a parameter.
 *          Since Sprint 37 (lane s37c's fix round), refuses to start when `RELAY_USDC_MINTS` names a mint its upstream's
 *          cluster does not allow (config.ts `mintsProblem`: Circle's USDC only on mainnet).
 *          Since 2026-11-17, each client's and network's daily caps (daily-caps.ts), renewed at UTC midnight by the sweep.
 * Version: 0.3.0 (2026-11-17: the daily caps; 0.2.1, Sprint 37 lane s37c: the mints against the cluster)
 * Sprint:  08 (indexer, API, relay and points); 37 (lane s37c); security hardening, 2026-11-17
 *
 * Run: RELAY_UPSTREAM_URL=... bun services/rpc/src/main.ts
 */
import { programDataAddress } from "@brot/sdk/read";

import { loadRelayConfig, mintsProblem } from "./config";
import { createDailyCaps } from "./daily-caps";
import { createBudget, createCache, createLimiter } from "./limits";
import { createListGate } from "./list-gate";
import { createRelay, type Upstream } from "./relay";

const config = loadRelayConfig();
const now = () => Date.now();
const upstream: Upstream = async (body) => {
  const response = await fetch(config.upstreamUrl, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body,
    signal: AbortSignal.timeout(config.upstreamTimeoutMs),
  });
  return { status: response.status, text: await response.text() };
};

// The fix round (red team 4): a mint list is checked against the upstream's cluster before anything is served.
if (config.usdcMints.size > 0) {
  const body = JSON.stringify({ jsonrpc: "2.0", id: 1, method: "getGenesisHash", params: [] });
  const genesis = await upstream(body)
    .then((r) => (JSON.parse(r.text) as { result?: unknown }).result)
    .then((g) => (typeof g === "string" ? g : null))
    .catch(() => null);
  const problem = mintsProblem(genesis, config.usdcMints);
  if (problem) {
    console.error(problem);
    process.exit(1);
  }
}

const counts = new Map<string, number>();
const budget = createBudget({ daily: config.dailyBudget, now });
const limiter = createLimiter({ ratePerSecond: config.ratePerSecond, burst: config.burst, now });
// One IPv6 /48 may hold eight clients' worth at once, never 65,536 fresh /64 buckets (the security review, M3).
const area = createLimiter({ ratePerSecond: config.ratePerSecond * 8, burst: config.burst * 8, now });
const cache = createCache(now);
const lists = createListGate(now);
const caps = createDailyCaps({ caps: config.dailyCaps, now });
const relay = createRelay({
  config,
  programData: (await programDataAddress()).toString(),
  upstream,
  limiter,
  area,
  budget,
  caps,
  cache,
  lists,
  count: (outcome) => counts.set(outcome, (counts.get(outcome) ?? 0) + 1),
});

// No development error page whatever NODE_ENV says (M1); the socket's limit is the handler's own 8 KB (L2).
Bun.serve({
  hostname: config.host,
  port: config.port,
  fetch: relay,
  maxRequestBodySize: config.bodyMax,
  development: false,
});
const log = (fields: Record<string, unknown>) =>
  console.log(JSON.stringify({ ts: new Date().toISOString(), ...fields }));
log({
  event: "start",
  host: config.host,
  port: config.port,
  geoBlock: config.geoBlock.size,
  // Without it, any local process can pose as a visitor: set it before the tunnel's /rpc route opens (M4).
  tunnelSecret: config.tunnelSecret !== null,
});

// R1 of the legal review: a visitor's IP leaves memory about a minute after its last call, busy or quiet.
setInterval(() => {
  limiter.sweep();
  area.sweep();
  lists.sweep();
  cache.sweep();
  caps.sweep();
}, 10_000);

setInterval(() => {
  if (counts.size === 0) return;
  log({ event: "minute", counts: Object.fromEntries(counts), budgetLeft: budget.left() });
  counts.clear();
}, 60_000);
