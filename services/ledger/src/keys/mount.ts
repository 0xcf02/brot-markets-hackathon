/**
 * Purpose: the ledger's API keys, mounted when LEDGER_KEYS_ENABLED is `on` (Sprint 38; off by default, so until the
 *          flip the ledger keeps no key file and answers no key route): opens `keys.sqlite` in the data directory,
 *          bound to LEDGER_CLUSTER as every domain file; mounts the team's routes ahead of the panel's prefix (a longer
 *          prefix first) and the read API's `use` route, proven both ways by LEDGER_KEYS_SECRET_FILE (keys/mac.ts); and
 *          purges what is past its retention at start and then every hour (an unref'd timer), logging only the counts.
 *          Off, it opens nothing and mounts nothing; on without the secret (the fix round), it opens nothing, mounts
 *          nothing and logs `keys-refused` naming the missing setting: fail closed.
 * Version: 0.2.0 (the fix round: the shared secret required)
 * Sprint:  38 (the open API with keys, built switched off)
 */
import type { LedgerConfig } from "../config";
import { fileOf } from "../domains";
import type { Mounted } from "../server";
import { openDomain, type Store } from "../store";
import { createKeyPanelRoutes, createKeyUseRoute, KEYS_PANEL_PREFIX, KEYS_USE_PREFIX } from "./routes";
import { KEYS, KEYS_FILE } from "./schema";
import { purgeKeys } from "./usage";

export const PURGE_EVERY_MS = 3_600_000;

export type KeysMount = {
  store: Store | null;
  mounted: Mounted[];
  domain: { domain: string; file: string; version: number }[];
};

const NONE: KeysMount = { store: null, mounted: [], domain: [] };

export function mountKeys(
  config: Pick<
    LedgerConfig,
    "keysEnabled" | "keysSecret" | "dataDir" | "cluster" | "panelToken" | "recordSigners" | "voucherAuthority"
  >,
  o: { now?: () => number; log?: (fields: Record<string, unknown>) => void; store?: Store } = {},
): KeysMount {
  if (!config.keysEnabled) return NONE;
  if (config.keysSecret === null) {
    o.log?.({ event: "keys-refused", error: "LEDGER_KEYS_ENABLED is on but LEDGER_KEYS_SECRET_FILE is not set" });
    return NONE;
  }
  const now = o.now ?? (() => Math.floor(Date.now() / 1_000));
  const store = o.store ?? openDomain(fileOf(config.dataDir, KEYS_FILE), KEYS, { cluster: config.cluster });
  const purge = () => {
    try {
      o.log?.({ event: "keys-purge", ...purgeKeys(store, now()) });
    } catch (caught) {
      o.log?.({ event: "keys-purge-error", error: caught instanceof Error ? caught.name : "Error" });
    }
  };
  purge();
  setInterval(purge, PURGE_EVERY_MS).unref();
  const deps = { store, now, token: config.panelToken, signers: config.recordSigners, cluster: config.cluster };
  return {
    store,
    mounted: [
      {
        prefix: KEYS_PANEL_PREFIX,
        handle: createKeyPanelRoutes({ ...deps, voucherAuthority: config.voucherAuthority }),
      },
      { prefix: KEYS_USE_PREFIX, handle: createKeyUseRoute(deps, config.keysSecret) },
    ],
    domain: [{ domain: KEYS.name, file: KEYS_FILE, version: KEYS.version }],
  };
}
