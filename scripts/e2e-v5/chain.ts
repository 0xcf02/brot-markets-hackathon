/**
 * Purpose: the local cluster of the v5 stack (Sprint 36 lane s36b): an OFFLINE Surfpool surfnet on 127.0.0.1 at the
 *          stack's ports (RPC and WebSocket at E2E_PORT_BASE and +1, 4300 by default; never 4200-4299, which the shared server and the other
 *          orchestrator use), run from the run's own folder with HOME inside it; brot-markets installed at its declared
 *          id as a loader-v3 program (ProgramData slot 0, an upgrade authority of the run); the captured SOL/USD and
 *          BTC/USD sponsored accounts stamped with the cluster's clock, again every PRICE_EVERY_MS, so openings and joins
 *          always read a fresh price after a time travel. Nothing here reaches any network: the surfnet has no
 *          datasource, and the stack's systemd unit allows loopback only (stack.sh).
 * Version: 0.1.0
 * Sprint:  36 (pre-beta verification), lane s36b
 */
import { spawn, spawnSync, type ChildProcess } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

import { address, getAddressEncoder } from "@solana/kit";
import { BPF_LOADER_UPGRADEABLE_ID, PROGRAM_ID, programDataAddress } from "@brot/sdk/read";

import { connect, rentFor, type Rpc } from "../validator/rpc";
import { setAccount } from "../validator/surfnet";
import { refreshPrices } from "../validator/world";
import { PORTS } from "./ports";

export const PROGRAM_SO = "target/deploy/brot_markets.so";
const PRICE_EVERY_MS = 10_000;
const HEALTH_TIMEOUT_MS = 90_000;

export type Chain = { rpc: Rpc; version: string; binarySha256: string; child: ChildProcess };

const alive = (child: ChildProcess) => child.exitCode === null && child.signalCode === null;
const sleep = (ms: number) => new Promise((done) => setTimeout(done, ms));

/** Starts the surfnet in `dir` (its logs and HOME there), on the stack's two ports; throws with its output's tail. */
export async function startSurfnet(dir: string, binary = process.env.SURFPOOL_BIN ?? "surfpool"): Promise<Chain> {
  const versionOut = spawnSync(binary, ["--version"], { encoding: "utf8" });
  const version = /surfpool (\d+\.\d+\.\d+)/.exec(versionOut.stdout ?? "")?.[1];
  if (!version) throw new Error(`cannot run ${binary} --version`);
  const path = spawnSync("sh", ["-c", `command -v ${binary}`], { encoding: "utf8" }).stdout.trim();
  const binarySha256 = createHash("sha256").update(readFileSync(path)).digest("hex");
  mkdirSync(join(dir, "home"), { recursive: true });
  const args = ["start", "--offline", "--no-tui", "--no-studio", "--disable-instruction-profiling"];
  args.push("--log-level", "warn", "--no-deploy", "-o", "127.0.0.1", "-p", String(PORTS.rpc), "-w", String(PORTS.ws));
  args.push("-q", "0", "-k", join(dir, "no-keypair.json"), "--log-path", join(dir, "logs"), "-t", "400");
  // Surfpool 1.6.0 binds Studio's port even with --no-studio (127.0.0.1:18488 by default): kept on the stack's last port.
  args.push("-s", String(PORTS.studio));
  const env = { ...process.env, HOME: join(dir, "home"), NO_DNA: "1" };
  const child = spawn(path, args, { cwd: dir, env, stdio: ["ignore", "pipe", "pipe"] });
  let output = "";
  const keep = (chunk: Buffer) => (output = (output + chunk.toString()).slice(-6_000));
  child.stdout?.on("data", keep);
  child.stderr?.on("data", keep);
  const rpc = connect(`http://127.0.0.1:${PORTS.rpc}`);
  const deadline = Date.now() + HEALTH_TIMEOUT_MS;
  while (Date.now() < deadline && alive(child)) {
    if ((await rpc.call<string>("getHealth").catch(() => null)) === "ok") return { rpc, version, binarySha256, child };
    await sleep(300);
  }
  if (alive(child)) child.kill("SIGKILL");
  throw new Error(`surfpool never became healthy\n${output}`);
}

/**
 * The loader-v3 ProgramData (tag 3, slot 0, Some(authority), ELF) and program (tag 2) accounts, then both price
 * accounts stamped; returns the ELF's SHA-256.
 */
export async function installProgram(rpc: Rpc, authorityAddress: string): Promise<string> {
  const elf = new Uint8Array(readFileSync(PROGRAM_SO));
  const authority = address(authorityAddress);
  const key = getAddressEncoder();
  const programData = await programDataAddress();
  const data = new Uint8Array(45 + elf.length);
  new DataView(data.buffer).setUint32(0, 3, true);
  data[12] = 1;
  data.set(key.encode(authority), 13);
  data.set(elf, 45);
  await setAccount(rpc, programData, {
    lamports: await rentFor(rpc, data.length),
    data,
    owner: BPF_LOADER_UPGRADEABLE_ID,
  });
  const program = new Uint8Array(36);
  new DataView(program.buffer).setUint32(0, 2, true);
  program.set(key.encode(programData), 4);
  await setAccount(rpc, PROGRAM_ID, {
    lamports: await rentFor(rpc, 36),
    data: program,
    owner: BPF_LOADER_UPGRADEABLE_ID,
    executable: true,
  });
  await refreshPrices(rpc);
  return createHash("sha256").update(elf).digest("hex");
}

/** Keeps both sponsored price accounts fresh at the cluster's clock, forever; a failed write is logged and retried. */
export async function keepPricesFresh(rpc: Rpc, log: (line: string) => void): Promise<never> {
  for (;;) {
    await sleep(PRICE_EVERY_MS);
    await refreshPrices(rpc).catch((error: unknown) => log(`price refresh failed: ${String(error)}`));
  }
}
