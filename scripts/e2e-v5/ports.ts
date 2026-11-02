/**
 * Purpose: the v5 stack's ports and folders (Sprint 36 lane s36b): every listener on 127.0.0.1 in 4300 to 4309, one
 *          port each (the other orchestrator uses 4290 to 4299 and the shared server 42xx, never bound here), the site's
 *          one origin (the relay's CORS and the admin panel's signed message name it), and where a run keeps its keys,
 *          data and screenshots (`~/.cache/bt-qa/<run>/`, never the repository).
 * Version: 0.1.0
 * Sprint:  36 (pre-beta verification), lane s36b
 */
import { homedir } from "node:os";
import { join } from "node:path";

export const PORTS = {
  rpc: 4300,
  ws: 4301,
  indexer: 4302,
  api: 4303,
  keeper: 4304,
  house: 4305,
  relay: 4306,
  ledger: 4307,
  site: 4308,
  /** Surfpool's Studio, which 1.6.0 binds even with --no-studio. */
  studio: 4309,
} as const;

/** The one origin the site is opened at, from WSL and from Windows (WSL's localhost forwarding). */
export const SITE_ORIGIN = `http://localhost:${PORTS.site}`;
export const RPC_URL = `http://127.0.0.1:${PORTS.rpc}`;
export const API_URL = `http://127.0.0.1:${PORTS.api}`;
export const RELAY_URL = `http://127.0.0.1:${PORTS.relay}`;

export const QA_ROOT = join(homedir(), ".cache", "bt-qa");
/** The run in use: STACK_RUN names its folder under QA_ROOT (stack.sh writes it to `current`). */
export const runDir = (run = process.env.STACK_RUN ?? "") => {
  if (!/^[A-Za-z0-9._-]+$/.test(run)) throw new Error("STACK_RUN is not set (stack.sh sets it)");
  return join(QA_ROOT, run);
};
