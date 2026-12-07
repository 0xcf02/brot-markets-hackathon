/**
 * Purpose: start and stop a local OFFLINE Surfpool surfnet for the ops rehearsals: no datasource (`--offline`),
 *          bound to 127.0.0.1 on two free ports in 4200-4299, run from its own temporary directory with HOME
 *          inside it, the binary's version and SHA-256 recorded, killed on exit.
 * Version: 0.3.0 (Sprint 58: one exit listener for every world, ./exit-guard.ts; 0.2.0, Sprint 56: the surfnet that answers is checked to be this run's)
 * Sprint:  05 (SDK and the devnet cycle), lane OPS; 56; 58
 *
 * Why Surfpool and not `solana-test-validator`: the prebuilt test validator of Solana CLI 3.1.10 stops at start
 * on this development machine ("Incompatible CPU detected: missing AVX2 support", an i5-3210M), and the sprint
 * file accepts either (Sprint 05, "a real validator (Surfpool or solana-test-validator)"). Surfpool still checks
 * for a newer version of itself at start (cloud.txtx.run); `isolate.ts` runs the whole rehearsal in a network
 * namespace with loopback only, and a run without it sends the check to a closed loopback proxy (OFFLINE_ENV),
 * so nothing leaves the machine either way.
 */
import { spawn, spawnSync, type ChildProcess } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdirSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { stopAtExit } from "./exit-guard";
import { ownsPort } from "./port-owner";
import { connect, type Rpc } from "./rpc";

const PORT_FIRST = 4200;
const PORT_LAST = 4299;
const HEALTH_TIMEOUT_MS = 60_000;

export type Surfnet = { rpc: Rpc; version: string; binarySha256: string; log: () => string; stop: () => void };

const alive = (child: ChildProcess) => child.exitCode === null && child.signalCode === null;
const sleep = (ms: number) => new Promise((done) => setTimeout(done, ms));

/** A port in 4200-4299 nothing listens on now, other than `skip`; the scan starts at a place of this process's own (by its pid). */
async function freePort(skip: number[]): Promise<number> {
  const span = PORT_LAST - PORT_FIRST + 1;
  for (let i = 0; i < span; i++) {
    const port = PORT_FIRST + ((process.pid + i) % span);
    if (skip.includes(port)) continue;
    const free = await new Promise<boolean>((done) => {
      const server = createServer();
      server.once("error", () => done(false));
      server.listen(port, "127.0.0.1", () => server.close(() => done(true)));
    });
    if (free) return port;
  }
  throw new Error(`no free port in ${PORT_FIRST}-${PORT_LAST}`);
}

/**
 * Surfpool 1.5.0 asks cloud.txtx.run for the latest version at every start, with `--offline`, `--ci` and every other flag (measured
 * by routing its proxy variables to a loopback listener: one `CONNECT cloud.txtx.run:443` each time; no flag or variable turns it off).
 * Its child therefore gets a proxy on a CLOSED loopback port (the discard port) for every protocol, and loopback itself exempt: the
 * request is refused on this machine, so a run without the network namespace (`--no-isolation`) sends nothing off it either.
 */
const NO_NETWORK = "http://127.0.0.1:9";
const OFFLINE_ENV = {
  ...{ HTTPS_PROXY: NO_NETWORK, HTTP_PROXY: NO_NETWORK, ALL_PROXY: NO_NETWORK },
  ...{ https_proxy: NO_NETWORK, http_proxy: NO_NETWORK, all_proxy: NO_NETWORK },
  ...{ NO_PROXY: "127.0.0.1,localhost", no_proxy: "127.0.0.1,localhost" },
};
const START_ATTEMPTS = 4;

/** Starts an offline surfnet; `slotMs` is its slot time (Surfpool's default, 400 ms, unless given). A port taken between the check and the bind is retried. */
export async function startOfflineSurfnet(binary = process.env.SURFPOOL_BIN ?? "surfpool", slotMs = 400) {
  const versionOut = spawnSync(binary, ["--version"], { encoding: "utf8" });
  const version = /surfpool (\d+\.\d+\.\d+)/.exec(versionOut.stdout ?? "")?.[1];
  if (!version) throw new Error(`cannot run ${binary} --version (${versionOut.error?.message ?? versionOut.stdout})`);
  const path = spawnSync("sh", ["-c", `command -v ${binary}`], { encoding: "utf8" }).stdout.trim();
  const binarySha256 = createHash("sha256").update(readFileSync(path)).digest("hex");
  const taken: number[] = [];
  let last = "";
  for (let attempt = 1; attempt <= START_ATTEMPTS; attempt++) {
    const port = await freePort(taken);
    const wsPort = await freePort([...taken, port]);
    taken.push(port, wsPort);
    const started = await tryStart(path, slotMs, port, wsPort);
    if ("surfnet" in started) return { ...started.surfnet, version, binarySha256 } as Surfnet;
    last = started.output;
  }
  throw new Error(
    `surfpool never became healthy in ${START_ATTEMPTS} attempts (ports ${taken.join(", ")} tried)\n${last}`,
  );
}

/** One start on `port` and `wsPort`: a healthy surfnet, or the output of a child that died or never answered (the port lost to another process). */
async function tryStart(
  ...[path, slotMs, port, wsPort]: [string, number, number, number]
): Promise<{ surfnet: Omit<Surfnet, "version" | "binarySha256"> } | { output: string }> {
  const dir = mkdtempSync(join(tmpdir(), "brot-ops-surfnet-"));
  mkdirSync(join(dir, "home"));
  const args = ["start", "--offline", "--no-tui", "--no-studio", "--disable-instruction-profiling"];
  args.push("--log-level", "warn", "--no-deploy", "-o", "127.0.0.1", "-p", String(port), "-w", String(wsPort));
  args.push("-q", "0", "-k", join(dir, "no-keypair.json"), "--log-path", join(dir, "logs"), "-t", String(slotMs));
  const env = { ...process.env, ...OFFLINE_ENV, HOME: join(dir, "home"), NO_DNA: "1" };
  const child = spawn(path, args, { cwd: dir, env, stdio: ["ignore", "pipe", "pipe"] });
  let output = "";
  const keep = (chunk: Buffer) => (output = (output + chunk.toString()).slice(-6_000));
  child.stdout?.on("data", keep);
  child.stderr?.on("data", keep);
  let forget = () => {};
  const stop = () => {
    forget(); // a world that closes takes itself off the exit list (./exit-guard.ts)
    if (alive(child)) child.kill("SIGKILL");
    rmSync(dir, { recursive: true, force: true });
  };
  forget = stopAtExit(stop);
  const rpc = connect(`http://127.0.0.1:${port}`);
  const deadline = Date.now() + HEALTH_TIMEOUT_MS;
  while (Date.now() < deadline && alive(child)) {
    if ((await rpc.call<string>("getHealth").catch(() => null)) === "ok") {
      // Healthy is not enough: another run's surfnet may hold the port our child failed to bind (./port-owner.ts).
      if (ownsPort(child.pid, port)) return { surfnet: { rpc, log: () => output, stop } };
      stop();
      return { output: `port ${port} answers, but not from this run's surfnet (another process holds it)\n${output}` };
    }
    await sleep(250);
  }
  stop();
  return { output };
}

/** `surfnet_setAccount` (hex data, as Surfpool 1.5 and 1.6 expect it). */
export async function setAccount(
  rpc: Rpc,
  address: string,
  update: { lamports: bigint; data?: Uint8Array; owner?: string; executable?: boolean },
): Promise<void> {
  const body: Record<string, unknown> = { lamports: Number(update.lamports) };
  if (update.data) body.data = Buffer.from(update.data).toString("hex");
  if (update.owner) body.owner = update.owner;
  if (update.executable !== undefined) body.executable = update.executable;
  await rpc.call("surfnet_setAccount", [address, body]);
}
