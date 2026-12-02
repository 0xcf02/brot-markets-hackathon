/**
 * Purpose: a rate cap and a 429 back-off for a race's scan on Pyth's service (Sprint 52, lane qs; Sprint 51 delta round D7): the
 *          keeper reads with the key the pusher shares, whose quota is not measured, and a race's catch-up (120 minutes a run, a cold
 *          restart of a 30-day race 43,200 requests) must never take it all. `RaceCap` counts every request the scan makes in the
 *          last 60 s and refuses the one past `perMin` (the scan stops there, quietly: the frontier stays and the next run goes on;
 *          nothing is "stuck" for being capped, but the race is MARKED and alerted once it has waited five minutes: race-duty.ts,
 *          race-alerts.ts `rate_limited`), and after a 429 it refuses everything for 30 s, doubling for each BURST of 429s in a row
 *          (one pause however many requests were in flight: a catch-up asks four minutes at once and all four answer 429) to 10
 *          minutes, until the service answers again. `capped` wraps a `HermesClient` so each real request, the joint ask and the
 *          ones for a feed alone alike, is counted. The cap is a SETTING (`KEEPER_RACE_REQUESTS_PER_MIN`, default 60: one a
 *          second, a keeper steadily scanning ten races uses ten a minute); what the key's real quota is needs a measurement
 *          that this lane did not make (a day of the service's own rate-limit headers, or its dashboard, with the pusher running).
 *          Only the race's scan goes through it: kind 19's price records and the other duties keep their own requests.
 *          A cap below `MIN_RACE_REQUESTS_PER_MIN` (5: a joint ask and the four feeds of a race alone) would never finish one minute of
 *          one race: it is refused at start with its reason, never silently kept.
 *          The cold catch-up of a 30-day race is 43,200 minutes, one request each: 12 hours at the default 60 a minute.
 * Version: 0.3.0 (Sprint 54: `stepLimit`, the in-step group's half of the minute; 0.2.0, the fix round: one pause a burst, the floor, the refusal; 0.1.0)
 * Sprint:  52 (lane qs)
 */
import { HermesRefused, type HermesClient } from "./pyth-hermes";

/** Requests a minute the races' scans may make together [PROP]: one a second. */
export const DEFAULT_RACE_REQUESTS_PER_MIN = 60;
const MAX_REQUESTS_PER_MIN = 600;
/** One minute of one race can take a joint ask and, the joint answering 404, each of its four feeds alone: five requests. */
export const MIN_RACE_REQUESTS_PER_MIN = 5;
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
  private readonly stepAt: number[] = [];
  private pausedUntil = 0;
  private limits = 0;
  /**
   * Sprint 54's fix round (the red team's L7): while set, the requests now made are a race IN STEP's, and the last minute may hold at most this many
   * of them (race-pass.ts sets it to half the cap while a race is catching up, so "in step first" cannot spend the whole minute and starve it).
   */
  stepLimit: number | null = null;

  constructor(readonly perMin = DEFAULT_RACE_REQUESTS_PER_MIN) {}

  /** Whether one more request may be made at `nowMs`; true counts it. */
  take(nowMs: number): boolean {
    if (nowMs < this.pausedUntil) return false;
    while (this.at.length > 0 && nowMs - this.at[0]! >= WINDOW_MS) this.at.shift();
    if (this.at.length >= this.perMin) return false;
    if (this.stepLimit !== null) {
      while (this.stepAt.length > 0 && nowMs - this.stepAt[0]! >= WINDOW_MS) this.stepAt.shift();
      if (this.stepAt.length >= this.stepLimit) return false;
      this.stepAt.push(nowMs);
    }
    this.at.push(nowMs);
    return true;
  }

  /** The service answered 429: nothing is asked for a while, longer for each BURST of 429s in a row (a 429 inside a pause is the same burst). */
  limited(nowMs: number) {
    if (nowMs < this.pausedUntil) return;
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

/**
 * `KEEPER_RACE_REQUESTS_PER_MIN`: unset or empty is the default; a whole number from 5 to 600 is the cap; anything else is REFUSED
 * (throws, so the keeper does not start with a cap that can never finish a minute), with the reason.
 */
export function capFromEnv(env: Record<string, string | undefined> = process.env): RaceCap {
  const raw = (env.KEEPER_RACE_REQUESTS_PER_MIN ?? "").trim();
  if (raw === "") return new RaceCap(DEFAULT_RACE_REQUESTS_PER_MIN);
  const n = Number(raw);
  if (!Number.isInteger(n) || n < MIN_RACE_REQUESTS_PER_MIN || n > MAX_REQUESTS_PER_MIN)
    throw new Error(
      `KEEPER_RACE_REQUESTS_PER_MIN=${raw} is refused: it must be a whole number from ${MIN_RACE_REQUESTS_PER_MIN} to ${MAX_REQUESTS_PER_MIN} ` +
        `(one minute of one race can take ${MIN_RACE_REQUESTS_PER_MIN} requests, so a lower cap would never finish it)`,
    );
  return new RaceCap(n);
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
