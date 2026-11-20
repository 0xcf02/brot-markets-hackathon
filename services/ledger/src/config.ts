/**
 * Purpose: the ledger service's settings, from its environment only (Sprint 31): its data directory (no default, so a run
 *          never writes somewhere unexpected), where it listens (loopback only, 127.0.0.1:4203 by default), the price
 *          ledger's source (`chain`, the sponsored account through LEDGER_PRICE_RPC_URL; `hermes`, through
 *          LEDGER_HERMES_API_KEY; or `off`) and cadence, each call's timeout, the team's token of its private price route,
 *          and the nightly backup's directory. Every secret (the RPC URL, which carries its
 *          provider's key; the Hermes key; the token) comes from the credential file its `*_FILE` variable names (the
 *          unit's LoadCredential=, T13), or from the variable itself on a development machine; the file wins. A wrong
 *          value is refused by its name, never echoed. Since the fix round: `https://` URLs only, and LEDGER_CLUSTER, the
 *          cluster the chain source's RPC must answer for (its genesis hash checked at start); the backup's days
 *          one number, `BACKUP_KEEP_DAYS` (14 day folders, today's included), which no variable changes. Since Sprint
 *          32, LEDGER_INDEXER_PATH: the indexer's file the Crumbs routes read (unset, they are off). Since Sprint 33,
 *          LEDGER_RECORD_SIGNERS (the team wallets whose signed records and requests the panel's routes accept) and
 *          LEDGER_VOUCHER_AUTHORITY (the one wallet that may read a voucher batch's lines to load them), and since its
 *          fix round LEDGER_PANEL_TOKEN, the panel routes' own token, refused when it equals LEDGER_ADMIN_TOKEN.
 *          Since Sprint 38, LEDGER_KEYS_ENABLED: the API keys' file and routes, off unless exactly `on`, and, since its
 *          fix round, LEDGER_KEYS_SECRET (or _FILE), the secret the read API and the ledger prove each other with.
 * Version: 0.4.1 (Sprint 38's fix round: the keys' secret; 0.4.0, the keys' switch)
 * Sprint:  31 (the ledger service); 32; 33; 38
 */
import { readFileSync } from "node:fs";
import { isAddress } from "@solana/kit";

/** The day folders of nightly backups kept on the server, today's included: one number (the fix round), 14, not set. */
export const BACKUP_KEEP_DAYS = 14;

/**
 * The USDC mint of each cluster, for the BD's fixed pay (decision D, Ronaldo 2026-10-25): Circle's own mints, as its
 * developer documentation lists them (mainnet and devnet; not re-read on-chain in Sprint 31, the dry run checks each
 * mint's owner and decimals). A plan names its mint and the signer refuses any other than this table's for the
 * cluster; a local cluster's comes from PAYOUTS_USDC_MINT (payouts/usdc.ts).
 */
export const USDC_MINTS = {
  mainnet: "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v",
  devnet: "4zMMC9srt5Ri5X14GAgXhaHii3GnPAEERYPJgZJDncDU",
} as const;

export type PriceSourceName = "chain" | "hermes" | "off";

export type LedgerConfig = {
  dataDir: string;
  host: string;
  port: number;
  priceSource: PriceSourceName;
  /** The cluster the chain source must be: its RPC's genesis hash is checked at start (the fix round). */
  cluster: "devnet" | "mainnet" | "local";
  /** The RPC of the price ledger's chain source (https only); null unless that is the source. */
  priceRpcUrl: string | null;
  hermesUrl: string;
  /** Hermes's API key; null unless that is the source. */
  hermesApiKey: string | null;
  pricePollMs: number;
  timeoutMs: number;
  /** The token of `/internal/v1/prices`; null: the route is off. */
  adminToken: string | null;
  /** The token of the team panel's routes (`/internal/v1/panel/`), its own (the fix round); null: they are off. */
  panelToken: string | null;
  backupDir: string | null;
  /** The indexer's file, read-only, for the Crumbs routes (Sprint 32); null: those routes are off. */
  indexerPath: string | null;
  /** The team wallets whose signed records and requests the panel's routes accept (Sprint 33); none: writes off. */
  recordSigners: readonly string[];
  /** The voucher authority's wallet, the one signer of a voucher batch's read (Sprint 33); null: that read is off. */
  voucherAuthority: string | null;
  /** Sprint 38: the API keys' file and routes (keys/); on only when LEDGER_KEYS_ENABLED is exactly `on`. */
  keysEnabled: boolean;
  /** The fix round: the keys' shared secret with the read API (LEDGER_KEYS_SECRET_FILE); null: the keys stay off. */
  keysSecret: string | null;
  /** The WebSocket twin of the chain source's RPC, whose account notifications wake the recorder (prices/wake.ts);
   *  null when the source is not `chain` or LEDGER_PRICE_WS is `off`. A secret: it carries the provider's key. */
  priceWsUrl: string | null;
  /** The recorder's safety-net cadence while the subscription is live (LEDGER_PRICE_SAFETY_MS, 120 s). */
  priceSafetyMs: number;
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

/** An `https://` URL only (the fix round); a named error that never quotes it. */
function httpsUrl(text: string, name: string): string {
  let parsed: URL;
  try {
    parsed = new URL(text);
  } catch {
    throw new Error(`${name} is not a URL`);
  }
  if (parsed.protocol !== "https:") throw new Error(`${name} must use https`);
  return text;
}

/** Base58 addresses separated by commas or spaces, each once; a named error for anything else (Sprint 33). */
function addresses(raw: string | undefined, name: string): string[] {
  const parts = (raw ?? "").split(/[\s,]+/).filter(Boolean);
  if (parts.some((p) => !isAddress(p)) || new Set(parts).size !== parts.length)
    throw new Error(`${name} holds something that is not an address, or an address twice`);
  return parts;
}

/** Hermes's URL and key alone, for the backfill command (scripts/ledger/price-backfill.ts); the key is required. */
export function hermesSettings(env: Env, read = (path: string) => readFileSync(path, "utf8")) {
  const apiKey = secret(env, "LEDGER_HERMES_API_KEY", read);
  if (apiKey === null) throw new Error("LEDGER_HERMES_API_KEY is not set");
  return { url: httpsUrl(env.LEDGER_HERMES_URL?.trim() || DEFAULT_HERMES_URL, "LEDGER_HERMES_URL"), apiKey };
}

export function loadLedgerConfig(
  env: Env = process.env,
  read = (path: string) => readFileSync(path, "utf8"),
): LedgerConfig {
  const dataDir = env.LEDGER_DATA_DIR?.trim();
  if (!dataDir) throw new Error("LEDGER_DATA_DIR is not set");
  const host = env.LEDGER_HOST?.trim() || "127.0.0.1";
  if (!LOOPBACK.has(host)) throw new Error("LEDGER_HOST must be a loopback address");
  const cluster = (env.LEDGER_CLUSTER?.trim() || "devnet") as LedgerConfig["cluster"];
  if (!["devnet", "mainnet", "local"].includes(cluster))
    throw new Error("LEDGER_CLUSTER must be devnet, mainnet or local");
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
  const panelToken = secret(env, "LEDGER_PANEL_TOKEN", read);
  if (panelToken !== null && (panelToken.length < ADMIN_TOKEN_MIN || /\s/.test(panelToken)))
    throw new Error(`LEDGER_PANEL_TOKEN must be at least ${ADMIN_TOKEN_MIN} characters, without spaces`);
  if (panelToken !== null && panelToken === adminToken)
    throw new Error("LEDGER_PANEL_TOKEN must differ from LEDGER_ADMIN_TOKEN: the panel's routes hold personal data");
  return {
    ...{ dataDir, host, port: whole(env.LEDGER_PORT, 4203, 1, "LEDGER_PORT"), priceSource },
    cluster,
    priceRpcUrl: rpc === null ? null : httpsUrl(rpc, "LEDGER_PRICE_RPC_URL"),
    hermesUrl: httpsUrl(env.LEDGER_HERMES_URL?.trim() || DEFAULT_HERMES_URL, "LEDGER_HERMES_URL"),
    hermesApiKey,
    pricePollMs: whole(env.LEDGER_PRICE_POLL_MS, 15_000, 1_000, "LEDGER_PRICE_POLL_MS"),
    timeoutMs: whole(env.LEDGER_TIMEOUT_MS, 20_000, 1_000, "LEDGER_TIMEOUT_MS"),
    adminToken,
    panelToken,
    backupDir: env.LEDGER_BACKUP_DIR?.trim() || null,
    indexerPath: env.LEDGER_INDEXER_PATH?.trim() || null,
    recordSigners: addresses(env.LEDGER_RECORD_SIGNERS, "LEDGER_RECORD_SIGNERS"),
    voucherAuthority: addresses(env.LEDGER_VOUCHER_AUTHORITY, "LEDGER_VOUCHER_AUTHORITY")[0] ?? null,
    keysEnabled: env.LEDGER_KEYS_ENABLED === "on",
    keysSecret: keysSecret(env, read),
    priceWsUrl: rpc === null || env.LEDGER_PRICE_WS?.trim() === "off" ? null : rpc.replace(/^https:/i, "wss:"),
    priceSafetyMs: whole(env.LEDGER_PRICE_SAFETY_MS, 120_000, 1_000, "LEDGER_PRICE_SAFETY_MS"),
  };
}

/** The secret the read API and the ledger prove each other with (keys/mac.ts); null when unset (the keys stay off). */
function keysSecret(env: Env, read: (path: string) => string): string | null {
  const value = secret(env, "LEDGER_KEYS_SECRET", read);
  if (value !== null && (value.length < ADMIN_TOKEN_MIN || /\s/.test(value)))
    throw new Error(`LEDGER_KEYS_SECRET must be at least ${ADMIN_TOKEN_MIN} characters, without spaces`);
  return value;
}
