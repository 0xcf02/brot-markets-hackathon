/**
 * Purpose: the campaign half of brot-vitrine's contract (services/vitrine/src/campaigns.ts and actions.ts), as zod
 *          schemas: a campaign (its state, categories, last touch, ramp and dates), the list with each one's quick
 *          totals, the stages per touch (how many sends reached each step), and the campaign actions the browser may
 *          send (start, pause with a reason, resume, today's cap from 0 to 5,000) with Vitrine's answer. Split from
 *          schemas.ts so both stay short.
 * Version: 0.1.0 (2026-11-07)
 * Sprint:  Vitrine by campaign (2026-11-07)
 */
import { z } from "zod";

const count = z.number().int().nonnegative();
const at = z.string().nullable();
const maybe = z.number().nullable();

export const CAMPAIGN_STATUSES = ["draft", "running", "paused", "stopped"] as const;
export type CampaignStatus = (typeof CAMPAIGN_STATUSES)[number];

export const RampSchema = z.object({
  start: z.string().nullable(),
  plan: z.record(z.string(), z.number()),
  step: maybe,
  maxTouch1: maybe,
  maxTotal: maybe,
  batchesPerDay: maybe,
  firstHour: maybe,
  lastHour: maybe,
  capDate: z.string().nullable(),
  capToday: maybe,
});
export type Ramp = z.infer<typeof RampSchema>;

export const CampaignSchema = z.object({
  id: count,
  slug: z.string(),
  name: z.string(),
  status: z.enum(CAMPAIGN_STATUSES),
  categories: z.array(z.number().int()),
  maxTouch: count,
  ramp: RampSchema,
  reason: z.string().nullable(),
  startedAt: at,
  stoppedAt: at,
});
export type Campaign = z.infer<typeof CampaignSchema>;

export const CampaignsSchema = z.object({
  campaigns: z.array(CampaignSchema.extend({ totals: z.object({ leads: count, sent: count, replies: count }) })),
});
export type CampaignListItem = z.infer<typeof CampaignsSchema>["campaigns"][number];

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
export type StageName = (typeof STAGE_NAMES)[number];

export const StagesSchema = z.array(
  z.object({
    touch: count,
    claimed: count,
    handed: count,
    delivered: count,
    bounced: count,
    opened: count,
    clicked: count,
    visited: count,
    replied: count,
    unsubscribed: count,
  }),
);
export type Stages = z.infer<typeof StagesSchema>;

/** The campaign actions the browser may send, checked again by the service and by brot_panel_campaign. */
export const CampaignBody = z.discriminatedUnion("action", [
  z.object({ action: z.literal("start") }),
  z.object({ action: z.literal("pause"), reason: z.string().trim().min(1).max(200) }),
  z.object({ action: z.literal("resume") }),
  z.object({ action: z.literal("cap"), cap: z.number().int().min(0).max(5000) }),
]);
export const CampaignAnswer = z.object({
  action: z.string(),
  campaign: z.object({ id: count, status: z.string().nullable(), reason: z.string().nullable() }),
});
