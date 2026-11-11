/**
 * Purpose: the pure half of Vitrine: database rows (queries.ts) turned into what the panel shows. The conveyor's steps
 *          (each judged against the step before, except that "Clicked" is never a base: corporate link scanners
 *          click), the oven (today's cap as brot_claim_batch computes it, the guard's rates, the next batch, and the
 *          queue: who is due now and who is held back for lack of an approved text), the rates by category and by
 *          text with the best of each (only past a minimum sample), the median time to hot and the deck's drop-off.
 *          The counter's and the feed's rows are in leads.ts. No I/O here, so the tests cover every number.
 *          Since 0.5.0 the oven's "today" is the campaign's: its ramp, its own cap for the day and the master one.
 * Version: 0.5.0 (2026-11-07: the campaign's ramp and cap, a next batch only while it runs; 0.4.0, 2026-11-03: Call
 *          asked, the steps' base, people per rate, the queue; 0.3.0, 2026-11-03: "Asked" split)
 * Sprint:  Vitrine, the outreach dashboard (2026-11-02); Vitrine by campaign (2026-11-07)
 */
type Json = Record<string, unknown>;

/** A rate needs this many people behind it before the panel calls it the best. */
export const MIN_SAMPLE = 50;
/** n8n's scheduler (flow 2) claims a batch every 10 minutes. */
export const SCHEDULER_MS = 10 * 60_000;

export const num = (v: unknown, fallback = 0): number => {
  const n = typeof v === "string" ? Number(v) : (v as number);
  return Number.isFinite(n) ? n : fallback;
};
export const iso = (v: unknown): string | null =>
  v instanceof Date ? v.toISOString() : typeof v === "string" ? new Date(v).toISOString() : null;
const ratio = (part: number, whole: number): number | null => (whole > 0 ? part / whole : null);

export const STEPS = [
  "sent",
  "delivered",
  "opened",
  "clicked",
  "welcome",
  "deck",
  "croissant",
  "call",
  "hot",
  "table",
] as const;
type Name = (typeof STEPS)[number];
/** `base` is the step this one is judged against: the one before, or null for the first. */
export type Step = { step: Name; count: number; base: Name | null };

/** Column names the SQL had to dodge (TABLE and CALL are keywords). */
const COLUMN: Partial<Record<Name, string>> = { table: "table_", call: "call_" };
/** A count no later step is judged against: link scanners inflate clicks (2026-11-03: ~1,078 clicked, ~40 ran the
 *  page), so "Visited" is measured against "Opened". */
const NOT_A_BASE: readonly Name[] = ["clicked"];

export function conveyorOf(row: Json): { steps: Step[]; warm: number } {
  const steps = STEPS.map((step, i) => {
    let b = i - 1;
    while (b > 0 && NOT_A_BASE.includes(STEPS[b])) b--;
    return { step, count: num(row[COLUMN[step] ?? step]), base: b >= 0 ? STEPS[b] : null };
  });
  return { steps, warm: num(row.warm) };
}

/** A step is judged a leak only when this many people reached its base (0 of 1 says nothing). */
export const MIN_LEAK = 20;

/** The step (after the first) that keeps the smallest share of its base; null when nothing moved. */
export function leakiest(steps: readonly Step[]): Name | null {
  const count = new Map(steps.map((s) => [s.step, s.count]));
  let worst: Name | null = null;
  let keep = Infinity;
  for (const s of steps) {
    const base = s.base === null ? undefined : count.get(s.base);
    if (base === undefined || base < MIN_LEAK) continue;
    const r = ratio(s.count, base);
    if (r !== null && r < keep) [keep, worst] = [r, s.step];
  }
  return worst;
}

/** A day's own cap set by hand for today (the campaign's in its ramp, the master one in settings.sending), else null. */
export const capSet = (v: Json, today: string): number | null => (v.cap_date === today ? num(v.cap_today) : null);

/** Today's cap, the way brot_claim_campaign reads the campaign's ramp: the plan's day, or the step ramp; then
 *  max_total; then the campaign's own cap for the day, and the master one. */
export function capOf(sending: Json, ramp: Json, today: string): number {
  const plan = (ramp.plan ?? {}) as Json;
  const start = typeof ramp.start === "string" ? ramp.start : today;
  const day = Math.floor((Date.parse(today) - Date.parse(start)) / 86_400_000) + 1;
  const stepped = Math.min(Math.max(day, 0) * num(ramp.step), num(ramp.max_touch1, Infinity));
  const touch1 = plan[today] !== undefined ? num(plan[today]) : stepped;
  let cap = ramp.max_total !== undefined ? num(ramp.max_total) : touch1;
  for (const own of [capSet(ramp, today), capSet(sending, today)]) if (own !== null) cap = Math.min(cap, own);
  return cap;
}

/** The oven for one campaign; `running` says whether the campaign itself is on, so a next batch is due only when both
 *  it and the master switch are. `paused` and its reason are the master switch's. */
export function ovenOf(row: Json, now: Date, running = true) {
  const sending = (row.sending ?? {}) as Json;
  const guard = (row.guard ?? {}) as Json;
  const ramp = (row.ramp ?? {}) as Json;
  const paused = sending.paused === true;
  const last = iso(row.last_batch_at);
  const total = num(row.window_total);
  let next: string | null = null;
  if (!paused && running && last) {
    const at = Math.max(Date.parse(last) + SCHEDULER_MS, now.getTime());
    next = new Date(Math.ceil(at / SCHEDULER_MS) * SCHEDULER_MS).toISOString();
  }
  return {
    paused,
    reason: paused && typeof sending.reason === "string" ? sending.reason : null,
    pausedAt: paused ? iso(sending.at) : null,
    capToday: capOf(sending, ramp, String(row.today)),
    capSetToday: capSet(ramp, String(row.today)) !== null || capSet(sending, String(row.today)) !== null,
    campaignCap: capSet(ramp, String(row.today)),
    masterCap: capSet(sending, String(row.today)),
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

/** The queue: due now (brot_due) and, by touch, the leads past their date with no approved text. Null when the
 *  role cannot read brot_due yet, so the page says "unknown" rather than a calm zero. */
export function queueOf(due: Json | null, blocked: readonly Json[] | null) {
  return {
    due: due === null ? null : num(due.due),
    blocked:
      blocked === null
        ? null
        : blocked.map((r) => ({ touch: num(r.touch), leads: num(r.leads) })).filter((b) => b.leads > 0),
  };
}

export type Rate = {
  key: string;
  sent: number;
  openRate: number | null;
  clickRate: number | null;
  peopleRate: number | null;
};

/** The best category is the one whose emails bring the most people to the page (clicks count scanners); the best
 *  text, a subject line, the one opened most. */
export function ratesOf(rows: readonly Json[]) {
  const pick = (kind: string): Rate[] =>
    rows
      .filter((r) => r.kind === kind)
      .map((r) => ({
        key: String(r.key),
        sent: num(r.sent),
        openRate: ratio(num(r.opened), num(r.sent)),
        clickRate: ratio(num(r.clicked), num(r.sent)),
        peopleRate: ratio(num(r.people), num(r.sent)),
      }))
      .sort((a, b) => a.key.localeCompare(b.key, "en", { numeric: true }));
  const best = (list: Rate[], by: "openRate" | "peopleRate"): Rate | null =>
    list.filter((r) => r.sent >= MIN_SAMPLE && r[by] !== null).sort((a, b) => (b[by] ?? 0) - (a[by] ?? 0))[0] ?? null;
  const categories = pick("category");
  const variants = pick("variant");
  return {
    categories,
    variants,
    bestCategory: best(categories, "peopleRate"),
    bestVariant: best(variants, "openRate"),
  };
}

export function median(values: readonly number[]): number | null {
  const v = [...values.filter(Number.isFinite)].sort((a, b) => a - b);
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
