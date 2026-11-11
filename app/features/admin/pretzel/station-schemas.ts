/**
 * Purpose: the shapes of the stations' routes in Pretzel's private API (services/pretzel/src/stations/http.ts,
 *          PRETZEL-F3.md) as the panel reads them: an order's artifacts (what made each one, its cost and whether that
 *          cost is metered or estimated) and its station jobs; the team's video ceiling and the month's video spend; and
 *          the body the panel's own route accepts to change the ceiling.
 * Version: 0.1.0
 * Sprint:  Pretzel F3 (2026-11-03)
 */
import { z } from "zod";

const money = z.preprocess((v) => Number(v ?? 0), z.number());

export const ArtifactSchema = z.object({
  id: z.string(),
  orderId: z.string(),
  kind: z.enum(["image", "video", "page", "file"]),
  station: z.string(),
  mime: z.string(),
  bytes: z.number(),
  title: z.string(),
  prompt: z.string(),
  inputs: z.array(z.record(z.string(), z.unknown())),
  provider: z.string(),
  model: z.string(),
  costUsd: money,
  costKind: z.enum(["metered", "estimated", "plan"]),
  approvedBy: z.string().nullable(),
  removed: z.boolean(),
  at: z.string(),
});
export type Artifact = z.infer<typeof ArtifactSchema>;

export const JobSchema = z.object({
  id: z.string(),
  orderId: z.string(),
  station: z.string(),
  status: z.enum(["running", "done", "failed", "refused"]),
  costUsd: money,
  artifactId: z.string().nullable(),
  error: z.string().nullable(),
  startedAt: z.string(),
  endedAt: z.string().nullable(),
});
export type Job = z.infer<typeof JobSchema>;

export const OrderArtifactsSchema = z.object({ artifacts: z.array(ArtifactSchema), jobs: z.array(JobSchema) });
export type OrderArtifacts = z.infer<typeof OrderArtifactsSchema>;

export const StationsSchema = z.object({
  month: z.string(),
  video: z.object({ ceiling: money, spent: money, held: money }),
});
export type Stations = z.infer<typeof StationsSchema>;

export const VideoCeilingBodySchema = z.object({ monthlyUsd: z.number().min(0).max(2_000) }).strict();
export const VideoCeilingSchema = z.object({ monthlyUsd: z.number() });
