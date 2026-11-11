/**
 * Purpose: the keyed API's settings (Sprint 38; its fix round): `API_KEYS_ENABLED` (on only when exactly `on`), and,
 *          when on, what it refuses to start without, each named in the error, never quoted: the shared secret it
 *          proves itself to the ledger with (API_KEYS_SECRET_FILE, a systemd credential, or API_KEYS_SECRET on a
 *          development machine; the file wins; at least 32 characters, no space), the ledger's address
 *          (API_LEDGER_URL, not `off`), Cloudflare's client address (API_TRUST_CF_CONNECTING_IP=on) and the tunnel
 *          secret (API_TUNNEL_SECRET_FILE): behind the tunnel every peer is loopback, so without them every caller would
 *          share one limit, and a local process could pose as any client. Off, nothing is read and nothing is required.
 * Version: 0.1.0
 * Sprint:  38 (the open API with keys, built switched off; its fix round)
 */
import { readFileSync } from "node:fs";

import type { ApiConfig } from "../config";
import { keysEnabled } from "./key";

export type KeyedConfig = { enabled: false } | { enabled: true; secret: string };
type Env = Record<string, string | undefined>;
export const MIN_KEYS_SECRET = 32;

/** The keyed settings; throws, naming the missing setting, when the switch is on and one is missing. */
export function loadKeyedConfig(
  api: Pick<ApiConfig, "ledgerUrl" | "trustCfConnectingIp" | "tunnelSecret">,
  env: Env = process.env,
  read: (path: string) => string = (path) => readFileSync(path, "utf8"),
): KeyedConfig {
  if (!keysEnabled(env)) return { enabled: false };
  const file = env.API_KEYS_SECRET_FILE?.trim();
  const secret = (file ? read(file) : (env.API_KEYS_SECRET ?? "")).trim();
  if (!secret) throw new Error("API_KEYS_ENABLED is on but API_KEYS_SECRET_FILE is not set");
  if (secret.length < MIN_KEYS_SECRET || /\s/.test(secret))
    throw new Error(`API_KEYS_SECRET must be at least ${MIN_KEYS_SECRET} characters, without spaces`);
  if (api.ledgerUrl === null) throw new Error("API_KEYS_ENABLED is on but API_LEDGER_URL is off");
  if (!api.trustCfConnectingIp) throw new Error("API_KEYS_ENABLED is on but API_TRUST_CF_CONNECTING_IP is not on");
  if (api.tunnelSecret === null) throw new Error("API_KEYS_ENABLED is on but API_TUNNEL_SECRET_FILE is not set");
  return { enabled: true, secret };
}
