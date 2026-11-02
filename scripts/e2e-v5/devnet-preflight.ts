/**
 * Purpose: what `stack.sh up --cluster devnet` checks before it starts anything (Sprint 36, lane s36e), outside the
 *          stack's unit, reading only: the keyed RPC from its 0600 file (scripts/deploy/rpc-url.ts), the role addresses
 *          from the deploy keys' ADDRESSES.md, the settlement keeper's key (made once when missing: 0600, its address
 *          alone printed and added to ADDRESSES.md), then the cluster: devnet's genesis hash, brot-markets deployed at
 *          its id on loader v3, the config initialized, and where the config and ADDRESSES.md disagree. It writes
 *          `devnet.json` in the run's folder (public addresses, the RPC's origin, the addresses the unit may reach) and
 *          prints nothing of the URL but its origin. Any refusal stops `up` before the unit exists.
 * Version: 0.1.0
 * Sprint:  36 (pre-beta verification), lane s36e
 *
 *   bun scripts/e2e-v5/devnet-preflight.ts <run folder>     (stack.sh runs it; DEVNET_RPC_URL_FILE names the file)
 *   bun scripts/e2e-v5/devnet-preflight.ts keeper-key       (only the keeper's key; no RPC)
 *
 * STACK_DEVNET_STANDIN=1 (the offline rehearsal only) takes a local Surfpool on 127.0.0.1 in devnet's place, and then
 * STACK_DEVNET_KEYS may name the rehearsal's throwaway keys; neither is accepted alone or against a remote RPC.
 */
import { spawnSync } from "node:child_process";
import { lookup } from "node:dns/promises";
import { appendFileSync, existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

import { configAddress, decodeGlobalConfig, formatSol, PROGRAM_ID, programDataAddress } from "@brot/sdk/read";

import { defaultRpcUrlFile, readRpcUrlFile, redactRpc } from "../deploy/rpc-url";
import { checkKeyFile } from "../validator/keys";
import { account, balance, connect } from "../validator/rpc";
import { allowList, DEFAULT_KEYS_DIR, nameserversOf, parseAddresses, preflightProblems, roleWarnings } from "./devnet";

type Env = Record<string, string | undefined>;
/** Below this the keeper is told to get some devnet SOL: each settlement transaction pays a fee. */
const KEEPER_LOW_LAMPORTS = 50_000_000n;

/** The keys' folder: the deploy keys', or the rehearsal's own with the stand-in only. */
export function keysDirOf(env: Env): string {
  const override = env.STACK_DEVNET_KEYS?.trim();
  if (override && env.STACK_DEVNET_STANDIN !== "1")
    throw new Error("STACK_DEVNET_KEYS is for the stand-in rehearsal only");
  return override || DEFAULT_KEYS_DIR;
}

/** The stand-in is a local Surfpool: an http URL on 127.0.0.1 only, never a remote RPC. */
export function checkStandinUrl(url: string): void {
  if (new URL(url).hostname !== "127.0.0.1") throw new Error("the stand-in must be a local Surfpool on 127.0.0.1");
}

const pubkeyOf = (path: string): string => {
  const out = spawnSync("solana-keygen", ["pubkey", path], { encoding: "utf8" });
  const key = (out.stdout ?? "").trim();
  if (out.status !== 0 || !/^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(key))
    throw new Error(`cannot read ${path}'s public key`);
  return key;
};

/** The settlement keeper's key in `keysDir`: made once when missing (mode 0600); its address in ADDRESSES.md. */
export function ensureKeeperKey(keysDir: string): { path: string; address: string; made: boolean } {
  const path = join(keysDir, "keeper.json");
  const made = !existsSync(path);
  if (made) {
    // --silent: the seed phrase is never printed; the output is not shown either way.
    const out = spawnSync("solana-keygen", ["new", "--no-bip39-passphrase", "--silent", "--outfile", path]);
    if (out.status !== 0) throw new Error(`solana-keygen new exited ${out.status}: no keeper key made`);
    spawnSync("chmod", ["600", path]);
  }
  checkKeyFile(path, "keeper key");
  const address = pubkeyOf(path);
  const md = join(keysDir, "ADDRESSES.md");
  const text = readFileSync(md, "utf8");
  if (!/^\|\s*keeper\s*\|/m.test(text)) {
    appendFileSync(md, `${text.endsWith("\n") ? "" : "\n"}| keeper | ${address} | keys/keeper.json |\n`);
  }
  return { path, address, made };
}

async function preflight(dir: string, env: Env = process.env) {
  const standin = env.STACK_DEVNET_STANDIN === "1";
  const urlFile = env.DEVNET_RPC_URL_FILE?.trim() || defaultRpcUrlFile(env);
  const url = readRpcUrlFile(urlFile);
  if (standin) checkStandinUrl(url);
  const rpc = connect(url, standin ? null : "devnet");
  const genesis = await rpc.call<string>("getGenesisHash");
  const [program, programData, config] = await Promise.all([
    account(rpc, PROGRAM_ID),
    programDataAddress().then((a) => account(rpc, a)),
    configAddress().then((a) => account(rpc, a)),
  ]);
  const problems = preflightProblems({ genesis, program, programData, config }, standin);
  if (problems.length) throw new Error(`refusing to start: ${problems.join("; ")}`);
  // The keys only once the cluster is the right one: a wrong RPC never touches the keys' folder.
  const keysDir = keysDirOf(env);
  const addresses = parseAddresses(readFileSync(join(keysDir, "ADDRESSES.md"), "utf8"));
  checkKeyFile(join(keysDir, "house-opener.json"), "house opener's key");
  if (pubkeyOf(join(keysDir, "house-opener.json")) !== addresses["house-opener"]) {
    throw new Error("keys/house-opener.json is not the house-opener of ADDRESSES.md");
  }
  const keeper = ensureKeeperKey(keysDir);
  const { origin, hostname } = new URL(url);
  console.log(`${standin ? "STAND-IN, a local Surfpool, not devnet" : "devnet"}: ${origin}, genesis ${genesis}`);
  console.log(`brot-markets ${PROGRAM_ID}: deployed (loader v3), config initialized`);
  const warnings = roleWarnings(decodeGlobalConfig(config!), addresses);
  for (const line of warnings) console.log(`  WARNING: ${line}`);
  const held = await balance(rpc, keeper.address);
  console.log(`keeper ${keeper.address}${keeper.made ? " (new: keys/keeper.json, added to ADDRESSES.md)" : ""}`);
  console.log(
    `  holds ${formatSol(held)} SOL${held < KEEPER_LOW_LAMPORTS ? ": it needs a little devnet SOL (0.1 SOL pays many settlements)" : ""}`,
  );
  const resolved = standin ? [] : (await lookup(hostname, { all: true })).map((r) => r.address);
  const allow = allowList(url, resolved, nameserversOf(readFileSync("/etc/resolv.conf", "utf8")));
  console.log(`the unit may reach: localhost${allow.map((a) => ` ${a}`).join("")} (the RPC's host and the resolver)`);
  const out = { standin, origin, genesis, urlFile, keysDir, keeperKey: keeper.path, allow, warnings };
  writeFileSync(
    join(dir, "devnet.json"),
    `${JSON.stringify({ ...out, addresses: { ...addresses, keeper: keeper.address } }, null, 2)}\n`,
  );
}

if (import.meta.main) {
  const arg = process.argv[2] ?? "";
  try {
    if (arg === "keeper-key") {
      const k = ensureKeeperKey(keysDirOf(process.env));
      console.log(
        `keeper ${k.address}${k.made ? " (new: keys/keeper.json, added to ADDRESSES.md)" : " (already there)"}`,
      );
    } else if (arg && existsSync(arg)) await preflight(arg);
    else throw new Error("usage: devnet-preflight.ts <run folder> | keeper-key");
  } catch (error) {
    console.error(redactRpc(error instanceof Error ? error.message : String(error)));
    process.exit(1);
  }
}
