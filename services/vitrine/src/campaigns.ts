/**
 * Purpose: the email campaigns (mail_campaigns, brot-016-campanhas.sql), so the Vitrine shows one campaign at a time and
 *          a new one opens on a clean page (Lucas, 2026-11-07): which campaign an overview is about (the one asked for,
 *          else the newest that is not stopped, else the one with the highest id; an unknown one is a 404), the list
 *          with each campaign's quick totals, a campaign's row and ramp in the panel's shape, and the stages block
 *          (per touch, how many sends reached each step, from the step times of brot-018-etapas.sql).
 * Version: 0.1.0 (2026-11-07)
 * Sprint:  Vitrine by campaign (2026-11-07)
 */
import { Refusal } from "./actions";
import { iso, num } from "./shape";

type Json = Record<string, unknown>;

export const STATUSES = ["draft", "running", "paused", "stopped"] as const;
export type Status = (typeof STATUSES)[number];

/** A campaign id: a positive smallint (mail_campaigns.id). */
const ID = /^[1-9]\d{0,4}$/;
export const campaignId = (raw: string): number | null => (ID.test(raw) && Number(raw) <= 32767 ? Number(raw) : null);

/** `?campaign=` on the overview: absent or empty is "the default one"; anything but an id is refused with its field. */
export function campaignParam(url: URL): number | null {
  const raw = url.searchParams.get("campaign")?.trim() ?? "";
  if (raw === "") return null;
  const id = campaignId(raw);
  if (id === null) throw new Refusal(400, "A campanha é um número (o id da campanha).", "campaign");
  return id;
}

const COLUMNS = `c.id, c.slug, c.name, c.status, to_jsonb(c.categories) AS categories, c.max_touch, c.ramp, c.reason,
       c.started_at, c.stopped_at`;

/** The campaign asked for ($1), or with $1 null the newest that is not stopped, else the one with the highest id. */
export const PICK = `
SELECT ${COLUMNS} FROM mail_campaigns c
WHERE $1::smallint IS NULL OR c.id = $1::smallint
ORDER BY (c.status = 'stopped'), c.id DESC LIMIT 1`;

/** Every campaign with its quick totals: its leads, its sends (test batches out) and the people who replied. */
export const LIST = `
SELECT ${COLUMNS},
  (SELECT count(*) FROM leads l WHERE l.mail_campaign = c.id AND l.source IS DISTINCT FROM 'team-test')::int AS leads,
  (SELECT count(*) FROM sends s JOIN batches b ON b.id = s.batch_id
     WHERE NOT b.is_test AND b.mail_campaign = c.id)::int AS sent,
  (SELECT count(DISTINCT e.lead_id) FROM events e JOIN leads l ON l.id = e.lead_id
     WHERE l.mail_campaign = c.id AND l.source IS DISTINCT FROM 'team-test' AND e.type = 'reply'
       AND e.origin = 'mailbox' AND NOT e.is_machine AND e.details->>'kind' IS DISTINCT FROM 'auto')::int AS replies
FROM mail_campaigns c ORDER BY c.id`;

/** Per touch of the campaign ($1), how many sends reached each step (a step is a time that is set). */
export const STAGES = `
SELECT s.touch, count(s.sent_at)::int AS claimed, count(s.handed_at)::int AS handed,
       count(s.delivered_at)::int AS delivered, count(s.bounced_at)::int AS bounced, count(s.opened_at)::int AS opened,
       count(s.clicked_at)::int AS clicked, count(s.visited_at)::int AS visited, count(s.replied_at)::int AS replied,
       count(s.unsubscribed_at)::int AS unsubscribed
FROM sends s JOIN batches b ON b.id = s.batch_id
WHERE NOT b.is_test AND b.mail_campaign = $1::smallint
GROUP BY s.touch ORDER BY s.touch`;

export const STAGE_NAMES = [
  "claimed",
  "handed",
  "delivered",
  "bounced",
  "opened",
  "clicked",
  "visited",
  "replied",
  "unsubscribed",
] as const;

const optional = (v: unknown): number | null => (v === undefined || v === null ? null : num(v));
const text = (v: unknown): string | null => (typeof v === "string" && v !== "" ? v : null);

/** The ramp in the panel's words, the same keys brot_claim_campaign reads; a day's own cap when one is set. */
export function rampOf(raw: unknown) {
  const r = (raw && typeof raw === "object" ? raw : {}) as Json;
  const plan = (r.plan && typeof r.plan === "object" ? r.plan : {}) as Json;
  return {
    start: text(r.start),
    plan: Object.fromEntries(Object.entries(plan).map(([day, n]) => [day, num(n)])),
    step: optional(r.step),
    maxTouch1: optional(r.max_touch1),
    maxTotal: optional(r.max_total),
    batchesPerDay: optional(r.batches_per_day),
    firstHour: optional(r.first_hour),
    lastHour: optional(r.last_hour),
    capDate: text(r.cap_date),
    capToday: optional(r.cap_today),
  };
}

function categoriesOf(v: unknown): number[] {
  if (Array.isArray(v)) return v.map((n) => num(n));
  if (typeof v === "string") return v.replace(/[{}]/g, "").split(",").filter(Boolean).map(Number);
  return [];
}

export function campaignOf(r: Json) {
  const status = STATUSES.find((s) => s === r.status) ?? "stopped";
  return {
    id: num(r.id),
    slug: String(r.slug),
    name: String(r.name),
    status,
    categories: categoriesOf(r.categories),
    maxTouch: num(r.max_touch),
    ramp: rampOf(r.ramp),
    reason: text(r.reason),
    startedAt: iso(r.started_at),
    stoppedAt: iso(r.stopped_at),
  };
}
export type Campaign = ReturnType<typeof campaignOf>;

export const listOf = (rows: readonly Json[]) => ({
  campaigns: rows.map((r) => ({
    ...campaignOf(r),
    totals: { leads: num(r.leads), sent: num(r.sent), replies: num(r.replies) },
  })),
});

export function stagesOf(rows: readonly Json[]) {
  return rows.map((r) => ({
    touch: num(r.touch),
    ...(Object.fromEntries(STAGE_NAMES.map((n) => [n, num(r[n])])) as Record<(typeof STAGE_NAMES)[number], number>),
  }));
}

type Read = (text: string, params?: unknown[]) => Promise<Json[]>;

/** The campaign an overview is about; an id that names none is a 404 the panel shows in words. */
export async function pickCampaign(read: Read, id: number | null): Promise<Campaign> {
  const [row] = await read(PICK, [id]);
  if (!row) throw new Refusal(404, id === null ? "Nenhuma campanha cadastrada." : `Não há campanha ${id}.`);
  return campaignOf(row);
}
