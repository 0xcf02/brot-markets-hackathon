/**
 * Purpose: the shapes brot-vitrine answers (services/vitrine/src/read.ts and actions.ts), as zod schemas: the page
 *          checks the overview before it draws a byte, so a service released from another contract shows "malformed",
 *          never a broken page. Unknown fields are dropped; a missing or mistyped one is refused. Times are ISO
 *          strings, rates fractions of 1. A counter lead carries its name, email and X/Telegram handle, so a partner
 *          knows whom to write to (Lucas, 2026-11-02); the feed carries only a code and a category. A null queue or
 *          "due" means the service cannot read brot_due yet: unknown, never zero.
 *          Since 0.4.0 an overview is about one campaign (`campaign`) and carries its stages per touch; the campaign
 *          shapes are in schemas-campaign.ts.
 * Version: 0.4.0 (2026-11-07: by campaign, the stages, the day's own caps; 0.3.0, 2026-11-03: Call asked, each
 *          step's base, people per rate, the queue, replies, the mailbox and open call requests)
 * Sprint:  Vitrine, the outreach dashboard (2026-11-02); Vitrine by campaign (2026-11-07)
 */
import { z } from "zod";

import { CampaignSchema, StagesSchema } from "./schemas-campaign";

const count = z.number().int().nonnegative();
const rate = z.number().min(0).nullable();
const at = z.string().nullable();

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
export type StepName = (typeof STEPS)[number];

const RateSchema = z.object({ key: z.string(), sent: count, openRate: rate, clickRate: rate, peopleRate: rate });
export type Rate = z.infer<typeof RateSchema>;

const LeadSchema = z.object({
  id: count,
  code: z.string(),
  name: z.string().nullable(),
  email: z.string().nullable(),
  handle: z.string().nullable(),
  category: count.nullable(),
  stage: z.string(),
  points: z.number(),
  profile: z.string().nullable(),
  slides: count,
  replied: z.boolean(),
  last: z.object({ type: z.string(), detail: z.record(z.string(), z.unknown()), at }).nullable(),
  croissant: z.object({ id: count, status: z.string(), at }).nullable(),
  call: z.object({ id: count, slot1: at, slot2: at, at }).nullable(),
});
export type Lead = z.infer<typeof LeadSchema>;

export const OverviewSchema = z.object({
  asOf: z.string(),
  campaign: CampaignSchema,
  conveyor: z.object({
    steps: z.array(z.object({ step: z.enum(STEPS), count, base: z.enum(STEPS).nullable() })),
    warm: count,
    leakiest: z.enum(STEPS).nullable(),
  }),
  oven: z.object({
    paused: z.boolean(),
    reason: z.string().nullable(),
    pausedAt: at,
    capToday: count,
    capSetToday: z.boolean(),
    campaignCap: count.nullable(),
    masterCap: count.nullable(),
    sentToday: count,
    lastBatchAt: at,
    nextBatchAt: at,
    guard: z.object({
      sample: count,
      minSample: count,
      bounceRate: rate,
      deferredRate: rate,
      maxBounce: z.number(),
      maxDeferred: z.number(),
    }),
    due: count.nullable(),
    blocked: z.array(z.object({ touch: count, leads: count })).nullable(),
  }),
  days: z.array(z.object({ day: z.string(), sent: count })),
  stages: StagesSchema,
  rates: z.object({
    categories: z.array(RateSchema),
    variants: z.array(RateSchema),
    bestCategory: RateSchema.nullable(),
    bestVariant: RateSchema.nullable(),
  }),
  hoursToHot: z.number().nullable(),
  hotMeasured: count,
  deck: z.object({
    slides: z.array(z.object({ index: count, label: z.string(), leads: count })),
    dropAfter: count.nullable(),
  }),
  profiles: z.array(z.object({ profile: z.string(), people: count })),
  counter: z.array(LeadSchema),
  feed: z.array(
    z.object({
      type: z.string(),
      detail: z.record(z.string(), z.unknown()),
      at,
      code: z.string().nullable(),
      category: count.nullable(),
    }),
  ),
  machine: z.object({
    collectorSince: at,
    lastListmonk: at,
    lastWelcome: at,
    lastMailbox: at,
    replies: z.object({ people: count, auto: count }),
    suppressed: count,
  }),
  umami: z.object({ pageviews: count, visits: count, known: count }).nullable(),
});
export type Overview = z.infer<typeof OverviewSchema>;

/** The service's refusal: `{ error, message, field? }`. */
export const VitrineErrorSchema = z.object({ error: z.string(), message: z.string(), field: z.string().optional() });

/** The bodies the browser may send, checked again by the service. */
export const OvenBody = z.discriminatedUnion("action", [
  z.object({ action: z.literal("pause"), reason: z.string().trim().min(1).max(200) }),
  z.object({ action: z.literal("resume") }),
  z.object({ action: z.literal("cap"), cap: z.number().int().min(0).max(3000) }),
]);
export const StageBody = z.object({ stage: z.enum(["call", "won", "lost"]) });
export const CroissantBody = z.object({ decision: z.enum(["approve", "deny"]) });

export const OvenAnswer = z.object({ action: z.string(), sending: z.unknown() });
export const StageAnswer = z.object({ stage: z.string() });
export const CroissantAnswer = z.object({ changed: z.boolean(), status: z.string(), decidedBy: z.string().nullable() });
