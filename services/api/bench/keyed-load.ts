/**
 * Purpose: the loopback measurement behind the keyed API's limits (Sprint 38; keyed/limits.ts): the read API with keys
 *          on (limits lifted) and the real ledger `use` route over a WAL file on disk, on ports 4290 and 4291 (the
 *          ports this lane may use), a snapshot of 200 campaigns, and a load generator in its own process, so the
 *          servers' CPU time is measured apart from the client's. Per workload: requests per second, p50 and p99 in
 *          milliseconds, and the servers' CPU milliseconds per request (the API and the ledger together, as they would
 *          share the server). No chain, no RPC, no key that exists anywhere else: every key is made here and dropped.
 * Version: 0.1.0
 * Sprint:  38 (the open API with keys, built switched off)
 *
 * Run: bun services/api/bench/keyed-load.ts [seconds per workload, default 8] [concurrency, default 8]
 */
import { randomBytes } from "node:crypto";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { ACCOUNT_LEN, getCampaignDecoder, Outcome, Status, type Campaign } from "@brot/sdk/read";

import { issueKey } from "../../ledger/src/keys/book";
import { createKeyUseRoute } from "../../ledger/src/keys/routes";
import { KEYS } from "../../ledger/src/keys/schema";
import { openDomain } from "../../ledger/src/store";
import { keyHash } from "../src/keyed/key";
import { createKeyLedger } from "../src/keyed/ledger";
import { createKeyedHandler } from "../src/keyed/routes";
import { createHandler } from "../src/routes";
import type { Snapshot } from "../src/snapshot";

const [API_PORT, LEDGER_PORT] = [4290, 4291];
const KEY = `brot_00000000beef_${"B".repeat(43)}`;
const SECRET = randomBytes(32).toString("hex"); // made here, dropped at the end

async function load(path: string, seconds: number, concurrency: number, key: string | null) {
  const until = performance.now() + seconds * 1_000;
  const times: number[] = [];
  const statuses: Record<number, number> = {};
  const worker = async () => {
    while (performance.now() < until) {
      const t = performance.now();
      const r = await fetch(`http://127.0.0.1:${API_PORT}${path}`, {
        headers: key ? { authorization: `Bearer ${key}` } : {},
      });
      await r.arrayBuffer();
      times.push(performance.now() - t);
      statuses[r.status] = (statuses[r.status] ?? 0) + 1;
    }
  };
  await Promise.all(Array.from({ length: concurrency }, worker));
  times.sort((a, b) => a - b);
  const at = (q: number) => times[Math.min(times.length - 1, Math.floor(q * times.length))]!.toFixed(2);
  console.log(
    JSON.stringify({
      path,
      n: times.length,
      perSecond: Math.round(times.length / seconds),
      p50: at(0.5),
      p99: at(0.99),
      statuses,
    }),
  );
}

if (process.argv[2] === "load") {
  const [, , , path, seconds, concurrency, key] = process.argv;
  await load(path!, Number(seconds), Number(concurrency), key === "-" ? null : key!);
  process.exit(0);
}

const [seconds, concurrency] = [Number(process.argv[2] ?? 8), Number(process.argv[3] ?? 8)];
const dir = mkdtempSync(join(tmpdir(), "brot-keyed-bench-"));
const keys = openDomain(join(dir, "keys.sqlite"), KEYS);
const now = () => Math.floor(Date.now() / 1_000);
issueKey(
  keys,
  {
    ...{
      purpose: "keys.issue",
      wallet: "8dCZPE6AkzS3k6eWnJh8MgGrDCbsYBqXukvXKPejqzmm",
      cluster: "devnet",
      subject: "00000000beef",
    },
    ...{
      payload: { hash: keyHash(KEY), label: "bench", contact: null, quota_daily: 100_000 },
      issuedAt: now(),
      nonce: "0".repeat(32),
    },
  },
  now(),
);
const use = createKeyUseRoute({ store: keys, now }, SECRET, 1_000_000);
const ledger = Bun.serve({ hostname: "127.0.0.1", port: LEDGER_PORT, fetch: (r) => use(r, new URL(r.url)) });

const zero = getCampaignDecoder().decode(new Uint8Array(ACCOUNT_LEN.campaign));
const rows = Array.from({ length: 200 }, (_, i) => {
  const address = `${"1".repeat(30)}${"23456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz"[i % 57]}${"23456789"[Math.floor(i / 57)]}`;
  const campaign = {
    ...zero,
    id: BigInt(i + 1),
    status: Status.Open,
    outcome: Outcome.Unresolved,
    poolYes: 10n ** 9n,
  } as Campaign;
  return {
    address,
    campaign,
    view: { state: "Open", closedBecause: null, contested: false, reviewEndsAt: null, windowEnded: false },
  };
});
const snap = {
  takenAt: "",
  asOfSlot: 1n,
  chain: { slot: 1n, epoch: 1n, unixTimestamp: 1n },
  rows,
  sponsors: new Map(),
} as unknown as Snapshot;
const store = { current: () => snap, lastError: () => null, refresh: async () => {} };
const big = { count: 10_000_000, windowMs: 60_000, maxKeys: 10_000, overflowBuckets: 1_024 };
const keyed = createKeyedHandler({
  ...{
    store,
    ledger: createKeyLedger(`http://127.0.0.1:${LEDGER_PORT}`, SECRET),
    prepare: () => Promise.reject(new Error("none")),
  },
  limits: {
    perAddress: big,
    perNetwork: big,
    preAuth: big,
    perKey: big,
    joinsPerKey: big,
    total: big,
    joinsTotal: big,
    joinsInFlight: 4,
    joinTimeoutMs: 1_000,
    ledgerPerSecond: 1_000_000,
  },
});
const handle = createHandler(store, { corsOrigin: "*", cluster: "devnet", keyed });
const api = Bun.serve({
  hostname: "127.0.0.1",
  port: API_PORT,
  fetch: (r, s) => handle(r, s.requestIP(r)?.address ?? null),
});

const workloads: [string, string][] = [
  ["/api/v1/campaigns?limit=50", "-"],
  ["/api/v1/keyed/campaigns?limit=50", KEY],
  ["/api/v1/keyed/pools?limit=50", KEY],
  [`/api/v1/keyed/campaigns/${rows[7]!.address}`, KEY],
  ["/api/v1/keyed/pools", `brot_00000000dead_${"C".repeat(43)}`],
];
for (const [path, key] of workloads) {
  const before = process.cpuUsage();
  const child = Bun.spawn(
    [process.execPath, import.meta.path, "load", path, String(seconds), String(concurrency), key],
    {
      stdout: "pipe",
    },
  );
  const line = (await new Response(child.stdout).text()).trim();
  const cpu = process.cpuUsage(before);
  const r = JSON.parse(line) as { n: number };
  console.log(JSON.stringify({ ...r, serverCpuMsPerRequest: ((cpu.user + cpu.system) / 1_000 / r.n).toFixed(3) }));
}
const counted = keys.db.query("SELECT SUM(count) AS n FROM usage").get() as { n: number };
console.log(JSON.stringify({ usageRowsCounted: counted.n }));
api.stop(true);
ledger.stop(true);
keys.close();
rmSync(dir, { recursive: true, force: true });
