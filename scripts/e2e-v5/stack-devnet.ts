/**
 * Purpose: the supervisor of the local stack against devnet (Sprint 36, lane s36e), the one process of the stack's
 *          systemd unit in that mode: no Surfpool; it reads the keyed RPC from its 0600 file again (inside the unit,
 *          through the unit's own address filter), checks that the RPC still answers the genesis hash the preflight
 *          saw (devnet-preflight.ts), writes the house opener's schedule, then starts the services against devnet
 *          (devnet-services.ts) and, once stack.sh has built the site and written `site.go`, the site; it writes `chain-ready`,
 *          `ready` and `children.json` for `stack.sh status`, and on SIGTERM stops every child it started.
 * Version: 0.1.0
 * Sprint:  36 (pre-beta verification), lane s36e
 *
 * The house schedule is empty unless STACK_HOUSE_SCHEDULE names one [PROP]: a house opening on devnet spends the
 * house opener's SOL, so it is opened only on purpose. Run by stack.sh only (STACK_RUN, the run's folder).
 */
import type { ChildProcess } from "node:child_process";
import { randomBytes } from "node:crypto";
import { copyFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

import { readRpcUrlFile, redactRpc } from "../deploy/rpc-url";
import { connect } from "../validator/rpc";
import { devnetServices } from "./devnet-services";
import { PORTS, runDir } from "./ports";
import { startService, type Service } from "./services";

const dir = runDir();
const log = (line: string) => console.log(`${new Date().toISOString()} ${redactRpc(line)}`);
const sleep = (ms: number) => new Promise((done) => setTimeout(done, ms));
mkdirSync(join(dir, "logs"), { recursive: true });

const children = new Map<string, ChildProcess>();
const stopAll = () => {
  for (const child of children.values()) if (child.exitCode === null) child.kill("SIGTERM");
};
for (const signal of ["SIGTERM", "SIGINT"] as const)
  process.on(signal, () => {
    log(`${signal}: stopping every child`);
    stopAll();
    setTimeout(() => process.exit(0), 1_500);
  });

async function healthy(url: string, ms = 120_000): Promise<boolean> {
  const until = Date.now() + ms;
  while (Date.now() < until) {
    if (
      await fetch(url).then(
        (r) => r.status < 500,
        () => false,
      )
    )
      return true;
    await sleep(1_000);
  }
  return false;
}

const HEALTH: Record<string, string> = {
  indexer: `http://127.0.0.1:${PORTS.indexer}/healthz`,
  api: `http://127.0.0.1:${PORTS.api}/api/v1/health`,
  keeper: `http://127.0.0.1:${PORTS.keeper}/healthz`,
  house: `http://127.0.0.1:${PORTS.house}/healthz`,
  relay: `http://127.0.0.1:${PORTS.relay}/healthz`,
  ledger: `http://127.0.0.1:${PORTS.ledger}/healthz`,
  site: `http://127.0.0.1:${PORTS.site}/`,
};

const writeChildren = () => {
  const rows = [...children].map(([name, c]) => ({ name, pid: c.pid, alive: c.exitCode === null && !c.killed }));
  writeFileSync(join(dir, "children.json"), `${JSON.stringify({ surfpool: null, rows }, null, 2)}\n`);
};

function launch(s: Service) {
  const child = startService(dir, s);
  children.set(s.name, child);
  child.on("exit", (code, signal) => log(`${s.name} exited (${code ?? signal})`));
  writeChildren();
}

type Plan = { standin: boolean; genesis: string; urlFile: string; keysDir: string; keeperKey: string };
const plan = JSON.parse(readFileSync(join(dir, "devnet.json"), "utf8")) as Plan & { addresses: Record<string, string> };
try {
  const url = readRpcUrlFile(plan.urlFile);
  const genesis = await connect(url, plan.standin ? null : "devnet").call<string>("getGenesisHash");
  if (genesis !== plan.genesis) throw new Error(`the RPC now answers genesis ${genesis}, not ${plan.genesis}`);
  log(
    `${plan.standin ? "STAND-IN (a local Surfpool, not devnet)" : "devnet"}, genesis ${genesis}, from inside the unit`,
  );
  const schedule = process.env.STACK_HOUSE_SCHEDULE?.trim();
  if (schedule) copyFileSync(schedule, join(dir, "house-schedule.json"));
  else writeFileSync(join(dir, "house-schedule.json"), `${JSON.stringify({ version: 1, items: [] }, null, 2)}\n`);
  log(`house schedule: ${schedule ? `copied from ${schedule}` : "empty (STACK_HOUSE_SCHEDULE names one)"}`);
  const token = () => randomBytes(32).toString("hex");
  const tokens = { indexer: token(), ledgerPanel: token(), ledgerAdmin: token(), session: token() };
  const services = devnetServices({ ...plan, dir, url }, tokens);
  for (const s of services.filter((s) => s.name !== "site")) {
    launch(s);
    log(`${s.name}: ${(await healthy(HEALTH[s.name]!)) ? "healthy" : "NOT healthy"} on 127.0.0.1:${s.port}`);
  }
  writeFileSync(join(dir, "chain-ready"), `${new Date().toISOString()}\n`);
  while (!existsSync(join(dir, "site.go"))) await sleep(1_000);
  launch(services.find((s) => s.name === "site")!);
  log(`site: ${(await healthy(HEALTH.site!, 180_000)) ? "healthy" : "NOT healthy"} on 127.0.0.1:${PORTS.site}`);
  writeFileSync(join(dir, "ready"), `${new Date().toISOString()}\n`);
} catch (error) {
  log(`stopped: ${error instanceof Error ? error.message : String(error)}`);
  stopAll();
  process.exit(1);
}
for (;;) {
  await sleep(2_000);
  writeChildren();
}
