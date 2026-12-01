/**
 * Purpose: the day's wiring (Sprint 54, lane qs, the day's stage 1; design v2 R1). ONE transport, six clients: one per lane (F, W, N, D, P, Q), each
 *          counting every request into its lane before the request leaves (`withCallCount`) and, as before, into Sprint 53's call budget
 *          (call-budget.ts, which still GATES until stage 2) and the minute line's counter, so the budget's count equals the sum of the six lanes. The
 *          clients take a transport, not a URL: the tests' kit has none. `onLane` hands a duty the landing of its lane: the same landing with that
 *          lane's client as `rpc`; a landing without lanes (the house opener, the standby, every older test) is returned unchanged. `startDay` builds
 *          everything main.ts needs: the count, the day file (booted before the first call), the clients and the minute's timer.
 * Version: 0.1.0
 * Sprint:  54 (lane qs, the keeper's day, stage 1)
 */
import { createSolanaRpcFromTransport, type RpcTransport } from "@solana/kit";
import { PROGRAM_ID, withCallCount, withPlainIntegers, type RpcCalls, type SolanaRpc } from "@brot/sdk/read";

import type { ChainView } from "./chain";
import { createCallDay, LANES, type CallDay, type Lane } from "./call-day";
import type { DayConfig } from "./day-config";
import { createDayFile, type FileIo } from "./day-file";
import { dayViewOf } from "./day-view";

export type LaneClients = Readonly<Record<Lane, SolanaRpc>>;

/** The six clients over one transport; each request is counted in its lane, then in `also` (the budget and the minute line). */
export function laneClients(o: {
  transport: RpcTransport;
  day: CallDay;
  also?: RpcCalls;
  /** Hears every call with its lane and method, before the request leaves (a test's tally across rolls; production passes none). */
  tap?: (lane: Lane, method: string) => void;
  /** Wraps each client (the keeper's event watch); the identity by default. */
  wrap?: (rpc: SolanaRpc) => SolanaRpc;
  /** The production transport writes bigints as plain numbers (the SDK's `rpcFor` does); the tests' kit does not. */
  plain?: boolean;
}): LaneClients {
  const wrap = o.wrap ?? ((rpc) => rpc);
  const client = (lane: Lane): SolanaRpc => {
    const counting: RpcCalls = {
      count(method) {
        o.day.count(lane, method);
        o.also?.count(method);
        o.tap?.(lane, method);
      },
      take: () => null,
    };
    const counted = withCallCount(o.transport, counting);
    return wrap(createSolanaRpcFromTransport(o.plain ? withPlainIntegers(counted) : counted) as unknown as SolanaRpc);
  };
  return Object.fromEntries(LANES.map((lane) => [lane, client(lane)])) as LaneClients;
}

/** `landing` with its lane's client as `rpc`; unchanged when it carries no lanes. */
export function onLane<T extends { rpc: SolanaRpc; lanes?: LaneClients }>(landing: T, lane: Lane): T {
  return landing.lanes ? { ...landing, rpc: landing.lanes[lane] } : landing;
}

export type Day = ReturnType<typeof startDay>;

/**
 * Everything the keeper's day needs at start. The file is read and written FIRST (before any call is made over the clients); with no path the count
 * lives in memory (`no_state`). `timer` is the minute's write (an interval, unref'd); a test passes none and ticks the file itself.
 */
export function startDay(o: {
  config: DayConfig;
  transport: RpcTransport;
  cluster: string;
  cycleMs: number;
  batchMax: number;
  nowMs?: () => number;
  also?: RpcCalls;
  tap?: (lane: Lane, method: string) => void;
  wrap?: (rpc: SolanaRpc) => SolanaRpc;
  plain?: boolean;
  io?: FileIo;
  timer?: boolean;
}) {
  const nowMs = o.nowMs ?? Date.now;
  const file: { current: ReturnType<typeof createDayFile> | null } = { current: null };
  const day = createCallDay({
    allowance: o.config.allowance,
    nowMs,
    cycleMs: o.cycleMs,
    batchMax: o.batchMax,
    onCount: () => file.current?.noteCall(),
  });
  if (o.config.statePath === null) day.word("no_state");
  else {
    file.current = createDayFile({ path: o.config.statePath, program: PROGRAM_ID, cluster: o.cluster, nowMs, day, io: o.io });
    file.current.boot();
  }
  const clients = laneClients({ transport: o.transport, day, also: o.also, tap: o.tap, wrap: o.wrap, plain: o.plain });
  if (o.timer) setInterval(() => file.current?.tick(), 1_000).unref();
  return {
    day,
    lanes: clients,
    rpc: clients.F,
    file,
    /** SIGTERM: the clean-stop mark. */
    stop: () => void file.current?.stop(),
    /** A finished cycle: its F calls, the wait the pace asked for and its span (call-day.ts's `r`). */
    cycleDone: (c: Parameters<CallDay["cycleDone"]>[0]) => day.cycleDone(c),
    /** The cycle's view, as the day's reserves (day-view.ts); no call is made. */
    seen: (view: ChainView, clockArmed: number) => day.setView(dayViewOf(view, { clockArmed })),
    /** A head batch: the roll's witness; a roll writes the file. */
    observeHead(chainUnixSecs: bigint | number) {
      if (day.observeHead(chainUnixSecs)) file.current?.rolled();
    },
  };
}

/**
 * The fields of the `rpc-minute` line (RPC round 3, with Sprint 53's `day`, the calls Sprint 53's budget counted): the counts by method, RPC B's apart,
 * and, with a day, its status (`dayStatus`: `used`, `allowance`, `t`, the six lanes, the floor a day and `r`'s state, `resF`, `resD` with its `seenD`,
 * `resP`, the words). Stage 1 has no breakers and no pots waiting, so the line does not name them.
 */
export function minuteLine(o: {
  counts: Record<string, number> | null;
  countsB: Record<string, number> | null;
  used: number;
  day: Day | null;
}) {
  return {
    counts: o.counts ?? {},
    day: o.used,
    ...(o.day ? { dayStatus: o.day.day.status() } : {}),
    ...(o.countsB ? { rpcB: o.countsB } : {}),
  };
}
