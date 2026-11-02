/**
 * Purpose: each write the Pretzel tab sends, as a spec for handlers.ts: add a key, change a connection (label, budget,
 *          pause or resume), check its key again, revoke it. Apart from routes.ts so the tests can use them.
 * Version: 0.1.0
 * Sprint:  Pretzel F1 (2026-11-01)
 */
import { connectionPath } from "./handlers";
import { AddBodySchema, AddedSchema, ChangeBodySchema, CheckedSchema, NothingSchema } from "./schemas";

export const WRITES = {
  add: { method: "POST", path: "/connections", body: AddBodySchema, answer: AddedSchema, creates: true },
  change: (id: string) => ({
    method: "PATCH" as const,
    path: connectionPath(id),
    body: ChangeBodySchema,
    answer: NothingSchema,
  }),
  check: (id: string) => ({
    method: "POST" as const,
    path: connectionPath(id, "/check"),
    body: null,
    answer: CheckedSchema,
  }),
  revoke: (id: string) => ({ method: "DELETE" as const, path: connectionPath(id), body: null, answer: NothingSchema }),
} as const;
