/**
 * Purpose: the ledger's API keys, mounted when LEDGER_KEYS_ENABLED is `on` (Sprint 38; off by default, so until the
 *          flip the ledger keeps no key file and answers no key route): opens `keys.sqlite` in the data directory,
 *          bound to LEDGER_CLUSTER as every domain file; mounts the team's routes ahead of the panel's prefix (a longer
 *          prefix first) and the read API's `use` route; and purges what is past its retention at start and then
 *          every hour (an unref'd timer), logging only the counts. Off, it opens nothing and mounts nothing.
 * Version: 0.1.0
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

export function mountKeys(
  config: Pick<
    LedgerConfig,
    "keysEnabled" | "dataDir" | "cluster" | "panelToken" | "recordSigners" | "voucherAuthority"
  >,
  o: { now?: () => number; log?: (fields: Record<string, unknown>) => void; store?: Store } = {},
): KeysMount {
  if (!config.keysEnabled) return { store: null, mounted: [], domain: [] };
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
  const deps = { store, now, token: config.panelToken, signers: config.recordSigners };
  return {
    store,
    mounted: [
      {
        prefix: KEYS_PANEL_PREFIX,
        handle: createKeyPanelRoutes({ ...deps, voucherAuthority: config.voucherAuthority }),
      },
      { prefix: KEYS_USE_PREFIX, handle: createKeyUseRoute(deps) },
    ],
    domain: [{ domain: KEYS.name, file: KEYS_FILE, version: KEYS.version }],
  };
}
