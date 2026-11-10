/**
 * Purpose: an ISO moment from Vitrine shown in the reader's own time (discord/local-time.tsx), or a dash when there is
 *          none, so every component writes a time the same way.
 * Version: 0.1.0
 * Sprint:  Vitrine, the outreach dashboard (2026-11-02)
 */
import { LocalTime } from "../discord/local-time";

export function When({ iso }: { iso: string | null }) {
  const ms = iso ? Date.parse(iso) : Number.NaN;
  return Number.isFinite(ms) ? <LocalTime ms={ms} /> : <span>—</span>;
}
