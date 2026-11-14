/**
 * Purpose: the amount won counting up when the Victory Screen opens, as the founder's redesign does (1.1 s, easing out):
 *          the number climbs from zero to the amount shown, with the amount's own decimals, and the exact text takes
 *          over at the end. Nothing moves for a visitor who asked the system for reduced motion.
 * Version: 0.1.1 (never below zero on the first frame)
 * Sprint:  outside the roadmap (the Victory Screen, Brioche card #100)
 */
"use client";

import { useEffect, useState } from "react";

import { countOf } from "./present";

const DURATION = 1100;

/** `shown` ("+3.17 SOL") while counting: the same text with the number rising from zero. */
export function useCountUp(shown: string): string {
  const [k, setK] = useState(0);
  useEffect(() => {
    const still = typeof window.matchMedia === "function" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    let frame = 0;
    const t0 = performance.now();
    const step = (now: number) => {
      // A frame's time is when the frame began, which can come before `t0`: never below zero (no "+-0.23 SOL").
      const done = still ? 1 : Math.min(1, Math.max(0, (now - t0) / DURATION));
      setK(done);
      if (done < 1) frame = requestAnimationFrame(step);
    };
    frame = requestAnimationFrame(step);
    return () => cancelAnimationFrame(frame);
  }, [shown]);
  if (k >= 1) return shown;
  const { value, decimals } = countOf(shown);
  const now = (value * (1 - Math.pow(1 - k, 3))).toFixed(decimals);
  return shown.replace(/[\d,]+(?:\.\d+)?/, now);
}
