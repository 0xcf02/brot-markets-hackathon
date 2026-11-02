/**
 * Purpose: what the local stack against devnet (Sprint 36, lane s36e; `stack.sh up --cluster devnet`) does differently
 *          from the loopback stack, kept pure for tests/ops/stack-devnet.test.ts: the role addresses read from the
 *          deploy keys' ADDRESSES.md, the preflight's verdict on the cluster (devnet's genesis, brot-markets at its id
 *          on loader v3, the config initialized), the addresses the unit may reach (the RPC host's and the resolver's,
 *          nothing else); each service's environment is devnet-services.ts.
 * Version: 0.1.0
 * Sprint:  36 (pre-beta verification), lane s36e
 *
 * The stand-in (`standin`, the offline rehearsal only: a local Surfpool plays devnet) accepts here any non-public
 * genesis hash in place of devnet's.
 */
import { homedir } from "node:os";
import { join } from "node:path";

import { BPF_LOADER_UPGRADEABLE_ID, isTeamKey, PROGRAM_ID, type GlobalConfig } from "@brot/sdk/read";

import { GENESIS } from "../validator/clusters";
import type { Account } from "../validator/rpc";

export const DEFAULT_KEYS_DIR = join(homedir(), ".config", "brot", "v5-devnet", "keys");
/** The roles the stack needs from ADDRESSES.md: the panel's wallets and the house opener's key. */
export const ROLES_NEEDED = ["admin", "team-1", "team-2", "team-3", "house-opener"] as const;
const BASE58 = /^[1-9A-HJ-NP-Za-km-z]{32,44}$/;

/** `| role | address | keys/file |` rows of ADDRESSES.md, each role once; the needed ones present. */
export function parseAddresses(markdown: string): Record<string, string> {
  const out: Record<string, string> = {};
  for (const line of markdown.split("\n")) {
    const cells = line.split("|").map((c) => c.trim());
    if (cells.length < 4 || !/^[a-z0-9-]+$/.test(cells[1] ?? "") || !BASE58.test(cells[2] ?? "")) continue;
    if (out[cells[1]!]) throw new Error(`ADDRESSES.md names ${cells[1]} twice`);
    out[cells[1]!] = cells[2]!;
  }
  for (const role of ROLES_NEEDED) if (!out[role]) throw new Error(`ADDRESSES.md names no ${role}`);
  return out;
}

export type Found = { genesis: string; program: Account | null; programData: Account | null; config: Account | null };

/** Why the stack must not start on this cluster; empty when it may. */
export function preflightProblems(f: Found, standin: boolean): string[] {
  const problems: string[] = [];
  const isPublic = (Object.values(GENESIS) as string[]).includes(f.genesis);
  if (!standin && f.genesis !== GENESIS.devnet) problems.push(`the RPC is not devnet (genesis ${f.genesis})`);
  if (standin && isPublic) problems.push(`a stand-in must not be a public cluster (genesis ${f.genesis})`);
  if (!f.program) problems.push(`brot-markets is not deployed at ${PROGRAM_ID}: deploy/devnet/V5-DEPLOY.md first`);
  else if (f.program.owner !== BPF_LOADER_UPGRADEABLE_ID || !f.program.executable)
    problems.push(`${PROGRAM_ID} is not a loader-v3 program`);
  else if (!f.programData) problems.push(`${PROGRAM_ID} has no ProgramData account`);
  if (!f.config) problems.push("the config is not initialized: run the deploy's initialization first");
  else if (f.config.owner !== PROGRAM_ID)
    problems.push("the config address holds an account that is not this program's");
  return problems;
}

/** Where ADDRESSES.md and the stored config disagree: the panel or the house opener would not work as listed. */
export function roleWarnings(config: GlobalConfig, a: Record<string, string>): string[] {
  const out: string[] = [];
  if (String(config.admin) !== a.admin) out.push(`the config's admin is ${config.admin}, ADDRESSES.md's ${a.admin}`);
  for (const role of ["team-1", "team-2", "team-3"]) {
    if (!isTeamKey(config, a[role]!)) out.push(`${role} ${a[role]} is not in the config's team`);
  }
  if (String(config.roles.houseOpener) !== a["house-opener"]) {
    out.push(`the config's house opener is ${config.roles.houseOpener}, ADDRESSES.md's ${a["house-opener"]}`);
  }
  return out;
}

const LOOPBACK = /^(127\.|::1$|localhost$|\[::1\]$)/;
const cidr = (ip: string) => (ip.includes(":") ? `${ip}/128` : `${ip}/32`);

/**
 * systemd's IPAddressAllow for the unit besides `localhost`: the RPC host's addresses as resolved now, and the
 * resolver's (WSL's DNS answers on 10.255.255.254, which is not loopback). A loopback RPC adds nothing.
 */
export function allowList(rpcUrl: string, resolved: string[], nameservers: string[]): string[] {
  const host = new URL(rpcUrl).hostname;
  if (LOOPBACK.test(host)) return [];
  if (resolved.length === 0) throw new Error(`the RPC's host ${host} resolves to no address`);
  const ns = nameservers.filter((ip) => !LOOPBACK.test(ip));
  return [...new Set([...resolved, ...ns].map(cidr))];
}

/** The nameservers of a resolv.conf. */
export const nameserversOf = (text: string) =>
  [...text.matchAll(/^\s*nameserver\s+([0-9a-fA-F:.]+)\s*$/gm)].map((m) => m[1]!);
