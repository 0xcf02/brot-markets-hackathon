/**
 * Purpose: the read API forwards the indexer's shared-win route (2026-11-16, the Victory Screen's link preview) by its
 *          exact shape only: `/api/v1/wins/<signature>.<instruction>.<inner instruction>`, nothing around it.
 * Version: 0.1.0
 * Sprint:  outside the roadmap (the Victory Screen's link preview, 2026-11-16)
 */
import { describe, expect, test } from "bun:test";

import { isIndexerRoute } from "../src/indexer-proxy";

const SIG = "5".repeat(87);

describe("the read API and the shared win", () => {
  test("only the exact key is an indexer route", () => {
    expect(isIndexerRoute(`/api/v1/wins/${SIG}.0.0`)).toBe(true);
    expect(isIndexerRoute(`/api/v1/wins/${SIG}.12.103`)).toBe(true);
    for (const path of [
      "/api/v1/wins",
      `/api/v1/wins/${SIG}`,
      `/api/v1/wins/${SIG}.0`,
      `/api/v1/wins/${SIG}.0.0/`,
      `/api/v1/wins/${SIG}.0.0.0`,
      `/api/v1/wins/${"0".repeat(87)}.0.0`,
      `/api/v1/wins/${SIG}.1000.0`,
    ])
      expect([path, isIndexerRoute(path)]).toEqual([path, false]);
  });
});
