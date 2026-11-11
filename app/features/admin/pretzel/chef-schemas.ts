/**
 * Purpose: the shapes of the chef's routes in Pretzel's private API (services/pretzel/src/chef/http.ts) as the panel
 *          reads them: the partner's kitchen (his sandbox), his orders and their messages, the memories and the
 *          proposals waiting for a partner, the console's ticket; and the bodies the panel's own routes accept.
 *          From F5, an order names its chef: Claude Code on his Claude plan, or Codex on his ChatGPT plan.
 * Version: 0.2.0
 * Sprint:  Pretzel F2 (2026-11-02); Pretzel F5 (2026-11-03)
 */
import { z } from "zod";

export const CHEFS = ["claude", "codex"] as const;
export type Chef = (typeof CHEFS)[number];

export const KitchenSchema = z.object({
  manager: z.enum(["up", "down"]),
  exists: z.boolean(),
  running: z.boolean(),
  startedAt: z.string().nullable(),
  lastUsedAt: z.string().nullable(),
  homeKb: z.number().nullable(),
});
export type Kitchen = z.infer<typeof KitchenSchema>;

export const OrderSchema = z.object({
  id: z.string(),
  title: z.string(),
  chef: z.enum(CHEFS).catch("claude"),
  status: z.enum(["open", "closed"]),
  busy: z.boolean(),
  model: z.string().nullable(),
  costUsd: z.preprocess((v) => Number(v ?? 0), z.number()),
  createdAt: z.string(),
});
export type Order = z.infer<typeof OrderSchema>;

export const MessageSchema = z.object({
  id: z.number().int(),
  role: z.enum(["user", "assistant", "tool", "system"]),
  model: z.string().nullable(),
  content: z.record(z.string(), z.unknown()),
  at: z.string(),
});
export type Message = z.infer<typeof MessageSchema>;

export const OrdersSchema = z.object({ orders: z.array(OrderSchema) });
export const OrderDetailSchema = z.object({ order: OrderSchema, messages: z.array(MessageSchema) });
export type OrderDetail = z.infer<typeof OrderDetailSchema>;

const MemorySchema = z.object({ id: z.number(), body: z.string(), updatedBy: z.string(), updatedAt: z.string() });
export type Memory = z.infer<typeof MemorySchema>;

export const ProposalSchema = z.object({
  id: z.number().int(),
  scope: z.enum(["team", "member"]),
  op: z.enum(["add", "replace"]),
  body: z.string(),
  proposedBy: z.string(),
  orderId: z.string().nullable(),
  at: z.string(),
});
export type Proposal = z.infer<typeof ProposalSchema>;

export const MemoriesSchema = z.object({
  project: MemorySchema.nullable(),
  team: MemorySchema.nullable(),
  mine: MemorySchema.nullable(),
  proposals: z.array(ProposalSchema),
});
export type Memories = z.infer<typeof MemoriesSchema>;

export const TicketSchema = z.object({ ticket: z.string(), path: z.string(), expiresInSeconds: z.number() });
export const CreatedOrderSchema = z.object({ id: z.string() });
export const AcceptedSchema = z.object({ accepted: z.literal(true) });

const text = (max: number) => z.string().trim().min(1).max(max);
export const KitchenBodySchema = z.object({ action: z.enum(["start", "stop", "rebuild"]) }).strict();
export const NewOrderBodySchema = z
  .object({ title: text(120), text: text(8_000), chef: z.enum(CHEFS).optional() })
  .strict();
export const MessageBodySchema = z.object({ text: text(8_000) }).strict();
export const MemoryBodySchema = z.object({ body: z.string().max(6_000) }).strict();
export const DecisionBodySchema = z.object({ decision: z.enum(["accept", "reject"]) }).strict();

/** The memory scopes the panel may write, as the route names them. */
export const MEMORY_SCOPES = ["project", "team", "mine"] as const;
export type MemoryScope = (typeof MEMORY_SCOPES)[number];
