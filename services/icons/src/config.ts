/**
 * Purpose: the icon service's settings, from its environment only (Sprint 43 §7.2): the RPC it reads mints through
 *          (`ICONS_RPC_URL`, a secret: never logged), where it listens (loopback only, 127.0.0.1:4204 by default), the
 *          cache directory (`ICONS_DIR`, required, an absolute path outside the repository, created 0700), the hidden
 *          mints' file (`ICONS_HIDDEN`, optional), the IPFS and Arweave gateways (`ICONS_IPFS_GATEWAY`,
 *          `ICONS_ARWEAVE_GATEWAY`, https; unset, links of that kind have no icon), and the read API it lists the
 *          campaigns' tokens from (`ICONS_CAMPAIGNS_URL`, loopback, `off` by default) every `ICONS_PREFETCH_MS`; since
 *          the security review (M2), the most bytes of pictures kept on disk (`ICONS_MAX_BYTES`, 256 MiB by default). A
 *          bad value stops the start, naming the variable, never quoting a URL. Since 0.3.0 (§7.4), the token list
 *          (`ICONS_TOKENS`: `off` by default, or the cluster whose CPMM pools it lists, `devnet` or `mainnet`) rebuilt
 *          every `ICONS_TOKENS_MS` (an hour by default); and the RPC's URL may come from a systemd credential file
 *          (`ICONS_RPC_URL_FILE`, read once), as the other v5 services take theirs.
 * Version: 0.3.0 (the token list and the credential file; 0.2.0, the security review: the disk quota; 0.1.0, the settings)
 * Sprint:  43 (the token beside its ticker)
 */
import { readFileSync } from "node:fs";
import { isAbsolute, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import { gatewayOf, type Gateways } from "./url";

export type IconsConfig = {
  rpcUrl: string;
  host: string;
  port: number;
  dir: string;
  hiddenFile: string | null;
  gateways: Gateways;
  campaignsUrl: string | null;
  prefetchMs: number;
  maxBytes: number;
  /** §7.4: the cluster whose CPMM pools the token list holds, or null (off). */
  tokens: "devnet" | "mainnet" | null;
  tokensMs: number;
};

type Env = Record<string, string | undefined>;
const LOOPBACK = new Set(["127.0.0.1", "localhost", "::1"]);
const LOOPBACK_URL_HOSTS = new Set(["127.0.0.1", "localhost", "[::1]"]);
const REPOSITORY = fileURLToPath(new URL("../../../", import.meta.url));

export function loadIconsConfig(env: Env = process.env, repository = REPOSITORY): IconsConfig {
  const rpcUrl = secret(env, "ICONS_RPC_URL");
  if (!rpcUrl) throw new Error("ICONS_RPC_URL is not set");
  try {
    new URL(rpcUrl);
  } catch {
    throw new Error("ICONS_RPC_URL is not a URL");
  }
  const host = env.ICONS_HOST?.trim() || "127.0.0.1";
  if (!LOOPBACK.has(host)) throw new Error("ICONS_HOST must be a loopback address");
  const dir = env.ICONS_DIR?.trim();
  if (!dir || !isAbsolute(dir)) throw new Error("ICONS_DIR must be an absolute path");
  const inside = relative(resolve(repository), resolve(dir));
  if (!inside.startsWith("..") && !isAbsolute(inside)) throw new Error("ICONS_DIR must be outside the repository");
  return {
    rpcUrl,
    host,
    port: whole(env.ICONS_PORT, 4204, "ICONS_PORT"),
    dir,
    hiddenFile: env.ICONS_HIDDEN?.trim() || null,
    gateways: {
      ipfs: gatewayOf(env.ICONS_IPFS_GATEWAY, "ICONS_IPFS_GATEWAY"),
      arweave: gatewayOf(env.ICONS_ARWEAVE_GATEWAY, "ICONS_ARWEAVE_GATEWAY"),
    },
    campaignsUrl: loopbackUrl(env.ICONS_CAMPAIGNS_URL, "ICONS_CAMPAIGNS_URL"),
    prefetchMs: whole(env.ICONS_PREFETCH_MS, 600_000, "ICONS_PREFETCH_MS"),
    maxBytes: whole(env.ICONS_MAX_BYTES, 256 * 1_024 * 1_024, "ICONS_MAX_BYTES"),
    tokens: tokensOf(env.ICONS_TOKENS),
    tokensMs: whole(env.ICONS_TOKENS_MS, 3_600_000, "ICONS_TOKENS_MS"),
  };
}

/** `NAME_FILE`'s first line when set (a systemd credential, read once, never logged), else `NAME` itself. */
function secret(env: Env, name: string): string | undefined {
  const file = env[`${name}_FILE`]?.trim();
  if (!file) return env[name]?.trim();
  try {
    return readFileSync(file, "utf8").split("\n")[0]?.trim();
  } catch {
    throw new Error(`${name}_FILE could not be read`);
  }
}

function tokensOf(raw: string | undefined): IconsConfig["tokens"] {
  const text = raw?.trim() || "off";
  if (text === "off") return null;
  if (text === "devnet" || text === "mainnet") return text;
  throw new Error("ICONS_TOKENS must be off, devnet or mainnet");
}

function loopbackUrl(raw: string | undefined, name: string): string | null {
  const text = raw?.trim() || "off";
  if (text === "off") return null;
  let url: URL;
  try {
    url = new URL(text);
  } catch {
    throw new Error(`${name} is not a URL`);
  }
  if (url.protocol !== "http:" || !LOOPBACK_URL_HOSTS.has(url.hostname) || url.username || url.password)
    throw new Error(`${name} must be an http URL on a loopback address, or off`);
  return text;
}

function whole(raw: string | undefined, fallback: number, name: string): number {
  const text = raw?.trim();
  if (!text) return fallback;
  const value = Number(text);
  if (!Number.isInteger(value) || value <= 0) throw new Error(`${name} must be a positive whole number`);
  return value;
}
