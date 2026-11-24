/**
 * Purpose: the keeper's access to Pyth's price service for kind 19's price records (Sprint 47, lane qs;
 *          QUESTION-FORMATS-SPEC 1.0.3 section 3.4), from its environment only, and never a reason for the keeper to
 *          stop [ORCH 2026-11-24, decision 23]: the key is read from the file `KEEPER_HERMES_API_KEY_FILE` names (a
 *          systemd credential; never the environment itself), a bare key or Pyth's own `Authorization: Bearer` line as
 *          the pusher reads it; the service is `KEEPER_HERMES_URL`, https on Pyth's hosts only, the live pusher's host
 *          by default. A missing setting turns the price records off; an unreadable file, an empty one or a refused URL
 *          turns them off with a reason for one alert. The key and the file's content are never logged.
 * Version: 0.2.0 (the fix round: the file only, never a throw, Pyth's hosts; 0.1.0, the first pass)
 * Sprint:  47 (lane qs)
 */
import { readFileSync } from "node:fs";

/** The host the live pusher reads (`deploy/vps/v5-pyth-pusher/run.cjs`), with the same key. */
export const DEFAULT_HERMES_URL = "https://hermes.pyth.network";
/** Pyth's service hosts the key may be sent to [PROP]: the pusher's and the upgraded generation's own. */
export const HERMES_HOSTS = ["hermes.pyth.network", "pyth.dourolabs.app"] as const;

export type HermesSettings = { url: string; apiKey: string };
/** The settings, `off` (no key file named), or `refused` with why (one alert; the price records stay off). */
export type HermesSetup = { settings: HermesSettings } | { off: true } | { refused: string };

type Env = Record<string, string | undefined>;

/** A key from a file's text: a bare key, or Pyth's own `Authorization: Bearer <key>` line. */
export function keyFromText(text: string): string | null {
  const match = text.match(/Authorization:\s*Bearer\s+([^"'\s\\]+)/) ?? text.match(/^\s*([A-Za-z0-9._~+/=-]{20,})\s*$/);
  return match?.[1] ?? null;
}

/** The service URL if it is https on one of Pyth's hosts, else why not. */
export function hermesUrl(raw: string | undefined): { url: string } | { refused: string } {
  const text = raw?.trim() || DEFAULT_HERMES_URL;
  let url: URL;
  try {
    url = new URL(text);
  } catch {
    return { refused: "KEEPER_HERMES_URL is not a URL" };
  }
  if (url.protocol !== "https:") return { refused: "KEEPER_HERMES_URL is not https" };
  if (!(HERMES_HOSTS as readonly string[]).includes(url.hostname))
    return { refused: `KEEPER_HERMES_URL's host is not one of ${HERMES_HOSTS.join(", ")}` };
  return { url: text };
}

export function loadHermesSettings(
  env: Env = process.env,
  read: (path: string) => string = (path) => readFileSync(path, "utf8"),
): HermesSetup {
  const file = env.KEEPER_HERMES_API_KEY_FILE?.trim();
  if (!file) return { off: true };
  const url = hermesUrl(env.KEEPER_HERMES_URL);
  if ("refused" in url) return url;
  let text: string;
  try {
    text = read(file);
  } catch {
    return { refused: "KEEPER_HERMES_API_KEY_FILE cannot be read" };
  }
  const apiKey = keyFromText(text);
  return apiKey ? { settings: { url: url.url, apiKey } } : { refused: "KEEPER_HERMES_API_KEY_FILE holds no key" };
}
