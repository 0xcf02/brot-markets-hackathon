/**
 * Purpose: the site's toasts, bottom right (full width on phones), four at most: a success or an error for a few
 *          seconds (errors longer), with an optional transaction link. A `sticky` toast stays until it is closed or
 *          its `action` is taken (the win notification: "See your win"); `onDismiss` runs when it is closed by hand.
 * Version: 0.2.0 (sticky toasts with an action and a picture, for the Victory Screen)
 * Sprint:  09 (site shell); the Victory Screen (outside the roadmap)
 */
"use client";

import { createContext, useCallback, useContext, useState, type ReactNode } from "react";
import { CircleAlert, CircleCheck, ExternalLink, X } from "lucide-react";

export type Toast = {
  kind: "success" | "error";
  title: string;
  description?: string;
  href?: string;
  /** Stays until closed or acted on. */
  sticky?: boolean;
  action?: { label: string; onClick: () => void };
  /** A picture in place of the icon (the site's own file). */
  image?: string;
  onDismiss?: () => void;
};
type Shown = Toast & { id: number };

const ToastContext = createContext<(toast: Toast) => number>(() => -1);
const DismissContext = createContext<(id: number) => void>(() => {});

/** Shows a toast for a few seconds (errors stay longer), or until closed when `sticky`; returns its id. */
export const useToast = () => useContext(ToastContext);
/** Takes a toast off the screen by its id, without running its `onDismiss` (a notice that no longer applies, such as a win of a wallet that left). */
export const useDismissToast = () => useContext(DismissContext);

let nextId = 0;

export function ToastProvider({ children }: { children: ReactNode }) {
  const [toasts, setToasts] = useState<Shown[]>([]);
  const dismiss = useCallback((id: number) => setToasts((all) => all.filter((t) => t.id !== id)), []);
  const push = useCallback(
    (toast: Toast) => {
      const id = nextId++;
      setToasts((all) => [...all.slice(-3), { ...toast, id }]);
      if (!toast.sticky) setTimeout(() => dismiss(id), toast.kind === "error" ? 10_000 : 6_000);
      return id;
    },
    [dismiss],
  );

  return (
    <ToastContext.Provider value={push}>
      <DismissContext.Provider value={dismiss}>
        {children}
        <div className="pointer-events-none fixed inset-x-4 bottom-4 z-50 flex flex-col items-end gap-2 sm:inset-x-auto sm:right-6">
          {toasts.map((t) => (
            <div
              key={t.id}
              role="status"
              className="pointer-events-auto flex w-full max-w-sm gap-3 rounded-xl border border-white/10 bg-zinc-900/95 p-4 shadow-2xl shadow-black/40 backdrop-blur"
            >
              {t.image ? (
                // eslint-disable-next-line @next/next/no-img-element -- a small local picture, no optimisation needed
                <img src={t.image} alt="" width={56} height={56} className="size-14 shrink-0 object-contain" />
              ) : t.kind === "success" ? (
                <CircleCheck className="mt-0.5 size-5 shrink-0 text-emerald-400" />
              ) : (
                <CircleAlert className="mt-0.5 size-5 shrink-0 text-rose-400" />
              )}
              <div className="min-w-0 flex-1 text-sm">
                <p className="font-medium text-zinc-100">{t.title}</p>
                {t.description && <p className="mt-0.5 break-words text-zinc-400">{t.description}</p>}
                {t.href && (
                  <a
                    href={t.href}
                    target="_blank"
                    rel="noreferrer"
                    className="mt-1.5 inline-flex items-center gap-1 text-emerald-400 hover:text-emerald-300"
                  >
                    View transaction <ExternalLink className="size-3.5" />
                  </a>
                )}
                {t.action && (
                  <button
                    type="button"
                    onClick={() => {
                      dismiss(t.id);
                      t.action?.onClick();
                    }}
                    className="mt-1.5 font-semibold text-amber-300 hover:text-amber-200"
                  >
                    {t.action.label} →
                  </button>
                )}
              </div>
              <button
                type="button"
                onClick={() => {
                  dismiss(t.id);
                  t.onDismiss?.();
                }}
                className="h-fit rounded p-0.5 text-zinc-500 hover:text-zinc-200"
                aria-label="Dismiss"
              >
                <X className="size-4" />
              </button>
            </div>
          ))}
        </div>
      </DismissContext.Provider>
    </ToastContext.Provider>
  );
}
