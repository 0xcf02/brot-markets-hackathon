/**
 * Purpose: the v5 stack's supervisor (Sprint 36 lane s36b), the one process of the `bt-s36b-stack` systemd unit that
 *          stack.sh starts (one memory ceiling, loopback only): the offline surfnet with brot-markets, the run's keys and
 *          the initialized config (world.ts), a house-opening schedule on a local mint, then the services (services.ts)
 *          and, once stack.sh has built the site and written `site.go`, the site itself. It keeps the price accounts
 *          fresh, applies the keeper mode the pass writes to `keeper-mode` ("resolve" or "settle"), writes `ready` and
 *          `children.json` for `stack.sh status`, and on SIGTERM stops every child it started, and nothing else.
 * Version: 0.1.0
 * Sprint:  36 (pre-beta verification), lane s36b
 *
 * Run by stack.sh only: STACK_RUN (the run's folder name under ~/.cache/bt-qa) and STACK_MODE (off or on).
 */
import type { ChildProcess } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

import { generateKeyPairSigner } from "@solana/kit";
import { SPL_TOKEN_PROGRAM_ID } from "@brot/sdk/read";

import { clock, rentFor } from "../validator/rpc";
import { setAccount } from "../validator/surfnet";
import { installProgram, keepPricesFresh, startSurfnet } from "./chain";
import { mintBytes } from "./mint";
import { PORTS, runDir } from "./ports";
import { servicesOf, startService, type Service } from "./services";
import { initialize, makeKeys, writeWorld, type World } from "./world";

const dir = runDir();
const mode = process.env.STACK_MODE === "on" ? "on" : "off";
const log = (line: string) => console.log(`${new Date().toISOString()} ${line}`);
const sleep = (ms: number) => new Promise((done) => setTimeout(done, ms));
mkdirSync(join(dir, "logs"), { recursive: true });

const children = new Map<string, ChildProcess>();
let surfnet: ChildProcess | null = null;
const stopAll = () => {
  for (const child of children.values()) if (child.exitCode === null) child.kill("SIGTERM");
  if (surfnet && surfnet.exitCode === null) surfnet.kill("SIGKILL");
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
    await sleep(500);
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

function launch(s: Service) {
  const child = startService(dir, s);
  children.set(s.name, child);
  child.on("exit", (code, signal) => log(`${s.name} exited (${code ?? signal})`));
  writeChildren();
}

function writeChildren() {
  const rows = [...children].map(([name, c]) => ({ name, pid: c.pid, alive: c.exitCode === null && !c.killed }));
  writeFileSync(join(dir, "children.json"), `${JSON.stringify({ surfpool: surfnet?.pid, rows }, null, 2)}\n`);
}

/** A house-opening schedule on a local mint (SupplyAtMost, a NO unless someone burns), one period a day. */
async function houseSchedule(rpc: Parameters<typeof clock>[0]): Promise<string> {
  const mint = (await generateKeyPairSigner()).address;
  const supply = 1_000_000_000_000_000n;
  await setAccount(rpc, mint, {
    lamports: await rentFor(rpc, 82),
    data: mintBytes(supply),
    owner: SPL_TOKEN_PROGRAM_ID,
  });
  const now = (await clock(rpc)).unixTimestamp;
  const start = Number(((now + 900n) / 300n) * 300n); // due 15 minutes after the stack starts
  const item = { name: "house-burn", kind: "SupplyAtMost", direction: "Above", metric_account: mint };
  const schedule = {
    version: 1,
    items: [{ ...item, target: String(supply / 2n), start_at: start, every_secs: 86_400, duration_secs: 172_800 }],
  };
  writeFileSync(join(dir, "house-schedule.json"), `${JSON.stringify(schedule, null, 2)}\n`);
  return mint;
}

const chain = await startSurfnet(join(dir, "surfpool"));
surfnet = chain.child;
const { rpc } = chain;
log(`surfpool ${chain.version} (sha256 ${chain.binarySha256}) on 127.0.0.1:${PORTS.rpc}, offline`);
const keys = await makeKeys(rpc, join(dir, "keys"));
const programSha256 = await installProgram(rpc, keys["upgrade-authority"]!.address);
log(`brot-markets installed (sha256 ${programSha256})`);
const init = await initialize(rpc, keys, mode);
log(
  `config initialized: features ${init.featuresEnabled}, kinds ${init.kindsEnabled}, usdc ${init.usdcMint ?? "none"}`,
);
const houseMint = await houseSchedule(rpc);
const world: World = {
  ...{ run: process.env.STACK_RUN!, mode, keysDir: join(dir, "keys"), ...init },
  addresses: { ...Object.fromEntries(Object.entries(keys).map(([n, s]) => [n, s.address])), "house-mint": houseMint },
  genesisHash: await rpc.call<string>("getGenesisHash"),
};
writeWorld(dir, { ...world, ...{ programSha256 } } as World);
const modeFile = join(dir, "keeper-mode");
let keeperMode: "resolve" | "settle" =
  existsSync(modeFile) && readFileSync(modeFile, "utf8").trim() === "resolve" ? "resolve" : "settle";
const services = servicesOf(dir, world, keeperMode);
for (const s of services.filter((s) => s.name !== "site")) {
  launch(s);
  log(`${s.name}: ${(await healthy(HEALTH[s.name]!)) ? "healthy" : "NOT healthy"} on 127.0.0.1:${s.port}`);
}
writeFileSync(join(dir, "keeper-mode.applied"), `${keeperMode}\n`);
writeFileSync(join(dir, "chain-ready"), `${new Date().toISOString()}\n`);
void keepPricesFresh(rpc, log);

while (!existsSync(join(dir, "site.go"))) await sleep(1_000);
launch(services.find((s) => s.name === "site")!);
log(`site: ${(await healthy(HEALTH.site!, 180_000)) ? "healthy" : "NOT healthy"} on 127.0.0.1:${PORTS.site}`);
writeFileSync(join(dir, "ready"), `${new Date().toISOString()}\n`);

for (;;) {
  await sleep(2_000);
  writeChildren();
  const wanted = existsSync(modeFile) ? readFileSync(modeFile, "utf8").trim() : keeperMode;
  if ((wanted === "resolve" || wanted === "settle") && wanted !== keeperMode) {
    keeperMode = wanted;
    const keeper = services.find((s) => s.name === "keeper")!;
    keeper.env.KEEPER_SETTLE = keeperMode === "settle" ? "on" : "off";
    const old = children.get("keeper");
    if (old && old.exitCode === null) {
      old.kill("SIGTERM");
      await new Promise((done) => old.once("exit", done));
    }
    launch(keeper);
    const ok = await healthy(HEALTH.keeper!);
    writeFileSync(join(dir, "keeper-mode.applied"), `${keeperMode}\n`);
    log(`keeper restarted in ${keeperMode} mode: ${ok ? "healthy" : "NOT healthy"}`);
  }
}
