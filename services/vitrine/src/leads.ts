/**
 * Purpose: the rows about people, from the database (queries-guarded.ts's counter, queries.ts's feed) to what the
 *          panel shows: the counter's leads, each with its name, email and handle (Lucas, 2026-11-02: partners must
 *          know whom to write to), whether it replied, its Croissant request and its open call request with the two
 *          times it proposed; and the feed's events. Event details stay cut (safeDetail): what a lead typed never
 *          leaves the service. Moved out of shape.ts on 2026-11-03 to keep both files short.
 * Version: 0.1.0 (2026-11-03: replied and the open call request on the counter)
 * Sprint:  Vitrine, the outreach dashboard (2026-11-02)
 */
import { iso, num } from "./shape";

type Json = Record<string, unknown>;

/** An event's details, cut to what the panel may show: a slide's index and a step's name. What a lead typed into a
 *  form (a handle, a name, a message) never leaves the service, even unshown, since the counter is drawn in the browser. */
export function safeDetail(raw: unknown): Json {
  const d = (raw ?? {}) as Json;
  const out: Json = {};
  if (Number.isInteger(d.index)) out.index = d.index;
  if (typeof d.step === "string" && /^[a-z_]{1,24}$/.test(d.step)) out.step = d.step;
  return out;
}

/** A lead's own text (a name, a handle): control characters out, trimmed, cut to `max`; null when nothing is left. */
export function plain(v: unknown, max: number): string | null {
  if (typeof v !== "string") return null;
  const s = v
    .replace(/\p{Cc}/gu, "")
    .trim()
    .slice(0, max);
  return s === "" ? null : s;
}

const category = (v: unknown) => (v === null || v === undefined ? null : num(v));

export function counterOf(rows: readonly Json[]) {
  return rows.map((r) => ({
    id: num(r.id),
    code: String(r.code),
    name: plain(r.name, 60),
    email: plain(r.email, 254),
    handle: plain(r.handle, 60),
    category: category(r.category),
    stage: String(r.stage),
    points: num(r.points),
    profile: typeof r.profile === "string" ? r.profile : null,
    slides: num(r.slides),
    replied: r.replied === true,
    last: r.last_type ? { type: String(r.last_type), detail: safeDetail(r.last_details), at: iso(r.last_at) } : null,
    croissant: r.croissant_id
      ? { id: num(r.croissant_id), status: String(r.croissant_status), at: iso(r.croissant_at) }
      : null,
    call: r.call_id
      ? { id: num(r.call_id), slot1: iso(r.call_slot1), slot2: iso(r.call_slot2), at: iso(r.call_at) }
      : null,
  }));
}

export function feedOf(rows: readonly Json[]) {
  return rows.map((r) => ({
    type: String(r.type),
    detail: safeDetail(r.details),
    at: iso(r.occurred_at),
    code: typeof r.code === "string" ? r.code : null,
    category: category(r.category),
  }));
}
