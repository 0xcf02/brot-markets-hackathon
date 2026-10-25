/**
 * Purpose: the ledger service's settings, from its environment only (Sprint 31): its data directory (no default, so a run
 *          never writes somewhere unexpected), where it listens (loopback only, 127.0.0.1:4203 by default), the price
 *          ledger's source (`chain`, the sponsored account through LEDGER_PRICE_RPC_URL; `hermes`, through
 *          LEDGER_HERMES_API_KEY; or `off`) and cadence, each call's timeout, the team's token of its private price route,
 *          and the nightly backup's directory and how many days it keeps. Every secret (the RPC URL, which carries its
 *          provider's key; the Hermes key; the token) comes from the credential file its `*_FILE` variable names (the
 *          unit's LoadCredential=, T13), or from the variable itself on a development machine; the file wins. A wrong
 *          value is refused by its name, never echoed.
 * Version: 0.0.1
 * Sprint:  31 (the ledger service)
 */
import { readFileSync } from "node:fs";

export type PriceSourceName = "chain" | "hermes" | "off";

export type LedgerConfig = {
  dataDir: string;
  host: string;
  port: number;
  priceSource: PriceSourceName;
  /** The RPC of the price ledger's chain source; null unless that is the source. */
  priceRpcUrl: string | null;
  hermesUrl: string;
  /** Hermes's API key; null unless that is the source. */
  hermesApiKey: string | null;
  pricePollMs: number;
  timeoutMs: number;
  /** The token of `/internal/v1/prices`; null: the route is off. */
  adminToken: string | null;
  backupDir: string | null;
  backupKeepDays: number;
};

type Env = Record<string, string | undefined>;
const LOOPBACK = new Set(["127.0.0.1", "localhost", "::1"]);
export const ADMIN_TOKEN_MIN = 32;
/** The upgraded generation's price service (knowledge-base/tecnologia/pyth-leitor-de-preco.md §1.5). */
export const DEFAULT_HERMES_URL = "https://pyth.dourolabs.app/hermes";

function whole(raw: string | undefined, fallback: number, min: number, name: string): number {
  const text = raw?.trim();
  if (!text) return fallback;
  const value = Number(text);
  if (!Number.isInteger(value) || value < min) throw new Error(`${name} must be a whole number of at least ${min}`);
  return value;
}

function secret(env: Env, name: string, read: (path: string) => string): string | null {
  const file = env[`${name}_FILE`]?.trim();
  return (file ? read(file).trim() : env[name]?.trim()) || null;
}

function httpUrl(text: string, name: string): string {
  let parsed: URL;
  try {
    parsed = new URL(text);
  } catch {
    throw new Error(`${name} is not a URL`);
  }
  if (parsed.protocol !== "https:" && parsed.protocol !== "http:") throw new Error(`${name} must use http or https`);
  return text;
}

export function loadLedgerConfig(
  env: Env = process.env,
  read = (path: string) => readFileSync(path, "utf8"),
): LedgerConfig {
  const dataDir = env.LEDGER_DATA_DIR?.trim();
  if (!dataDir) throw new Error("LEDGER_DATA_DIR is not set");
  const host = env.LEDGER_HOST?.trim() || "127.0.0.1";
  if (!LOOPBACK.has(host)) throw new Error("LEDGER_HOST must be a loopback address");
  const priceSource = (env.LEDGER_PRICE_SOURCE?.trim() || "chain") as PriceSourceName;
  if (!["chain", "hermes", "off"].includes(priceSource))
    throw new Error("LEDGER_PRICE_SOURCE must be chain, hermes or off");
  const rpc = priceSource === "chain" ? secret(env, "LEDGER_PRICE_RPC_URL", read) : null;
  if (priceSource === "chain" && rpc === null) throw new Error("LEDGER_PRICE_RPC_URL is not set (the chain source)");
  const hermesApiKey = priceSource === "hermes" ? secret(env, "LEDGER_HERMES_API_KEY", read) : null;
  if (priceSource === "hermes" && hermesApiKey === null)
    throw new Error("LEDGER_HERMES_API_KEY is not set (the hermes source)");
  const adminToken = secret(env, "LEDGER_ADMIN_TOKEN", read);
  if (adminToken !== null && (adminToken.length < ADMIN_TOKEN_MIN || /\s/.test(adminToken)))
    throw new Error(`LEDGER_ADMIN_TOKEN must be at least ${ADMIN_TOKEN_MIN} characters, without spaces`);
  return {
    ...{ dataDir, host, port: whole(env.LEDGER_PORT, 4203, 1, "LEDGER_PORT"), priceSource },
    priceRpcUrl: rpc === null ? null : httpUrl(rpc, "LEDGER_PRICE_RPC_URL"),
    hermesUrl: httpUrl(env.LEDGER_HERMES_URL?.trim() || DEFAULT_HERMES_URL, "LEDGER_HERMES_URL"),
    hermesApiKey,
    pricePollMs: whole(env.LEDGER_PRICE_POLL_MS, 15_000, 1_000, "LEDGER_PRICE_POLL_MS"),
    timeoutMs: whole(env.LEDGER_TIMEOUT_MS, 20_000, 1_000, "LEDGER_TIMEOUT_MS"),
    adminToken,
    backupDir: env.LEDGER_BACKUP_DIR?.trim() || null,
    backupKeepDays: whole(env.LEDGER_BACKUP_KEEP_DAYS, 14, 1, "LEDGER_BACKUP_KEEP_DAYS"),
  };
}
