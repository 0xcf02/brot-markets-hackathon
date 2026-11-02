/**
 * Purpose: the mascot's moments on the board (Lucas, 2026-11-01: "socar o nosso mascote em alguns lugares" and an
 *          easter egg that makes sense for the page). Two of them: a card landing in a list called Done (or Feito,
 *          Pronto, Concluído) makes Baked pop up in the corner approving, with a short line; and typing "baked" anywhere
 *          on the board outside a field sends Baked across the bottom of the screen, kneading. Both are decorative
 *          (the text is announced politely), go away by themselves, and keep still under prefers-reduced-motion.
 * Version: 0.1.0
 * Sprint:  Brioche Q1, 2026-11-01
 */
"use client";

import { useCallback, useEffect, useRef, useState } from "react";

import { Baked, type Pose } from "./bits";

export const DONE_LIST = /^(done|feito|pronto|conclu[ií]do)$/i;
const CHEERS = ["Out of the oven.", "Golden crust. Nice.", "That one rose well.", "Baked to perfection.", "One less in the dough."];
const SECRET = "baked";

type Moment = { kind: "cheer" | "walk"; pose: Pose; line: string; key: number };

export function useBakedMoments() {
  const [moment, setMoment] = useState<Moment | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const typed = useRef("");

  const show = useCallback((m: Omit<Moment, "key">, ms: number) => {
    if (timer.current) clearTimeout(timer.current);
    setMoment({ ...m, key: Date.now() });
    timer.current = setTimeout(() => setMoment(null), ms);
  }, []);

  const landed = useCallback(
    (listTitle: string) => {
      if (!DONE_LIST.test(listTitle.trim())) return;
      show({ kind: "cheer", pose: "approve", line: CHEERS[Math.floor(Math.random() * CHEERS.length)] }, 2600);
    },
    [show],
  );

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement | null;
      if (e.ctrlKey || e.metaKey || e.altKey || !t || t.closest("input, textarea, select, [contenteditable]")) return;
      typed.current = (typed.current + e.key.toLowerCase()).slice(-SECRET.length);
      if (typed.current === SECRET) {
        typed.current = "";
        show({ kind: "walk", pose: "tapping", line: "Kneading your backlog…" }, 6200);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [show]);

  useEffect(() => () => void (timer.current && clearTimeout(timer.current)), []);

  const node = (
    <div aria-live="polite" className="pointer-events-none">
      <style>{`
        @keyframes brioche-pop { 0% { transform: translateY(120%) scale(.9); opacity: 0 } 18% { transform: translateY(-6%) scale(1.02); opacity: 1 }
          28% { transform: none } 82% { transform: none; opacity: 1 } 100% { transform: translateY(30%); opacity: 0 } }
        @keyframes brioche-walk { from { transform: translateX(-30vw) } to { transform: translateX(110vw) } }
        @media (prefers-reduced-motion: reduce) { .brioche-moment { animation: none !important } }
      `}</style>
      {moment ? (
        <div
          key={moment.key}
          className={
            moment.kind === "cheer"
              ? "brioche-moment fixed bottom-5 right-5 z-50 flex items-end gap-2"
              : "brioche-moment fixed bottom-3 left-0 z-50 flex items-end gap-2"
          }
          style={{
            animation:
              moment.kind === "cheer" ? "brioche-pop 2.6s var(--ease) both" : "brioche-walk 6.2s linear both",
          }}
          data-testid="brioche-baked"
        >
          <Baked pose={moment.pose} width={moment.kind === "cheer" ? 120 : 110} />
          <span className="mb-10 rounded-[var(--r)] bg-[var(--say-bg)] px-3 py-1.5 text-sm font-semibold text-[var(--say-fg)] shadow-[var(--shadow-pop)]">
            {moment.line}
          </span>
        </div>
      ) : null}
    </div>
  );
  return { landed, node };
}
