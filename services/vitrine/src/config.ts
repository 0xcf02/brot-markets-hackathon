/**
 * Purpose: Vitrine's settings, read once at start; a bad one stops it and is named, never quoted.
 *          - VITRINE_PORT (4320) on 127.0.0.1 only.
 *          - VITRINE_DATABASE_URL (or _FILE): the captação database `brot` as the role `vitrine`
 *            (brot-011-vitrine.sql: reads, plus three functions).
 *          - VITRINE_UMAMI_URL (or _FILE, optional) and VITRINE_UMAMI_WEBSITE: Umami's database, read only, and the
 *            /welcome site's id.
 *          - VITRINE_TOKEN (or _FILE): the panel's bearer token, at least 32 characters.
 *          - N8N_WEBHOOK_BASE (loopback) and N8N_WEBHOOK_SECRET (or _FILE), optional: the Croissant decisions go
 *            through n8n's brot-croissant, which mails the investor on a release. Unset, the panel cannot decide one.
 * Version: 0.1.0
 * Sprint:  Vitrine, the outreach dashboard (2026-11-02)
 */
import { readFileSync } from "node:fs";

export type Config = {
  port: number;
  databaseUrl: string;
  umami: { url: string; website: string } | null;
  token: string;
  n8n: { base: string; secret: string } | null;
};

type Env = Record<string, string | undefined>;
export const TOKEN_MIN = 32;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const POSTGRES = /^postgres(ql)?:\/\//;

const secret = (env: Env, name: string, read: (p: string) => string): string => {
  const file = env[`${name}_FILE`]?.trim();
  return (file ? read(file) : (env[name] ?? "")).trim();
};

/** An http URL on this machine only, with no trailing slash; null when it is anything else. */
export function loopback(raw: string): string | null {
  try {
    const u = new URL(raw);
    if (u.protocol !== "http:" || !["127.0.0.1", "localhost", "[::1]"].includes(u.hostname)) return null;
    return raw.replace(/\/+$/, "");
  } catch {
    return null;
  }
}

export function parseConfig(
  env: Env,
  read: (p: string) => string = (p) => readFileSync(p, "utf8"),
): Config | { off: string } {
  const port = Number(env.VITRINE_PORT ?? 4320);
  if (!Number.isInteger(port) || port < 1 || port > 65535) return { off: "VITRINE_PORT is not a port" };
  const databaseUrl = secret(env, "VITRINE_DATABASE_URL", read);
  if (!POSTGRES.test(databaseUrl)) return { off: "VITRINE_DATABASE_URL is not a postgres URL" };
  const token = secret(env, "VITRINE_TOKEN", read);
  if (token.length < TOKEN_MIN) return { off: `VITRINE_TOKEN must be at least ${TOKEN_MIN} characters` };

  let umami: Config["umami"] = null;
  const umamiUrl = secret(env, "VITRINE_UMAMI_URL", read);
  if (umamiUrl) {
    if (!POSTGRES.test(umamiUrl)) return { off: "VITRINE_UMAMI_URL is not a postgres URL" };
    const website = env.VITRINE_UMAMI_WEBSITE?.trim().toLowerCase() ?? "";
    if (!UUID.test(website)) return { off: "VITRINE_UMAMI_WEBSITE is not a website id" };
    umami = { url: umamiUrl, website };
  }

  let n8n: Config["n8n"] = null;
  const base = env.N8N_WEBHOOK_BASE?.trim();
  if (base) {
    const url = loopback(base);
    if (!url) return { off: "N8N_WEBHOOK_BASE must be http on loopback" };
    const s = secret(env, "N8N_WEBHOOK_SECRET", read);
    if (!s) return { off: "N8N_WEBHOOK_SECRET is missing" };
    n8n = { base: url, secret: s };
  }
  return { port, databaseUrl, umami, token, n8n };
}
