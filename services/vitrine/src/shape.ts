/**
 * Purpose: the pure half of Vitrine: database rows (queries.ts) turned into what the panel shows. The conveyor's steps,
 *          the oven (today's cap as brot_claim_batch computes it, the guard's rates and the next batch), the rates by
 *          category and by text with the best of each (only past a minimum sample), the median time to hot, the deck's
 *          drop-off and the counter's rows, each with the lead's name, email and handle (Lucas, 2026-11-02: partners
 *          must know whom to write to). Event details stay cut (safeDetail). No I/O here, so the tests cover every number.
 * Version: 0.3.0 (2026-11-03: the conveyor's "Asked" split into Deck and Croissant)
 * Sprint:  Vitrine, the outreach dashboard (2026-11-02)
 */
type Json = Record<string, unknown>;

/** A rate needs this many people behind it before the panel calls it the best. */
export const MIN_SAMPLE = 50;
/** n8n's scheduler (flow 2) claims a batch every 10 minutes. */
export const SCHEDULER_MS = 10 * 60_000;

const num = (v: unknown, fallback = 0): number => {
  const n = typeof v === "string" ? Number(v) : (v as number);
  return Number.isFinite(n) ? n : fallback;
};
const iso = (v: unknown): string | null =>
  v instanceof Date ? v.toISOString() : typeof v === "string" ? new Date(v).toISOString() : null;
const ratio = (part: number, whole: number): number | null => (whole > 0 ? part / whole : null);

export const STEPS = ["sent", "delivered", "opened", "clicked", "welcome", "deck", "croissant", "hot", "table"] as const;
export type Step = { step: (typeof STEPS)[number]; count: number };

export function conveyorOf(row: Json): { steps: Step[]; warm: number } {
  const steps = STEPS.map((step) => ({ step, count: num(row[step === "table" ? "table_" : step]) }));
  return { steps, warm: num(row.warm) };
}

/** A step is judged a leak only when this many people reached the step before it (0 of 1 says nothing). */
export const MIN_LEAK = 20;

/** The step (after the first) that keeps the smallest share of the one before it; null when nothing moved. */
export function leakiest(steps: readonly Step[]): Step["step"] | null {
  let worst: Step["step"] | null = null;
  let keep = Infinity;
  for (let i = 1; i < steps.length; i++) {
    if (steps[i - 1].count < MIN_LEAK) continue;
    const r = ratio(steps[i].count, steps[i - 1].count);
    if (r !== null && r < keep) [keep, worst] = [r, steps[i].step];
  }
  return worst;
}

/** Today's cap, the way brot_claim_batch reads it: the plan's day, or the step ramp; then max_total; then the day's own. */
export function capOf(sending: Json, ramp: Json, today: string): number {
  const plan = (ramp.plan ?? {}) as Json;
  const start = typeof ramp.start === "string" ? ramp.start : today;
  const day = Math.floor((Date.parse(today) - Date.parse(start)) / 86_400_000) + 1;
  const stepped = Math.min(Math.max(day, 0) * num(ramp.step), num(ramp.max_touch1, Infinity));
  const touch1 = plan[today] !== undefined ? num(plan[today]) : stepped;
  let cap = ramp.max_total !== undefined ? num(ramp.max_total) : touch1;
  if (sending.cap_date === today) cap = Math.min(cap, num(sending.cap_today));
  return cap;
}

export function ovenOf(row: Json, now: Date) {
  const sending = (row.sending ?? {}) as Json;
  const guard = (row.guard ?? {}) as Json;
  const ramp = (row.ramp ?? {}) as Json;
  const paused = sending.paused === true;
  const last = iso(row.last_batch_at);
  const total = num(row.window_total);
  let next: string | null = null;
  if (!paused && last) {
    const at = Math.max(Date.parse(last) + SCHEDULER_MS, now.getTime());
    next = new Date(Math.ceil(at / SCHEDULER_MS) * SCHEDULER_MS).toISOString();
  }
  return {
    paused,
    reason: paused && typeof sending.reason === "string" ? sending.reason : null,
    pausedAt: paused ? iso(sending.at) : null,
    capToday: capOf(sending, ramp, String(row.today)),
    capSetToday: sending.cap_date === row.today,
    sentToday: num(row.sent_today),
    lastBatchAt: last,
    nextBatchAt: next,
    guard: {
      sample: total,
      minSample: num(guard.min_sample, MIN_SAMPLE),
      bounceRate: ratio(num(row.window_bounced), total),
      deferredRate: ratio(num(row.window_deferred), total),
      maxBounce: num(guard.max_bounce_rate, 0.12),
      maxDeferred: num(guard.max_deferred_rate, 0.5),
    },
  };
}

export type Rate = { key: string; sent: number; openRate: number | null; clickRate: number | null };

export function ratesOf(rows: readonly Json[]) {
  const pick = (kind: string): Rate[] =>
    rows
      .filter((r) => r.kind === kind)
      .map((r) => ({
        key: String(r.key),
        sent: num(r.sent),
        openRate: ratio(num(r.opened), num(r.sent)),
        clickRate: ratio(num(r.clicked), num(r.sent)),
      }))
      .sort((a, b) => a.key.localeCompare(b.key, "en", { numeric: true }));
  const best = (list: Rate[], by: "openRate" | "clickRate"): Rate | null =>
    list.filter((r) => r.sent >= MIN_SAMPLE && r[by] !== null).sort((a, b) => (b[by] ?? 0) - (a[by] ?? 0))[0] ?? null;
  const categories = pick("category");
  const variants = pick("variant");
  return { categories, variants, bestCategory: best(categories, "clickRate"), bestVariant: best(variants, "openRate") };
}

export function median(values: readonly number[]): number | null {
  const v = values.filter(Number.isFinite).slice().sort((a, b) => a - b);
  if (v.length === 0) return null;
  const mid = Math.floor(v.length / 2);
  return v.length % 2 ? v[mid] : (v[mid - 1] + v[mid]) / 2;
}

/** The deck's slides with the people who reached each, and the slide after which the most people left. */
export function deckOf(rows: readonly Json[]) {
  const slides = rows.map((r) => ({ index: num(r.idx), label: String(r.label ?? ""), leads: num(r.leads) }));
  let dropAfter: number | null = null;
  let lost = 0;
  for (let i = 1; i < slides.length; i++) {
    const gone = slides[i - 1].leads - slides[i].leads;
    if (gone > lost) [lost, dropAfter] = [gone, slides[i - 1].index];
  }
  return { slides, dropAfter };
}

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

export function counterOf(rows: readonly Json[]) {
  return rows.map((r) => ({
    id: num(r.id),
    code: String(r.code),
    name: plain(r.name, 60),
    email: plain(r.email, 254),
    handle: plain(r.handle, 60),
    category: r.category === null || r.category === undefined ? null : num(r.category),
    stage: String(r.stage),
    points: num(r.points),
    profile: typeof r.profile === "string" ? r.profile : null,
    slides: num(r.slides),
    last: r.last_type ? { type: String(r.last_type), detail: safeDetail(r.last_details), at: iso(r.last_at) } : null,
    croissant: r.croissant_id
      ? { id: num(r.croissant_id), status: String(r.croissant_status), at: iso(r.croissant_at) }
      : null,
  }));
}

export function feedOf(rows: readonly Json[]) {
  return rows.map((r) => ({
    type: String(r.type),
    detail: safeDetail(r.details),
    at: iso(r.occurred_at),
    code: typeof r.code === "string" ? r.code : null,
    category: r.category === null || r.category === undefined ? null : num(r.category),
  }));
}
