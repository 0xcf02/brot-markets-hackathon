/**
 * Purpose: each service's command and environment in the local stack against devnet (Sprint 36, lane s36e;
 *          `stack.sh up --cluster devnet`): the same seven as the loopback stack (services.ts), on 127.0.0.1 in the
 *          stack's ports, with the keyed URL given by its file (`*_FILE`) to every service that reads one (the indexer,
 *          the keeper pair, the relay, the ledger's chain price source) and as a value only to the read API, in its
 *          environment, never in an argument; devnet as every cluster, the keeper's settlement on, the deploy keys'
 *          house opener and the settlement keeper's own key, the panel for the admin and the three team wallets.
 * Version: 0.1.0
 * Sprint:  36 (pre-beta verification), lane s36e
 *
 * The stand-in (the offline rehearsal only: a local Surfpool plays devnet) changes three things here: the clusters
 * of the keeper pair and the ledger (`local`, since they check devnet's genesis themselves), the ledger's price source
 * (off: its chain source takes https only) and the WebSocket port, which Surfpool serves apart from its RPC.
 */
import { join } from "node:path";

import { PORTS, SITE_ORIGIN } from "./ports";
import type { Service } from "./services";

export type DevnetPlan = {
  dir: string;
  urlFile: string;
  url: string;
  keysDir: string;
  keeperKey: string;
  addresses: Record<string, string>;
  standin: boolean;
};

const local = (port: number) => `http://127.0.0.1:${port}`;

/** Every service's command and environment against devnet; `tokens` are this run's, random, in memory only. */
export function devnetServices(
  p: DevnetPlan,
  tokens: Record<"indexer" | "ledgerPanel" | "ledgerAdmin" | "session", string>,
) {
  const a = p.addresses;
  const cluster = p.standin ? "local" : "devnet";
  const indexerDb = join(p.dir, "indexer.sqlite");
  const panel = [a.admin!, a["team-1"]!, a["team-2"]!, a["team-3"]!];
  const ws: Record<string, string> = p.standin ? { INDEXER_WS_URL: `ws://127.0.0.1:${PORTS.ws}` } : {};
  const price: Record<string, string> = p.standin
    ? { LEDGER_PRICE_SOURCE: "off" }
    : { LEDGER_PRICE_SOURCE: "chain", LEDGER_PRICE_RPC_URL_FILE: p.urlFile };
  const voucher: Record<string, string> = a["voucher-authority"]
    ? { LEDGER_VOUCHER_AUTHORITY: a["voucher-authority"] }
    : {};
  const health = (port: number) => ({ KEEPER_HEALTH_HOST: "127.0.0.1", KEEPER_HEALTH_PORT: String(port) });
  const services: Service[] = [
    {
      name: "indexer",
      cmd: ["bun", "services/indexer/src/main.ts"],
      port: PORTS.indexer,
      env: {
        ...{ INDEXER_RPC_URL_FILE: p.urlFile, ...ws, INDEXER_DB_PATH: indexerDb, INDEXER_POLL_MS: "5000" },
        ...{ INDEXER_FEED_POLL_MS: "15000", INDEXER_API_HOST: "127.0.0.1", INDEXER_API_PORT: String(PORTS.indexer) },
        ...{ INDEXER_ADMIN_TOKEN: tokens.indexer, INDEXER_CLUSTER: cluster }, // Sprint 57: the start checks the RPC's genesis against it
      },
    },
    {
      name: "api",
      cmd: ["bun", "services/api/src/main.ts"],
      port: PORTS.api,
      env: {
        // The read API takes no *_FILE for its RPC: the URL is in its environment, which only this user can read.
        ...{ API_RPC_URL: p.url, API_CLUSTER: "devnet", API_HOST: "127.0.0.1", API_PORT: String(PORTS.api) },
        ...{ API_REFRESH_MS: "5000", API_CORS_ORIGIN: SITE_ORIGIN, API_PRICE_REFRESH_MS: "60000" },
        ...{ API_ENTRIES_ALLOWED: "on", API_INDEXER_URL: local(PORTS.indexer), API_LEDGER_URL: local(PORTS.ledger) },
      },
    },
    {
      name: "keeper",
      cmd: ["bun", "services/keeper/src/main.ts"],
      port: PORTS.keeper,
      env: {
        ...{ KEEPER_RPC_URL_FILE: p.urlFile, KEEPER_KEYPAIR: p.keeperKey, KEEPER_CLUSTER: cluster },
        ...{ KEEPER_CYCLE_MS: "15000", KEEPER_DRY_RUN: "0", KEEPER_SETTLE: "on", ...health(PORTS.keeper) },
        ...{ KEEPER_INDEXER_URL: local(PORTS.indexer), KEEPER_RESTART_FLAG: join(p.dir, "keeper-restart.flag") },
        KEEPER_REVIEW_QUEUE: join(p.dir, "review-queue.jsonl"),
      },
    },
    {
      name: "house",
      cmd: ["bun", "services/keeper/src/main.ts"],
      port: PORTS.house,
      env: {
        ...{
          KEEPER_MODE: "house",
          KEEPER_RPC_URL_FILE: p.urlFile,
          KEEPER_KEYPAIR: join(p.keysDir, "house-opener.json"),
        },
        ...{ KEEPER_CLUSTER: cluster, KEEPER_CYCLE_MS: "30000", KEEPER_DRY_RUN: "0", ...health(PORTS.house) },
        ...{ KEEPER_HOUSE_SCHEDULE: join(p.dir, "house-schedule.json"), KEEPER_HOUSE_STATE: join(p.dir, "house.json") },
      },
    },
    {
      name: "relay",
      cmd: ["bun", "services/rpc/src/main.ts"],
      port: PORTS.relay,
      env: {
        ...{ RELAY_UPSTREAM_URL_FILE: p.urlFile, RELAY_HOST: "127.0.0.1", RELAY_PORT: String(PORTS.relay) },
        RELAY_CORS_ORIGIN: SITE_ORIGIN,
      },
    },
    {
      name: "ledger",
      cmd: ["bun", "services/ledger/src/main.ts"],
      port: PORTS.ledger,
      env: {
        ...{ LEDGER_DATA_DIR: join(p.dir, "ledger"), LEDGER_HOST: "127.0.0.1", LEDGER_PORT: String(PORTS.ledger) },
        ...{ LEDGER_CLUSTER: cluster, ...price, LEDGER_INDEXER_PATH: indexerDb, ...voucher },
        ...{ LEDGER_PANEL_TOKEN: tokens.ledgerPanel, LEDGER_ADMIN_TOKEN: tokens.ledgerAdmin },
        LEDGER_RECORD_SIGNERS: panel.join(","),
      },
    },
    {
      name: "site",
      cmd: ["node_modules/.bin/next", "start", "-p", String(PORTS.site), "-H", "127.0.0.1"],
      cwd: "app",
      port: PORTS.site,
      env: {
        ...{ NEXT_TELEMETRY_DISABLED: "1", ADMIN_SESSION_SECRET: tokens.session, ADMIN_ORIGIN: SITE_ORIGIN },
        ...{ ADMIN_INDEXER_URL: local(PORTS.indexer), ADMIN_INDEXER_TOKEN: tokens.indexer },
        ...{ ADMIN_LEDGER_URL: local(PORTS.ledger), ADMIN_LEDGER_TOKEN: tokens.ledgerPanel },
        ADMIN_WALLET_ROLES: `${a.admin}=Admin,${a["team-1"]}=Team 1,${a["team-2"]}=Team 2,${a["team-3"]}=Team 3`,
      },
    },
  ];
  return services;
}
