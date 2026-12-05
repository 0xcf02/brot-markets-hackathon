/**
 * Purpose: the gate of the pot's share card and link preview (Sprint 52's fix round, coordinator M1, differential M2, red team M3): the server
 *          answers nothing for a pot (the card is a 404, the preview the page's usual one) off the cluster where the formats exist, before
 *          the config is read, while no pot format is on, and, once the read API has named the pot, while ITS format's bit is off or its
 *          source is not public (../pot/gate.ts `potItemShown`, for a wallet that is not the house opener: a link names no wallet). The
 *          config is read on the server through the site's RPC, one read at a time, with a time limit, kept 60 seconds (5 when it failed);
 *          the API is not asked until the first three hold. Pure of Next, so a test injects the config and the read and fails when the
 *          gate goes. Server only.
 * Version: 0.3.1 (Sprint 54: one state for every copy of the module; 0.3.0, Sprint 53 fix round: one request a read, a failed read throws and is kept from its end; 0.2.0 the time limit, the shared read; 0.1.0)
 * Sprint:  52 (lane qw, fix round); 53; 54
 */
import { configAddress, decodeGlobalConfig, fetchRaw, type GlobalConfig } from "@brot/sdk/read";

import { patientRpc } from "@/features/my-entries/patient-rpc";
import { potItemShown, potSurfaceOpen } from "@/features/pot/gate";
import { RPC_URL, SITE_CLUSTER } from "@/lib/config";
import { readSharedPotWin, type SharedPotWin } from "./shared-pot-win-api";

type Cluster = typeof SITE_CLUSTER;
/**
 * How long a config read is kept (a good one), how long a failed one is kept so a slow RPC is not asked again by every request, and how
 * long one read may take. A read sends ONE request (no waits for a 429: the failed read's keep is the pause), so a refusing RPC is asked
 * at most once per read, and a read starts at most once per `FAILED_KEEP_MS` after the last one ENDED: at most 17,280 requests a day (one
 * per 5 s) for the WHOLE site, fewer in fact since a read takes time; a good read is one request a minute (1,440 a day), for anyone who
 * asks. That is one bound: the built site carries this module in two server chunks (the page's preview and the card's route), so the state
 * lives on `globalThis` under one key and both copies share it (Sprint 54, the Sprint 53 delta red team's L3: two copies were 34,560 a day).
 */
export const KEEP_MS = 60_000;
export const FAILED_KEEP_MS = 5_000;
export const CONFIG_LIMIT_MS = 3_000;
/** The config could not be read (the RPC refused, failed or did not answer in time): the card is a 503, not a 404 (red team L8a). */
export class ConfigUnreadable extends Error {}
type Shared = {
  kept: { at: number; config: GlobalConfig | null; failed: boolean } | null;
  reading: Promise<GlobalConfig | null> | null;
};
const SHARED_KEY = Symbol.for("brot.pot-card-gate.config");
/** The one state of every copy of this module in the process. */
const shared = (): Shared => {
  const slots = globalThis as unknown as Record<symbol, Shared | undefined>;
  return (slots[SHARED_KEY] ??= { kept: null, reading: null });
};

/** The config through the site's RPC, one request, which stops when `signal` aborts; `null` is "read, no account"; a failure throws. */
async function readConfig(signal: AbortSignal): Promise<GlobalConfig | null> {
  const raw = await fetchRaw(patientRpc(RPC_URL, signal, []), await configAddress());
  return raw ? decodeGlobalConfig(raw) : null;
}

/** `read`, abandoned (its request aborted) and failed once `limitMs` has passed. */
async function limited(read: (signal: AbortSignal) => Promise<GlobalConfig | null>, limitMs: number) {
  const stop = new AbortController();
  let timer: ReturnType<typeof setTimeout> | undefined;
  const late = new Promise<never>((_, reject) => {
    timer = setTimeout(() => {
      stop.abort();
      reject(new ConfigUnreadable("the config read took too long"));
    }, limitMs);
  });
  try {
    return await Promise.race([read(stop.signal), late]);
  } finally {
    clearTimeout(timer);
  }
}

/**
 * The config as the server reads it (Sprint 53, red team L9a; fix round L8, differential M2): a good read is kept `KEEP_MS`, a failed one
 * `FAILED_KEEP_MS` counted from when the read ENDED, the read under way is shared by every request that asks while it runs, and one read
 * is abandoned after `CONFIG_LIMIT_MS`. A failure throws `ConfigUnreadable` (the route answers 503); an account that is not there is
 * `null` (formats off: 404). `ended` is the clock of the read's end (a test hands its own).
 */
export async function serverConfig(
  now = Date.now(),
  read: (signal: AbortSignal) => Promise<GlobalConfig | null> = readConfig,
  limitMs = CONFIG_LIMIT_MS,
  ended: () => number = Date.now,
): Promise<GlobalConfig | null> {
  const state = shared();
  const { kept } = state;
  if (kept && now - kept.at < (kept.config ? KEEP_MS : FAILED_KEEP_MS)) {
    if (kept.failed) throw new ConfigUnreadable("the config read failed a moment ago");
    return kept.config;
  }
  state.reading ??= limited(read, limitMs)
    .then(
      (config) => {
        state.kept = { at: ended(), config, failed: false };
        return config;
      },
      () => {
        state.kept = { at: ended(), config: null, failed: true };
        throw new ConfigUnreadable("the config could not be read");
      },
    )
    .finally(() => {
      state.reading = null;
    });
  return state.reading;
}

/** For a test: forget the kept config and the read under way. */
export function forgetServerConfig(): void {
  Object.assign(shared(), { kept: null, reading: null });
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
