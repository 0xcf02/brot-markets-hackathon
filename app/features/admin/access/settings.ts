/**
 * Purpose: the admin panel's server settings, read once from the environment (never NEXT_PUBLIC_*, never in a
 *          bundle): ADMIN_SESSION_SECRET, the HMAC key of the sign-in and session values (a secret of at least 32
 *          characters; on the server a credential file, ADMIN_SESSION_SECRET_FILE); ADMIN_ORIGIN, the site's origin
 *          the signed message names (fixed here, never taken from a request's Host, so a relayed sign-in still names
 *          brot.markets); and the indexer's private route, ADMIN_INDEXER_URL (http on loopback only) with its token
 *          ADMIN_INDEXER_TOKEN (or _FILE); the Discord bot's private API under the same rule, ADMIN_BOT_URL with
 *          ADMIN_BOT_TOKEN (or _FILE), for the Bot-Discord tab; the ledger service's panel routes, ADMIN_LEDGER_URL
 *          with ADMIN_LEDGER_TOKEN (or _FILE), which holds the ledger's LEDGER_PANEL_TOKEN (its own, never the price
 *          routes' LEDGER_ADMIN_TOKEN), for the v5 pages (Sprint 33); the board's, ADMIN_BRIOCHE_URL with
 *          ADMIN_BRIOCHE_TOKEN (or _FILE), for the Brioche tab (services/brioche); Pretzel, the AI hub,
 *          ADMIN_PRETZEL_URL with ADMIN_PRETZEL_TOKEN (or _FILE), for the Pretzel tab; the outreach dashboard's,
 *          ADMIN_VITRINE_URL with ADMIN_VITRINE_TOKEN (or _FILE), for the Vitrine tab; and ADMIN_WALLET_ROLES, each
 *          team wallet's role (roles.ts). Without a secret or an origin the panel is off, and so it is with a private
 *          service's URL set wrong or its token too short: every /admin page sends to the sign-in page, and the
 *          sign-in refuses. A bad value is named in the log once, never quoted.
 * Version: 0.1.6 (v5 with the team's tabs: the ledger beside Brioche, Pretzel and Vitrine; 0.1.5, Vitrine's private
 *          API; 0.1.4, Pretzel's; 0.1.3, the ledger's panel routes and the board's service; 0.1.2, the bot's)
 * Sprint:  the admin panel (outside the roadmap; asked by Ronaldo on 2026-10-19); the Bot-Discord tab (2026-10-22);
 *          Brioche Q1 and Pretzel F1 (2026-11-01); Vitrine, the outreach dashboard (2026-11-02); 33
 */
import { readFileSync } from "node:fs";

import { chainOf } from "./message";
import { parseRoles } from "./roles";

export type AdminSettings = {
  secret: string;
  /** `https://brot.markets`; `http://localhost:3000` in development. */
  origin: string;
  /** The cookies carry `Secure` (and the `__Secure-` prefix) whenever the origin is https. */
  secure: boolean;
  /** The site's base path (`/dev0x` on brot.markets, none locally): the panel is at `${basePath}/admin`. */
  basePath: string;
  chain: string;
  /** null: the dashboard says the metrics are not configured. */
  indexer: PrivateService | null;
  /** null: the Bot-Discord tab says the bot is not configured. */
  bot: PrivateService | null;
  /** The ledger service's panel routes (Sprint 33); null: the v5 pages say the ledger is not configured. */
  ledger: PrivateService | null;
  /** null: the Brioche tab says the board is not configured. */
  brioche: PrivateService | null;
  /** null: the Pretzel tab says the hub is not configured. */
  pretzel: PrivateService | null;
  /** null: the Vitrine tab says the outreach dashboard is not configured. */
  vitrine: PrivateService | null;
  /** The role the panel shows for a team wallet (never a name); a wallet missing here shows its address alone. */
  roles: ReadonlyMap<string, string>;
};

/** A service on this machine the server alone calls: its origin (http on loopback) and its bearer token. */
export type PrivateService = { url: string; token: string };

type Env = Record<string, string | undefined>;
const LOOPBACK = new Set(["127.0.0.1", "localhost", "[::1]"]);
const MIN_SECRET = 32;

const secretOf = (env: Env, name: string, read: (path: string) => string) => {
  const file = env[`${name}_FILE`]?.trim();
  return (file ? read(file) : (env[name] ?? "")).trim();
};

/** A private service on this machine: `${name}_URL`, http on loopback only, and `${name}_TOKEN` (or its _FILE) of at
 *  least 32 characters. null when the URL is unset; the name of what is wrong otherwise (never its value). */
function privateService(
  env: Env,
  name: "ADMIN_INDEXER" | "ADMIN_BOT" | "ADMIN_LEDGER" | "ADMIN_BRIOCHE" | "ADMIN_PRETZEL" | "ADMIN_VITRINE",
  read: (path: string) => string,
): PrivateService | { off: string } | null {
  const raw = env[`${name}_URL`]?.trim();
  if (!raw) return null;
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    return { off: `${name}_URL is not a URL` };
  }
  if (url.protocol !== "http:" || !LOOPBACK.has(url.hostname))
    return { off: `${name}_URL must be an http URL on loopback` };
  const token = secretOf(env, `${name}_TOKEN`, read);
  if (token.length < MIN_SECRET) return { off: `${name}_TOKEN must be at least ${MIN_SECRET} characters` };
  return { url: url.origin, token };
}

/** The settings, or the name of what is missing or wrong (never its value). */
export function parseAdminSettings(
  env: Env,
  read: (path: string) => string = (path) => readFileSync(path, "utf8"),
): AdminSettings | { off: string } {
  const secret = secretOf(env, "ADMIN_SESSION_SECRET", read);
  if (secret.length < MIN_SECRET) return { off: `ADMIN_SESSION_SECRET must be at least ${MIN_SECRET} characters` };
  let origin: URL;
  try {
    origin = new URL(env.ADMIN_ORIGIN ?? "");
  } catch {
    return { off: "ADMIN_ORIGIN is not a URL" };
  }
  const local = LOOPBACK.has(origin.hostname);
  if (origin.protocol !== "https:" && !(local && origin.protocol === "http:"))
    return { off: "ADMIN_ORIGIN must be https (http only on localhost)" };
  const indexer = privateService(env, "ADMIN_INDEXER", read);
  if (indexer && "off" in indexer) return indexer;
  const bot = privateService(env, "ADMIN_BOT", read);
  if (bot && "off" in bot) return bot;
  const ledger = privateService(env, "ADMIN_LEDGER", read);
  if (ledger && "off" in ledger) return ledger;
  const brioche = privateService(env, "ADMIN_BRIOCHE", read);
  if (brioche && "off" in brioche) return brioche;
  const pretzel = privateService(env, "ADMIN_PRETZEL", read);
  if (pretzel && "off" in pretzel) return pretzel;
  const vitrine = privateService(env, "ADMIN_VITRINE", read);
  if (vitrine && "off" in vitrine) return vitrine;
  const roles = parseRoles(env.ADMIN_WALLET_ROLES);
  if ("bad" in roles) return { off: `ADMIN_WALLET_ROLES entry ${roles.bad} is not "address=Role"` };
  return {
    secret,
    origin: origin.origin,
    secure: origin.protocol === "https:",
    basePath: env.NEXT_PUBLIC_BASE_PATH ?? "",
    chain: chainOf(env.NEXT_PUBLIC_CLUSTER ?? "devnet"),
    indexer,
    bot,
    ledger,
    brioche,
    pretzel,
    vitrine,
    roles,
  };
}

let loaded: AdminSettings | null | undefined;

/** This process's settings, read on first use; null while the panel is off (the reason is logged once). */
export function adminSettings(): AdminSettings | null {
  if (loaded !== undefined) return loaded;
  let parsed: AdminSettings | { off: string };
  try {
    parsed = parseAdminSettings(process.env);
  } catch (error) {
    parsed = { off: `a credential file could not be read (${error instanceof Error ? error.name : "Error"})` };
  }
  if ("off" in parsed) console.warn(`admin: the panel is off: ${parsed.off}`);
  loaded = "off" in parsed ? null : parsed;
  return loaded;
}

export const nowSeconds = (): number => Math.floor(Date.now() / 1_000);
