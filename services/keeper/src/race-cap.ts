/**
 * Purpose: a rate cap and a 429 back-off for a race's scan on Pyth's service (Sprint 52, lane qs; Sprint 51 delta round D7): the
 *          keeper reads with the key the pusher shares, whose quota is not measured, and a race's catch-up (120 minutes a run, a cold
 *          restart of a 30-day race 43,200 requests) must never take it all. `RaceCap` counts every request the scan makes in the
 *          last 60 s and refuses the one past `perMin` (the scan stops there, quietly: the frontier stays and the next run goes on;
 *          nothing is "stuck" for being capped), and after a 429 it refuses everything for 30 s, doubling each 429 in a row to 10
 *          minutes, until the service answers again. `capped` wraps a `HermesClient` so each real request, the joint ask and the
 *          ones for a feed alone alike, is counted. The cap is a SETTING (`KEEPER_RACE_REQUESTS_PER_MIN`, default 60: one a
 *          second, a keeper steadily scanning ten races uses ten a minute); what the key's real quota is needs a measurement
 *          that this lane did not make (a day of the service's own rate-limit headers, or its dashboard, with the pusher running).
 *          Only the race's scan goes through it: kind 19's price records and the other duties keep their own requests.
 * Version: 0.1.0
 * Sprint:  52 (lane qs)
 */
import { HermesRefused, type HermesClient } from "./pyth-hermes";

/** Requests a minute the races' scans may make together [PROP]: one a second. */
export const DEFAULT_RACE_REQUESTS_PER_MIN = 60;
const MAX_REQUESTS_PER_MIN = 600;
/** The first pause after a 429, doubled for each one in a row, at most `PAUSE_MAX_MS` [PROP]. */
export const PAUSE_FIRST_MS = 30_000;
export const PAUSE_MAX_MS = 600_000;
const WINDOW_MS = 60_000;

/** Thrown by a capped client when the cap or a pause refuses a request: not a failure of the service. */
export class RateCapped extends Error {
  constructor(readonly paused: boolean) {
    super(paused ? "paused after a 429" : "the race scan's request cap is spent");
  }
}

export class RaceCap {
  private readonly at: number[] = [];
  private pausedUntil = 0;
  private limits = 0;

  constructor(readonly perMin = DEFAULT_RACE_REQUESTS_PER_MIN) {}

  /** Whether one more request may be made at `nowMs`; true counts it. */
  take(nowMs: number): boolean {
    if (nowMs < this.pausedUntil) return false;
    while (this.at.length > 0 && nowMs - this.at[0]! >= WINDOW_MS) this.at.shift();
    if (this.at.length >= this.perMin) return false;
    this.at.push(nowMs);
    return true;
  }

  /** The service answered 429: nothing is asked for a while, longer for each 429 in a row. */
  limited(nowMs: number) {
    this.limits++;
    this.pausedUntil = nowMs + Math.min(PAUSE_MAX_MS, PAUSE_FIRST_MS * 2 ** (this.limits - 1));
  }

  /** The service answered (anything but a 429): the run of 429s is over. */
  answered() {
    this.limits = 0;
  }

  paused = (nowMs: number) => nowMs < this.pausedUntil;
  /** Requests made in the last minute (health and tests). */
  used = (nowMs: number) => this.at.filter((t) => nowMs - t < WINDOW_MS).length;
}

/** `KEEPER_RACE_REQUESTS_PER_MIN`: a whole number from 1 to 600, else the default (never a reason to stop the keeper). */
export function capFromEnv(env: Record<string, string | undefined> = process.env): RaceCap {
  const n = Number(env.KEEPER_RACE_REQUESTS_PER_MIN ?? "");
  return new RaceCap(Number.isInteger(n) && n >= 1 && n <= MAX_REQUESTS_PER_MIN ? n : DEFAULT_RACE_REQUESTS_PER_MIN);
}

/** `hermes` with every request counted by `cap`; a request the cap refuses throws `RateCapped` and never reaches the service. */
export function capped(hermes: HermesClient, cap: RaceCap, now: () => number): HermesClient {
  const gate = async <T>(call: () => Promise<T>): Promise<T> => {
    const at = now();
    if (!cap.take(at)) throw new RateCapped(cap.paused(at));
    try {
      const answer = await call();
      cap.answered();
      return answer;
    } catch (error) {
      if (error instanceof HermesRefused) {
        if (error.status === 429) cap.limited(now());
        else cap.answered();
      }
      throw error;
    }
  };
  return {
    updateAt: (feeds, at) => gate(() => hermes.updateAt(feeds, at)),
    ...(hermes.updatesAt ? { updatesAt: (feeds: readonly string[], at: bigint) => gate(() => hermes.updatesAt!(feeds, at)) } : {}),
  };
}
