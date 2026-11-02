/**
 * Purpose: the shapes of Pretzel's private API (services/pretzel/src/http.ts) as the panel reads them, and the bodies
 *          the panel's own routes accept from the browser. Money arrives as Postgres numerics (strings) or numbers and
 *          is read as a number; a connection never carries a key, only its last four characters (`hint`).
 * Version: 0.1.0
 * Sprint:  Pretzel F1 (2026-11-01)
 */
import { z } from "zod";

export const PROVIDERS = ["anthropic", "openai", "gemini", "openrouter"] as const;
export type Provider = (typeof PROVIDERS)[number];

const amount = z.preprocess((v) => Number(v ?? 0), z.number());
const maybeAmount = z.preprocess((v) => (v === null || v === undefined ? null : Number(v)), z.number().nullable());
const when = z.string().nullable();

export const ConnectionSchema = z.object({
  id: z.number().int(),
  provider: z.enum(PROVIDERS),
  kind: z.string(),
  label: z.string(),
  owner: z.object({ wallet: z.string(), role: z.string().nullable() }).nullable(),
  canManage: z.boolean(),
  hint: z.string().nullable(),
  models: z.array(z.string()),
  budget: maybeAmount,
  status: z.enum(["active", "paused", "revoked", "error"]),
  lastCheckAt: when,
  lastError: z.string().nullable(),
  createdAt: z.string(),
  month: z.object({ spent: amount, requests: amount, inputTokens: amount, outputTokens: amount }),
});
export type Connection = z.infer<typeof ConnectionSchema>;

export const AlertSchema = z.object({
  at: z.string(),
  kind: z.string(),
  period: z.string(),
  sent_to_discord: z.boolean(),
  label: z.string().nullable(),
});

export const OverviewSchema = z.object({
  month: z.string(),
  me: z.object({ wallet: z.string(), role: z.string().nullable() }),
  connections: z.array(ConnectionSchema),
  total: amount,
  alerts: z.array(AlertSchema),
  gateway: z.enum(["up", "down"]),
});
export type Overview = z.infer<typeof OverviewSchema>;

export const UsageSchema = z.object({
  month: z.string(),
  connections: z.array(
    z.object({
      id: z.number().int(),
      label: z.string(),
      provider: z.string(),
      status: z.string(),
      budget: maybeAmount,
      owner_role: z.string().nullable(),
      spent: amount,
      requests: amount,
      input_tokens: amount,
      output_tokens: amount,
    }),
  ),
  byMember: z.array(z.object({ role: z.string(), wallet: z.string().nullable(), spent: amount, requests: amount })),
  byModel: z.array(z.object({ model: z.string(), spent: amount, requests: amount, tokens: amount })),
  byDay: z.array(z.object({ day: z.string(), spent: amount, requests: amount })),
  collectedAt: when,
});
export type Usage = z.infer<typeof UsageSchema>;

export const AuditSchema = z.object({
  entries: z.array(z.object({ at: z.string(), actor: z.string(), action: z.string(), target: z.string().nullable() })),
});
export type Audit = z.infer<typeof AuditSchema>;

export const PretzelErrorSchema = z.object({
  error: z.string(),
  message: z.string(),
  field: z.string().optional(),
});

const label = z.string().trim().min(1).max(60);
const budget = z.number().min(1).max(10_000).nullable();

/** POST /admin/pretzel-api/connections: a new API key, checked by Pretzel with the provider before it is kept. */
export const AddBodySchema = z
  .object({
    provider: z.enum(PROVIDERS),
    label,
    key: z.string().trim().min(20).max(400),
    budget: budget.optional(),
    team: z.boolean().optional(),
  })
  .strict();

/** PATCH /admin/pretzel-api/connections/<id>: a new label or budget, or pause and resume. */
export const ChangeBodySchema = z
  .object({ label: label.optional(), budget: budget.optional(), status: z.enum(["active", "paused"]).optional() })
  .strict()
  .refine((b) => Object.keys(b).length > 0, { message: "nothing to change" });

export const AddedSchema = z.object({ id: z.number().int() });
export const CheckedSchema = z.union([
  z.object({ ok: z.literal(true), models: z.number() }),
  z.object({ ok: z.literal(false), error: z.string() }),
]);
export const NothingSchema = z.unknown();
