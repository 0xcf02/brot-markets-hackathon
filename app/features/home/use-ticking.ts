/**
 * Purpose: the chain's time ticking each second from the last time the page read it (2026-11-13, the countdowns of
 *          a price campaign's slide), and a countdown as the design writes it, "26d 00h 40m 14s". Ticks only while the
 *          slide is the one on screen (`active`); the others show the time last read. Display only.
 * Version: 0.1.0
 * Sprint:  outside the roadmap, 2026-11-13
 */
"use client";

import { useEffect, useState } from "react";

/** `now` (Unix seconds, the chain's) plus the whole seconds since it was read, while `active`. */
export function useTicking(now: bigint, active: boolean): bigint {
  const [elapsed, setElapsed] = useState({ now, seconds: 0 });
  useEffect(() => {
    if (!active) return;
    const at = Date.now();
    const timer = setInterval(() => setElapsed({ now, seconds: Math.floor((Date.now() - at) / 1000) }), 1000);
    return () => clearInterval(timer);
  }, [now, active]);
  return elapsed.now === now ? now + BigInt(elapsed.seconds) : now;
}

const two = (n: bigint) => n.toString().padStart(2, "0");

/** The time left until `at`, "26d 00h 40m 14s", or null once it has passed. */
export function countdown(at: bigint, now: bigint): string | null {
  if (at <= now) return null;
  let s = at - now;
  const d = s / 86_400n;
  s %= 86_400n;
  return `${d}d ${two(s / 3_600n)}h ${two((s % 3_600n) / 60n)}m ${two(s % 60n)}s`;
}
