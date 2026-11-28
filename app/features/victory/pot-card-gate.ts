/**
 * Purpose: the gate of the pot's share card and link preview (Sprint 52's fix round, coordinator M1, differential M2, red team M3): the server
 *          answers nothing for a pot (the card is a 404, the preview the page's usual one) off the cluster where the formats exist, before
 *          the config is read, while no pot format is on, and, once the read API has named the pot, while ITS format's bit is off or its
 *          source is not public (../pot/gate.ts `potItemShown`, for a wallet that is not the house opener: a link names no wallet). The
 *          config is read on the server through the site's RPC, one read at a time, with a time limit, kept 60 seconds (5 when it failed);
 *          the API is not asked until the first three hold. Pure of Next, so a test injects the config and the read and fails when the
 *          gate goes. Server only.
 * Version: 0.2.0 (Sprint 53, red team L9a: the time limit, the shared read, the failed read kept briefly; 0.1.0)
 * Sprint:  52 (lane qw, fix round); 53
 */
import { configAddress, decodeGlobalConfig, fetchRaw, type GlobalConfig } from "@brot/sdk/read";

import { patientRpc } from "@/features/my-entries/patient-rpc";
import { potItemShown, potSurfaceOpen } from "@/features/pot/gate";
import { RPC_URL, SITE_CLUSTER } from "@/lib/config";
import { readSharedPotWin, type SharedPotWin } from "./shared-pot-win-api";

type Cluster = typeof SITE_CLUSTER;
/** How long a config read is kept (a good one), how long a failed one is kept so a slow RPC is not asked again by every request, and how long one read may take. */
export const KEEP_MS = 60_000;
export const FAILED_KEEP_MS = 5_000;
export const CONFIG_LIMIT_MS = 3_000;
let kept: { at: number; config: GlobalConfig | null } | null = null;
let reading: Promise<GlobalConfig | null> | null = null;

/** The config through the site's RPC (the request stops when `signal` aborts); a failure or a missing account is `null`. */
async function readConfig(signal: AbortSignal): Promise<GlobalConfig | null> {
  try {
    const raw = await fetchRaw(patientRpc(RPC_URL, signal), await configAddress());
    return raw ? decodeGlobalConfig(raw) : null;
  } catch {
    return null;
  }
}

/** `read`, abandoned (its request aborted) and answered `null` once `limitMs` has passed. */
async function limited(read: (signal: AbortSignal) => Promise<GlobalConfig | null>, limitMs: number) {
  const stop = new AbortController();
  let timer: ReturnType<typeof setTimeout> | undefined;
  const late = new Promise<null>((resolve) => {
    timer = setTimeout(() => {
      stop.abort();
      resolve(null);
    }, limitMs);
  });
  try {
    return await Promise.race([read(stop.signal), late]);
  } finally {
    clearTimeout(timer);
  }
}

/**
 * The config as the server reads it (Sprint 53, red team L9a): a good read is kept `KEEP_MS`, a failed one `FAILED_KEEP_MS`, the read under way
 * is shared by every request that asks while it runs, and one read is abandoned after `CONFIG_LIMIT_MS`: while the RPC is slow the
 * pages and cards wait at most that long, once, and a refusing RPC is asked once in five seconds, not once a request.
 */
export async function serverConfig(
  now = Date.now(),
  read: (signal: AbortSignal) => Promise<GlobalConfig | null> = readConfig,
  limitMs = CONFIG_LIMIT_MS,
): Promise<GlobalConfig | null> {
  if (kept && now - kept.at < (kept.config ? KEEP_MS : FAILED_KEEP_MS)) return kept.config;
  reading ??= limited(read, limitMs)
    .catch((): GlobalConfig | null => null)
    .then((config) => {
      kept = { at: now, config };
      return config;
    })
    .finally(() => {
      reading = null;
    });
  return reading;
}

/** For a test: forget the kept config and the read under way. */
export function forgetServerConfig(): void {
  kept = null;
  reading = null;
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
