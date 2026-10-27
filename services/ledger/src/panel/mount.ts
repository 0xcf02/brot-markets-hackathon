/**
 * Purpose: the ledger service's Sprint 33 routes, mounted by prefix (server.ts): the team panel's
 *          (`/internal/v1/panel/`, panel/routes.ts) and a BD's own statement (`/v1/bd/`, panel/bd-route.ts). Each payout
 *          ledger the commands keep in the data directory (`payouts-<program>.sqlite`) is opened read-only when it
 *          exists, so the panel shows the batches without the service ever writing one; the statements read the
 *          indexer's file the Crumbs routes read (LEDGER_INDEXER_PATH), and are off without it.
 * Version: 0.1.0
 * Sprint:  33 (the team panel for v5)
 */
import { existsSync } from "node:fs";

import type { LedgerConfig } from "../config";
import { fileOf, payoutDomain } from "../domains";
import { PROGRAMS, type ProgramName } from "../payouts/programs";
import type { Mounted } from "../server";
import type { IndexerFile } from "../statements/facts";
import { openDomain, type Store } from "../store";
import { BD_PREFIX, createBdRoutes } from "./bd-route";
import type { PayoutFiles } from "./overview";
import { createPanelRoutes, PANEL_PREFIX } from "./routes";
import type { Registries } from "./writes";

export function mountPanel(o: {
  config: LedgerConfig;
  files: Registries;
  prices: Store;
  crumbs: Store;
  indexer: IndexerFile | null;
}): Mounted[] {
  const now = () => Math.floor(Date.now() / 1_000);
  const payouts: PayoutFiles = {};
  for (const p of Object.keys(PROGRAMS) as ProgramName[]) {
    const path = fileOf(o.config.dataDir, `payouts-${p}.sqlite`);
    if (existsSync(path)) payouts[p] = openDomain(path, payoutDomain(p), { readonly: true, cluster: o.config.cluster });
  }
  const statements =
    o.indexer === null ? null : { indexer: o.indexer, prices: o.prices, bd: o.files.bd, sponsors: o.files.sponsors };
  return [
    {
      prefix: PANEL_PREFIX,
      handle: createPanelRoutes({
        ...{ token: o.config.adminToken, files: o.files, payouts, crumbs: o.crumbs, statements },
        ...{ signers: o.config.recordSigners, voucherAuthority: o.config.voucherAuthority, now },
      }),
    },
    { prefix: BD_PREFIX, handle: createBdRoutes({ statements, now }) },
  ];
}
