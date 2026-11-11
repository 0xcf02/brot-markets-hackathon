/**
 * Purpose: what the stations' parts of the pages read (PRETZEL-F3.md), on the server only and after the guard, as the
 *          signed-in partner: one order's artifacts and station jobs (Pretzel answers only for his own order), and the
 *          team's video ceiling with the month's video spend. A page shows the rest of itself when these fail (the
 *          stations are off until PRETZEL_ARTIFACTS_DIR is set).
 * Version: 0.1.0
 * Sprint:  Pretzel F3 (2026-11-03)
 */
import "server-only";

import type { z } from "zod";

import { requireAdminSession, roleOf } from "../access/guard";
import { adminSettings } from "../access/settings";
import { callPretzel, type PretzelResult } from "./client";
import { OrderArtifactsSchema, StationsSchema } from "./station-schemas";
import { orderArtifactsPath } from "./station-writes";

async function read<T>(path: `/${string}`, schema: z.ZodType<T>): Promise<PretzelResult<T>> {
  const session = await requireAdminSession();
  const partner = { wallet: session.wallet, role: roleOf(session.wallet) };
  return callPretzel(adminSettings()?.pretzel ?? null, partner, path, schema);
}

/** One order's artifacts and jobs, or null when the id has not an order's shape. */
export function loadArtifacts(orderId: string) {
  const path = orderArtifactsPath(orderId);
  return path ? read(path, OrderArtifactsSchema) : null;
}

export const loadStations = () => read("/stations", StationsSchema);
