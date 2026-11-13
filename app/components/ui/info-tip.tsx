/**
 * Purpose: the "i" that keeps a long explanation one tap away (the founder's /open redesign, 2026-11-12): a small round
 *          button beside a label opens a bubble on hover, on focus and on a tap (a phone has no hover), and Escape, a tap
 *          elsewhere or the scroll closes it. The bubble's words are always in the page, hidden until opened, and the
 *          button names them as its description, so a screen reader reads them with the label and a notice that moves
 *          into a bubble is still on its screen. The bubble is placed in the viewport (fixed), so a scrolling panel
 *          never clips it and a phone never scrolls sideways for it.
 * Version: 0.1.0
 * Sprint:  outside the roadmap: the /open redesign (2026-11-12)
 */
"use client";

import { useCallback, useEffect, useId, useLayoutEffect, useRef, useState, type ReactNode } from "react";

import { cx } from "./cx";

const GAP = 6;
const EDGE = 12;

export function InfoTip({
  label,
  children,
  className,
}: {
  /** What the button says to a screen reader: "About the target", "About Account rent". */
  label: string;
  children: ReactNode;
  className?: string;
}) {
  const id = useId();
  const button = useRef<HTMLButtonElement>(null);
  const bubble = useRef<HTMLSpanElement>(null);
  const [open, setOpen] = useState(false);
  const [pinned, setPinned] = useState(false);
  const [place, setPlace] = useState<{ top: number; left: number } | null>(null);
  const leave = useRef<ReturnType<typeof setTimeout> | null>(null);
  const shown = open || pinned;

  const close = useCallback(() => (setOpen(false), setPinned(false)), []);
  const hoverIn = () => (leave.current && clearTimeout(leave.current), setOpen(true));
  // A short delay lets the pointer cross the gap from the "i" to the bubble.
  const hoverOut = () => (leave.current = setTimeout(() => setOpen(false), 120));

  useLayoutEffect(() => {
    if (!shown || !button.current || !bubble.current) return setPlace(null);
    const at = button.current.getBoundingClientRect();
    const box = bubble.current.getBoundingClientRect();
    const vw = document.documentElement.clientWidth;
    const below = at.bottom + GAP + box.height <= window.innerHeight - EDGE || at.top < box.height + GAP + EDGE;
    const left = Math.min(Math.max(at.left - 10, EDGE), Math.max(EDGE, vw - box.width - EDGE));
    setPlace({ top: below ? at.bottom + GAP : at.top - GAP - box.height, left });
  }, [shown]);

  useEffect(() => {
    if (!shown) return;
    const away = (e: Event) => {
      const t = e.target as Node;
      if (!button.current?.contains(t) && !bubble.current?.contains(t)) close();
    };
    const key = (e: KeyboardEvent) => e.key === "Escape" && close();
    document.addEventListener("pointerdown", away);
    document.addEventListener("keydown", key);
    window.addEventListener("scroll", close, true);
    window.addEventListener("resize", close);
    return () => {
      document.removeEventListener("pointerdown", away);
      document.removeEventListener("keydown", key);
      window.removeEventListener("scroll", close, true);
      window.removeEventListener("resize", close);
    };
  }, [shown, close]);

  return (
    <span className={cx("tip", className)} onMouseEnter={hoverIn} onMouseLeave={hoverOut}>
      <button
        ref={button}
        type="button"
        className="tip-i"
        aria-label={label}
        aria-describedby={`${id}-b`}
        aria-expanded={shown}
        onFocus={() => setOpen(true)}
        onBlur={() => setOpen(false)}
        // A first tap pins it open (a phone's tap also focuses it); a second closes it.
        onClick={() => (shown && pinned ? close() : setPinned(true))}
      >
        i
      </button>
      <span
        ref={bubble}
        id={`${id}-b`}
        role="tooltip"
        className="tip-b"
        data-open={shown ? "true" : undefined}
        style={place ? { top: place.top, left: place.left } : { visibility: shown ? "hidden" : undefined }}
      >
        {children}
      </span>
    </span>
  );
}
