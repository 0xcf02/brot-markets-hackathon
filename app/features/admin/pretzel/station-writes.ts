/**
 * Purpose: the stations' paths and writes, as specs for handlers.ts (PRETZEL-F3.md): approve an artifact of the
 *          partner's own order (the folder's cap then keeps it) and change the team's monthly video ceiling; and the
 *          path of an artifact's file, which artifact-file.ts proxies. A path built from the browser's id is null (a
 *          404) unless the id has a UUID's shape.
 * Version: 0.1.0
 * Sprint:  Pretzel F3 (2026-11-03)
 */
import { NothingSchema } from "./schemas";
import { VideoCeilingBodySchema, VideoCeilingSchema } from "./station-schemas";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

/** `/artifacts/<uuid><tail>`, or null. */
export const artifactPath = (raw: string, tail: "/file" | "/approve"): `/${string}` | null =>
  UUID.test(raw) ? `/artifacts/${raw}${tail}` : null;

/** `/orders/<uuid>/artifacts`, or null. */
export const orderArtifactsPath = (raw: string): `/${string}` | null =>
  UUID.test(raw) ? `/orders/${raw}/artifacts` : null;

export const STATION_WRITES = {
  approve: (id: string) => ({
    method: "POST" as const,
    path: artifactPath(id, "/approve"),
    body: null,
    answer: NothingSchema,
  }),
  ceiling: { method: "PUT", path: "/stations/video", body: VideoCeilingBodySchema, answer: VideoCeilingSchema },
} as const;
