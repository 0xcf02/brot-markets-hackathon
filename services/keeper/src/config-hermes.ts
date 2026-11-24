/**
 * Purpose: the keeper's access to Pyth's price service for kind 19's price records (Sprint 47, lane qs;
 *          QUESTION-FORMATS-SPEC 1.0.3 section 3.4), from its environment only: `KEEPER_HERMES_URL` (the upgraded
 *          generation's service by default) and the service key, read from the credential file
 *          `KEEPER_HERMES_API_KEY_FILE` names (a systemd credential, as the RPC URL's), or from `KEEPER_HERMES_API_KEY`
 *          itself. No key: the keeper records no price and alerts (`cake_feed_unfetchable`); the key is never logged,
 *          and the log shows only the service's origin.
 * Version: 0.1.0
 * Sprint:  47 (lane qs)
 */
import { readFileSync } from "node:fs";

export const DEFAULT_HERMES_URL = "https://pyth.dourolabs.app/hermes";

export type HermesSettings = { url: string; apiKey: string } | null;

type Env = Record<string, string | undefined>;

/** The service and its key, or `null` when no key is set. */
export function loadHermesSettings(
  env: Env = process.env,
  read: (path: string) => string = (path) => readFileSync(path, "utf8"),
): HermesSettings {
  const file = env.KEEPER_HERMES_API_KEY_FILE?.trim();
  const apiKey = (file ? read(file) : (env.KEEPER_HERMES_API_KEY ?? "")).trim();
  if (apiKey === "") return null;
  const url = env.KEEPER_HERMES_URL?.trim() || DEFAULT_HERMES_URL;
  if (new URL(url).protocol !== "https:") throw new Error("KEEPER_HERMES_URL must be https");
  return { url, apiKey };
}
