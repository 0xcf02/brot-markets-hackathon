/**
 * Purpose: the campaign page's right column (Sprint 36 lane s36f1's fix round): sticky while it fits the window, and
 *          plain (`.cp-side.is-tall`, app/styles/ui/campaign.css) once its content is taller than the window below the
 *          top bar, so its last blocks (the creator's cancel, "Pay with a voucher", the wallet's own entry) scroll into
 *          view instead of staying under the fold of a stuck column. The pre-beta re-runs found both the voucher box and
 *          the cancel below a 900 px window's fold. Measured on mount, on every resize of the column and of the window.
 * Version: 0.1.0
 * Sprint:  36 (pre-beta verification), fix lane s36f1
 */
"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";

/** The sticky column's `top` (campaign.css) plus a margin under it: taller than the window less this, it scrolls. */
export const STICKY_ROOM_PX = 100;

/** Whether a column `height` px tall fits a window `windowHeight` px tall under the top bar. */
export const tooTall = (height: number, windowHeight: number) => height > windowHeight - STICKY_ROOM_PX;

export function SideColumn({ children }: { children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  const [tall, setTall] = useState(false);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const measure = () => setTall(tooTall(el.scrollHeight, window.innerHeight));
    measure();
    const seen = new ResizeObserver(measure);
    seen.observe(el);
    window.addEventListener("resize", measure);
    return () => {
      seen.disconnect();
      window.removeEventListener("resize", measure);
    };
  }, []);
  return (
    <div ref={ref} className={tall ? "cp-side is-tall" : "cp-side"} data-tall={tall ? "1" : "0"}>
      {children}
    </div>
  );
}
