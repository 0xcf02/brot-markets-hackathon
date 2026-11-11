/**
 * Purpose: what each Pretzel page reads, on the server only and after the guard: one call through client.ts as the
 *          signed-in partner (Pretzel answers whether that partner may manage each connection). A page gets the data or
 *          a named failure to show (unavailable.tsx). A month is `YYYY-MM`; anything else reads the current month.
 * Version: 0.1.0
 * Sprint:  Pretzel F1 (2026-11-01)
 */
import "server-only";

import type { z } from "zod";

import { requireAdminSession, roleOf } from "../access/guard";
import { adminSettings } from "../access/settings";
import { callPretzel, type PretzelResult } from "./client";
import { AuditSchema, OverviewSchema, UsageSchema } from "./schemas";

const MONTH = /^\d{4}-(0[1-9]|1[0-2])$/;

export const monthOrNow = (raw: unknown): string => {
  if (typeof raw === "string" && MONTH.test(raw)) return raw;
  return new Date().toISOString().slice(0, 7);
};

async function read<T>(path: `/${string}`, schema: z.ZodType<T>): Promise<PretzelResult<T>> {
  const session = await requireAdminSession();
  const partner = { wallet: session.wallet, role: roleOf(session.wallet) };
  return callPretzel(adminSettings()?.pretzel ?? null, partner, path, schema);
}

export const loadOverview = (month: string) => read(`/overview?month=${month}`, OverviewSchema);
export const loadUsage = (month: string) => read(`/usage?month=${month}`, UsageSchema);
export const loadAudit = () => read("/audit", AuditSchema);
