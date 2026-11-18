/**
 * Purpose: when the home page's "Open now" carousel (home-feature.tsx) moves by itself: a slide every 5.5 s, on a phone
 *          as on a computer (2026-11-16, Ronaldo; it moved only for a mouse before), never with the system's "reduce
 *          motion", after the Pause button, while a mouse rests on it, while the keyboard is inside it, off screen or
 *          on a hidden page. A finger rests it: while it touches the row, and the next slide comes 10 s after the last
 *          touch ("volta a girar sozinho"). It never announces an automatic change.
 * Version: 0.1.0
 * Sprint:  outside the roadmap, 2026-11-16
 */
"use client";

import { useEffect, useRef, useState, useSyncExternalStore, type FocusEvent, type PointerEvent } from "react";

export const INTERVAL_MS = 5_500;
/** After a touch, the next slide comes this long after the finger left the row. */
export const QUIET_MS = 10_000;
const REDUCE = "(prefers-reduced-motion: reduce)";

/** A finger "down" this long is a lift the browser never reported, not a finger. */
const STUCK_MS = 60_000;

/** How long until the next slide may come, from the last move's timer and the last touch. */
export const waitFor = (now: number, touchedAt: number, pressing: boolean, interval = INTERVAL_MS): number =>
  pressing && now - touchedAt < STUCK_MS ? QUIET_MS : Math.max(interval, touchedAt + QUIET_MS - now);

const subscribeReduce = (notify: () => void) => {
  const query = matchMedia(REDUCE);
  query.addEventListener("change", notify);
  return () => query.removeEventListener("change", notify);
};
const subscribeShown = (notify: () => void) => {
  document.addEventListener("visibilitychange", notify);
  return () => document.removeEventListener("visibilitychange", notify);
};

/** A focus the keyboard brought; a tap or a click on a button is not one (old browsers count every focus). */
const byKeyboard = (el: EventTarget) => {
  try {
    return (el as Element).matches(":focus-visible");
  } catch {
    return true;
  }
};

/**
 * `next` shows the following slide and changes with the current one, which re-arms the timer. Spread `handlers` on the
 * carousel's root and pass `root` to it.
 */
export function useCarouselMotion(slides: number, next: () => void) {
  const root = useRef<HTMLElement>(null);
  const still = useSyncExternalStore(subscribeReduce, () => matchMedia(REDUCE).matches, () => true);
  const shown = useSyncExternalStore(subscribeShown, () => document.visibilityState === "visible", () => false);
  const [held, setHeld] = useState(false);
  const [mouse, setMouse] = useState(false);
  const [keys, setKeys] = useState(false);
  const [onScreen, setOnScreen] = useState(true);
  const touchedAt = useRef(-Infinity);
  const pressing = useRef(false);

  const auto = !still && slides > 1;
  const moving = auto && !held && !mouse && !keys && onScreen && shown;

  useEffect(() => {
    const el = root.current;
    if (!el || typeof IntersectionObserver === "undefined") return;
    const seen = new IntersectionObserver(([entry]) => setOnScreen(entry.isIntersecting));
    seen.observe(el);
    return () => seen.disconnect();
  }, []);

  useEffect(() => {
    if (!moving) return;
    let timer = 0;
    const arm = (ms: number) => {
      timer = window.setTimeout(() => {
        const rest = waitFor(performance.now(), touchedAt.current, pressing.current, 0);
        if (rest > 0) arm(rest);
        else next();
      }, ms);
    };
    arm(waitFor(performance.now(), touchedAt.current, pressing.current));
    return () => window.clearTimeout(timer);
  }, [moving, next]);

  const release = (event: PointerEvent) => {
    if (event.pointerType === "mouse") return;
    pressing.current = false;
    touchedAt.current = performance.now();
  };
  const handlers = {
    onPointerEnter: (event: PointerEvent) => event.pointerType === "mouse" && setMouse(true),
    onPointerLeave: (event: PointerEvent) => event.pointerType === "mouse" && setMouse(false),
    onPointerDown: (event: PointerEvent) => {
      if (event.pointerType === "mouse") return;
      pressing.current = true;
      touchedAt.current = performance.now();
    },
    onPointerUp: release,
    onPointerCancel: release, // the browser took the finger to scroll the row
    onFocus: (event: FocusEvent) => byKeyboard(event.target) && setKeys(true),
    onBlur: (event: FocusEvent) => !event.currentTarget.contains(event.relatedTarget as Node) && setKeys(false),
  };
  return { root, auto, held, toggle: () => setHeld((was) => !was), handlers };
}
