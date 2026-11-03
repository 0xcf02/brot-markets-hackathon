/**
 * Purpose: each write the chef's pages send, as a spec for handlers.ts: start, stop or rebuild the partner's kitchen,
 *          ask for a console ticket, open an order, send a message, close an order, write a memory, accept or reject a
 *          proposal. A path built from the browser's id is null (a 404) unless the id has its plain shape.
 * Version: 0.1.0
 * Sprint:  Pretzel F2 (2026-11-02)
 */
import {
  AcceptedSchema,
  CreatedOrderSchema,
  DecisionBodySchema,
  KitchenBodySchema,
  MEMORY_SCOPES,
  MemoryBodySchema,
  MessageBodySchema,
  NewOrderBodySchema,
  TicketSchema,
} from "./chef-schemas";
import { NothingSchema } from "./schemas";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

/** `/orders/<uuid><tail>`, or null. */
export const orderPath = (raw: string, tail: "" | "/messages" | "/close" = ""): `/${string}` | null =>
  UUID.test(raw) ? `/orders/${raw}${tail}` : null;

export const memoryPath = (raw: string): `/${string}` | null =>
  (MEMORY_SCOPES as readonly string[]).includes(raw) ? `/memory/${raw}` : null;

export const proposalPath = (raw: string): `/${string}` | null =>
  /^[1-9]\d{0,8}$/.test(raw) ? `/proposals/${raw}` : null;

export const CHEF_WRITES = {
  kitchen: { method: "POST", path: "/kitchen", body: KitchenBodySchema, answer: NothingSchema },
  ticket: { method: "POST", path: "/console/ticket", body: null, answer: TicketSchema },
  order: { method: "POST", path: "/orders", body: NewOrderBodySchema, answer: CreatedOrderSchema, creates: true },
  message: (id: string) => ({
    method: "POST" as const,
    path: orderPath(id, "/messages"),
    body: MessageBodySchema,
    answer: AcceptedSchema,
  }),
  close: (id: string) => ({
    method: "POST" as const,
    path: orderPath(id, "/close"),
    body: null,
    answer: NothingSchema,
  }),
  memory: (scope: string) => ({
    method: "PUT" as const,
    path: memoryPath(scope),
    body: MemoryBodySchema,
    answer: NothingSchema,
  }),
  decide: (id: string) => ({
    method: "POST" as const,
    path: proposalPath(id),
    body: DecisionBodySchema,
    answer: NothingSchema,
  }),
} as const;
