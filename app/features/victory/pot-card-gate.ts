/**
 * Purpose: the gate of the pot's share card and link preview (Sprint 52's fix round, coordinator M1, differential M2, red team M3): the server
 *          answers nothing for a pot (the card is a 404, the preview the page's usual one) off the cluster where the formats exist, before
 *          the config is read, while no pot format is on, and, once the read API has named the pot, while ITS format's bit is off or its
 *          source is not public (../pot/gate.ts `potItemShown`, for a wallet that is not the house opener: a link names no wallet). The
 *          config is read on the server through the site's RPC and kept 60 seconds; the API is not asked until the first three hold. Pure
 *          of Next, so a test injects the config and the read and fails when the gate goes. Server only.
 * Version: 0.1.0
 * Sprint:  52 (lane qw, fix round)
 */
import { configAddress, decodeGlobalConfig, fetchRaw, rpcFor, type GlobalConfig } from "@brot/sdk/read";

import { potItemShown, potSurfaceOpen } from "@/features/pot/gate";
import { RPC_URL, SITE_CLUSTER } from "@/lib/config";
import { readSharedPotWin, type SharedPotWin } from "./shared-pot-win-api";

type Cluster = typeof SITE_CLUSTER;
const KEEP_MS = 60_000;
let kept: { at: number; config: GlobalConfig | null } | null = null;

/** The config as the server reads it (kept a minute; a failed read is `null` and is not kept). */
export async function serverConfig(now = Date.now()): Promise<GlobalConfig | null> {
  if (kept && now - kept.at < KEEP_MS) return kept.config;
  try {
    const raw = await fetchRaw(rpcFor(RPC_URL), await configAddress());
    const config = raw ? decodeGlobalConfig(raw) : null;
    kept = config ? { at: now, config } : null;
    return config;
  } catch {
    return null;
  }
}

export type CardGateDeps = {
  config?: () => Promise<GlobalConfig | null>;
  read?: (key: string) => Promise<SharedPotWin | null>;
  cluster?: Cluster;
};

/**
 * The shared win of `key` for `pot`, only when the pot surface is open at all and this pot's own format and source are shown; `null`
 * otherwise (nothing is asked of the read API before the first three checks hold). A failed read of the API throws, as `readSharedPotWin`.
 */
export async function gatedPotWin(key: string, pot: string, deps: CardGateDeps = {}): Promise<SharedPotWin | null> {
  const cluster = deps.cluster ?? SITE_CLUSTER;
  if (cluster !== "devnet") return null;
  const config = await (deps.config ?? serverConfig)();
  if (!config || !potSurfaceOpen(config, cluster)) return null;
  const shared = await (deps.read ?? readSharedPotWin)(key);
  if (!shared || shared.pot.pot !== pot) return null;
  return potItemShown(config, shared.pot.names, null, cluster) ? shared : null;
}
