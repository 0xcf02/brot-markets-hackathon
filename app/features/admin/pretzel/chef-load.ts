/**
 * Purpose: what the chef's pages read, on the server only and after the guard, as the signed-in partner: his kitchen,
 *          his orders, one order with its messages, and the memories with the proposals waiting for him. Pretzel
 *          answers only for that partner's own kitchen and orders.
 * Version: 0.1.0
 * Sprint:  Pretzel F2 (2026-11-02)
 */
import "server-only";

import type { z } from "zod";

import { requireAdminSession, roleOf } from "../access/guard";
import { adminSettings } from "../access/settings";
import { KitchenSchema, MemoriesSchema, OrderDetailSchema, OrdersSchema } from "./chef-schemas";
import { orderPath } from "./chef-writes";
import { callPretzel, type PretzelResult } from "./client";

async function read<T>(path: `/${string}`, schema: z.ZodType<T>): Promise<PretzelResult<T>> {
  const session = await requireAdminSession();
  const partner = { wallet: session.wallet, role: roleOf(session.wallet) };
  return callPretzel(adminSettings()?.pretzel ?? null, partner, path, schema);
}

export const loadKitchen = () => read("/kitchen", KitchenSchema);
export const loadOrders = () => read("/orders", OrdersSchema);
export const loadMemories = () => read("/memory", MemoriesSchema);

/** One order, or null when the id has not an order's shape (the page answers 404). */
export function loadOrder(id: string) {
  const path = orderPath(id);
  return path ? read(path, OrderDetailSchema) : null;
}
