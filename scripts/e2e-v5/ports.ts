/**
 * Purpose: the v5 stack's ports and folders (Sprint 36 lane s36b): every listener on 127.0.0.1 in ten ports from
 *          `E2E_PORT_BASE` (4300 to 4309 by default; lane s36f1 runs it at 4310), one port each (the other
 *          orchestrator uses 4290 to 4299 and the shared server 42xx, never bound here), the site's
 *          one origin (the relay's CORS and the admin panel's signed message name it), and where a run keeps its keys,
 *          data and screenshots (`~/.cache/bt-qa/<run>/`, never the repository).
 * Version: 0.2.0 (lane s36f1: the base from E2E_PORT_BASE; 0.1.0, lane s36b)
 * Sprint:  36 (pre-beta verification), lanes s36b and s36f1
 */
import { homedir } from "node:os";
import { join } from "node:path";

/**
 * The first of the stack's ten ports: 4300 (lane s36b) or 4310 (lane s36f1), from `E2E_PORT_BASE`; nothing else, so a
 * typo can never bind the shared server's 42xx (the fix round, diff audit L-2).
 */
export const BASES = ["4300", "4310"] as const;
export const BASE = (() => {
  const raw = process.env.E2E_PORT_BASE ?? "4300";
  if (!(BASES as readonly string[]).includes(raw)) throw new Error("E2E_PORT_BASE must be 4300 or 4310");
  return Number(raw);
})();

export const PORTS = {
  rpc: BASE,
  ws: BASE + 1,
  indexer: BASE + 2,
  api: BASE + 3,
  keeper: BASE + 4,
  house: BASE + 5,
  relay: BASE + 6,
  ledger: BASE + 7,
  site: BASE + 8,
  /** Surfpool's Studio, which 1.6.0 binds even with --no-studio. */
  studio: BASE + 9,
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
