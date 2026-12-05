/**
 * Purpose: a simulated cluster for the keeper's Clock duties (src/clock-duty.ts; Sprint 46, lane qs): its slots advance
 *          at their own pace while the keeper only knows the pace it measured, a timer fires on a virtual clock, every
 *          Clock read is counted (and may fail, as a 429 does), and every resolve is recorded at the Clock it would
 *          read, `resolved` when the program would decide there, `notYet` otherwise, or as the test scripts it.
 * Version: 0.1.1 (2026-11-30: `runUntil` settles the WebCrypto work a timer started before it moves the clock, the
 *          flake of crossing-duty and crossing-fallback carried from Sprint 53)
 * Sprint:  46 (lane qs, the fix round)
 */
import { ReaderKind, type Campaign, type ChainTime } from "@brot/sdk/read";

import type { OpenCampaign } from "../../src/campaigns";
import { createClockDuties, DUTY_HORIZON_MS, type DutyDeps } from "../../src/clock-duty";
import { CLOCK_SYSVAR, decidable, SLOTS_PER_EPOCH } from "../../src/clock-rules";
import type { AttemptResult } from "../../src/resolve";

export const S0 = 524_000_000n;
export const T0 = 1_800_000_000_000; // ms
export const ACTUAL_MS = 235;

/**
 * WebCrypto calls in flight. A landing signs its transaction and derives its PDAs through `crypto.subtle`, whose
 * promises resolve off the event loop's turns: on a loaded machine they outlast any fixed number of turns, so a landing
 * a timer started reached the cluster after `runUntil` had moved the virtual clock on, and the record was stamped at the
 * next timer or at `until` (a cycle late: 32 failing runs in 40 of crossing-duty and crossing-fallback with 12 busy
 * cores, 2026-11-30). Counting them lets `runUntil` wait for that work. The wrapper changes no result.
 */
let cryptoInFlight = 0;
const subtle = globalThis.crypto.subtle as unknown as Record<
  string,
  ((...args: unknown[]) => Promise<unknown>) & { counted?: true }
>;
for (const name of ["digest", "sign", "verify", "importKey", "exportKey", "generateKey", "deriveBits", "deriveKey"]) {
  const original = subtle[name];
  if (typeof original !== "function" || original.counted) continue;
  const counted = (...args: unknown[]) => {
    cryptoInFlight += 1;
    return original.apply(globalThis.crypto.subtle, args).finally(() => {
      cryptoInFlight -= 1;
    });
  };
  Object.defineProperty(counted, "counted", { value: true });
  Object.defineProperty(subtle, name, { value: counted, configurable: true, writable: true });
}

/** Lets the work a timer started finish: no WebCrypto call in flight, then `quiet` event-loop turns in a row. */
export async function settle(quiet: number) {
  const giveUp = Date.now() + 10_000;
  for (let idle = 0; idle < quiet;) {
    if (Date.now() > giveUp) throw new Error("clock-sim: the work a timer started did not settle in 10 s");
    await new Promise((done) => setTimeout(done, 0));
    idle = cryptoInFlight > 0 ? 0 : idle + 1;
  }
}

/** A cluster whose slot advances every `actualMs` from `S0` at `T0`, its Clock in whole seconds. */
export function cluster(actualMs = ACTUAL_MS) {
  let t = T0;
  const timers: { at: number; run: () => void }[] = [];
  const chainAt = (ms: number): ChainTime => {
    const slot = S0 + BigInt(Math.floor((ms - T0) / actualMs));
    return { slot, epoch: slot / SLOTS_PER_EPOCH, unixTimestamp: BigInt(Math.floor(ms / 1_000)) };
  };
  return {
    now: () => t,
    chain: () => chainAt(t),
    setTimer: (run: () => void, ms: number) => timers.push({ at: t + ms, run }),
    /** Runs every timer due until `until`, in order, the virtual clock at each one's time. */
    async runUntil(until: number) {
      for (;;) {
        timers.sort((a, b) => a.at - b.at);
        const next = timers[0];
        if (!next || next.at > until) break;
        timers.shift();
        t = next.at;
        next.run();
        await settle(4); // the clock moves to the next timer only once this one's work is done
      }
      t = Math.max(t, until);
      // A landing started by the last timer finishes before the caller looks.
      await settle(8);
    },
  };
}

let n = 0;
export const open = (over: Partial<Campaign>, address?: string): OpenCampaign =>
  ({
    address: address ?? `Camp${String(++n).padStart(40, "1")}`,
    campaign: { kind: ReaderKind.ClockAtLeast, metricAccount: CLOCK_SYSVAR, epoch: 0n, ...over },
  }) as unknown as OpenCampaign;

export type Script = {
  /** Clock reads that fail (a 429), by their index from 0. */
  failReads?: Set<number>;
  /** Resolve attempts answered as given, by their index from 0; the rest by the program's rule. */
  attempts?: Map<number, AttemptResult["attempt"]>;
  pace?: () => Promise<number | null>;
  active?: () => boolean;
};

/** The duties over a simulated cluster, the keeper measuring `measuredMs` a slot; every resolve's Clock recorded. */
export function harness(measuredMs: number, script: Script = {}, deps: Partial<DutyDeps> = {}) {
  const c = cluster();
  const resolved: { at: ChainTime; attempt: string; campaign: string }[] = [];
  const alerts: string[] = [];
  let [clockReads, attempts, inFlight, maxInFlight] = [0, 0, 0, 0];
  const duties = createClockDuties({
    resolve: async (o) => {
      inFlight += 1;
      maxInFlight = Math.max(maxInFlight, inFlight);
      await new Promise((done) => setTimeout(done, 0));
      const at = c.chain();
      const scripted = script.attempts?.get(attempts++);
      const attempt = scripted ?? (decidable(o.campaign, at) ? "resolved" : "notYet");
      resolved.push({ at, attempt, campaign: o.address });
      inFlight -= 1;
      return { attempt, campaign: o.address as never, detail: null } as AttemptResult;
    },
    readClock: async () => {
      const index = clockReads++;
      if (script.failReads?.has(index)) throw new Error("429");
      return c.chain();
    },
    pace: script.pace ?? (async () => measuredMs),
    horizonMs: DUTY_HORIZON_MS,
    active: script.active,
    now: c.now,
    setTimer: c.setTimer,
    alert: (reason, campaign) => void alerts.push(`${reason}:${campaign}`),
    ...deps,
  });
  const landed = () => resolved.filter((r) => r.attempt === "resolved");
  return { c, duties, resolved, landed, alerts, reads: () => clockReads, maxInFlight: () => maxInFlight };
}

/** The slot crossed `secs` after the deadline (negative: before it), at the cluster's own pace. */
export const slotAt = (deadline: bigint, secs: number) =>
  S0 + BigInt(Math.floor((Number(deadline) * 1_000 + secs * 1_000 - T0) / ACTUAL_MS));

/** A deadline `secs` after the cluster's start. */
export const deadlineIn = (secs: number) => BigInt(T0 / 1_000) + BigInt(secs);
