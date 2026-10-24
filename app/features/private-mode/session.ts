/**
 * Purpose: where the anonymous mode keeps its secret while the tab is open: sessionStorage, which the browser drops
 *          when the tab closes, so a campaign wallet is never left on a shared computer. Losing it costs nothing: the
 *          main wallet signs the same message again and the same wallet comes back (keys.ts). Every change is
 *          announced on `window`, so the wallet list and the anonymous page follow it.
 * Version: 0.1.0
 * Sprint:  Privacy Week (Superteam Brasil), outside the roadmap
 */
import { fromHex, toHex } from "./keys";

const KEY = "brot.anonymous.v1";
export const SESSION_EVENT = "brot:anonymous-session";

export type AnonymousSession = { master: Uint8Array; index: number };

export function readSession(): AnonymousSession | null {
  try {
    const raw = typeof sessionStorage === "undefined" ? null : sessionStorage.getItem(KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as { master?: unknown; index?: unknown };
    if (typeof parsed.master !== "string" || parsed.master.length !== 64) return null;
    const index = Number.isInteger(parsed.index) ? Number(parsed.index) : 0;
    return { master: fromHex(parsed.master), index };
  } catch {
    return null;
  }
}

const announce = () => window.dispatchEvent(new Event(SESSION_EVENT));

export function writeSession(session: AnonymousSession) {
  try {
    sessionStorage.setItem(KEY, JSON.stringify({ master: toHex(session.master), index: session.index }));
  } finally {
    announce();
  }
}

export function clearSession() {
  try {
    sessionStorage.removeItem(KEY);
  } finally {
    announce();
  }
}
