/**
 * Purpose: GET /healthz on a loopback address only (TP §3.5, "Health"): the keeper's last full cycle (what it tried,
 *          its SOL balance, the pending settlement work, `open_campaigns` against `max_open_campaigns`, the SOL held
 *          in the vaults, Pyth's programs), the mode and the settlement switch, the cycle count and the last cycle's
 *          error, if any. Every number that can pass 2^53 is a string, so the JSON never loses a lamport. Read-only;
 *          it never triggers work. POST /restart is routed only when a restart handler is given (the primary in
 *          Sprint 07); every other path answers 404. Since RPC round 3 (2026-11-23), with KEEPER_PACE=on, POST /wake
 *          (202) tells a waiting keeper a price was written (pace.ts): it can only end a wait early, never sooner than
 *          the cycle, so it needs no secret on this loopback port. Its body, at most 64 bytes, may name the slot the
 *          write landed in (wake-slot.ts); a body that does not is ignored.
 * Version: 0.4.0 (round 3: POST /wake; 0.3.0, Sprint 07 carry-over: the pending items and max_open_campaigns usage)
 * Sprint:  07 (standby keeper and watchdog); RPC round 3
 */
import type { CycleReport } from "./cycle";
import { RESTART_PATH } from "./restart";
import { WAKE_BODY_MAX } from "./wake-slot";

/** Round 3: our pusher's signal after each landed price write (pace.ts). */
export const WAKE_PATH = "/wake";

/** Round 3's review: a short body (the slot the write landed in, wake-slot.ts) is read; 202 whatever it says. */
async function wakeOn(request: Request, wake: (body: string) => void): Promise<Response> {
  const length = Number(request.headers.get("content-length") ?? "0");
  const body = length > 0 && length <= WAKE_BODY_MAX ? await request.text().catch(() => "") : "";
  wake(body);
  return new Response(null, { status: 202 });
}

export type KeeperState = {
  cluster: string;
  startedAt: string;
  cycles: number;
  last: CycleReport | null;
  lastError: string | null;
  /** primary or standby. */
  mode?: string;
  /** KEEPER_SETTLE: whether this keeper settles and pays (off by default; on for devnet v5 from day one, D3). */
  settle?: "on" | "off";
  /** Sprint 46's fix round: the armed Clock duties (clock-duty.ts), each with its next read and its reads so far. */
  duties?: unknown;
  /** Sprint 54, the keeper's day (stage 1): the count by lane, the floor, the reserves and the words; null without one. */
  day?: unknown;
};

export function startHealth(
  host: string,
  port: number,
  state: () => KeeperState,
  restart?: (request: Request) => Promise<Response>,
  wake?: (body: string) => void,
) {
  return Bun.serve({
    hostname: host,
    port,
    // No development error page, whatever NODE_ENV says: a throw never shows a stack trace (Sprint 08 security review).
    development: false,
    fetch(request) {
      const { pathname } = new URL(request.url);
      if (pathname === "/healthz") return Response.json(state());
      if (pathname === RESTART_PATH && restart) return restart(request);
      if (pathname === WAKE_PATH && wake && request.method === "POST") return wakeOn(request, wake);
      return new Response("not found", { status: 404 });
    },
  });
}
