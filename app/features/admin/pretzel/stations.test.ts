/**
 * Purpose: the panel's side of Pretzel F3 without a server: the artifacts and stations shapes read what Pretzel's
 *          routes send; the paths built from the browser's ids name nothing unless they are UUIDs; an artifact's file is
 *          refused before Pretzel is called (no session, an id that names nothing), then streamed with the partner's
 *          headers, its type and name kept, never cached, under the closed policy, an attachment on `?download=1`,
 *          and Pretzel's 410 kept; and the site's headers frame that path only from its own pages.
 * Version: 0.1.0
 * Sprint:  Pretzel F3 (2026-11-03)
 */
import { describe, expect, test } from "bun:test";

import config from "../../../next.config";
import type { AdminSettings } from "../access/settings";
import { handleArtifactFile } from "./artifact-file";
import { ARTIFACT_FILE_CSP, ARTIFACT_FILE_SOURCE } from "./artifact-policy";
import type { RouteDeps } from "./handlers";
import { OrderArtifactsSchema, StationsSchema, VideoCeilingBodySchema } from "./station-schemas";
import { artifactPath, orderArtifactsPath, STATION_WRITES } from "./station-writes";

const WALLET = "4Evdawm5YNEhScXzocBmmVmaHtJti4tNa85xZrKfaWHn";
const PRETZEL = { url: "http://127.0.0.1:4300", token: "p".repeat(40) };
const S: AdminSettings = {
  ...{ secret: "s".repeat(48), origin: "https://brot.markets", secure: true, basePath: "/dev0x", chain: "devnet" },
  ...{ indexer: null, bot: null, brioche: null, pretzel: PRETZEL, vitrine: null, roles: new Map([[WALLET, "CTO"]]) },
  ledger: null,
};
const ID = "00000000-0000-4000-8000-0000000000a1";
const ARTIFACT = {
  ...{ id: ID, orderId: "00000000-0000-4000-8000-00000000000a", kind: "image", station: "media_image" },
  ...{
    mime: "image/png",
    bytes: 8,
    title: "Baked waving",
    prompt: "Baked waving",
    inputs: [{ pose: "14-pao-inteiro" }],
  },
  ...{ provider: "openai", model: "gpt-image-1-mini", costUsd: 0.0331, costKind: "metered", approvedBy: null },
  ...{ removed: false, at: "2026-11-03T12:00:00.000Z" },
};

type Call = { url: string; init: RequestInit };
function deps(over: Partial<RouteDeps> = {}, answer = () => new Response("PNGBYTES", { status: 200, headers: FILE })) {
  const calls: Call[] = [];
  const fetcher = (async (url: string, init: RequestInit) => {
    calls.push({ url, init });
    return answer();
  }) as unknown as typeof fetch;
  const d: RouteDeps = {
    settings: () => S,
    session: async () => ({ wallet: WALLET, expiresAt: 2_000_000_000 }),
    roleOf: (w) => S.roles.get(w) ?? null,
    fetcher,
    ...over,
  };
  return { d, calls };
}
const FILE = {
  "content-type": "image/png",
  "content-length": "8",
  "content-disposition": 'inline; filename="baked.png"',
};
const req = (query = "") => new Request(`https://brot.markets/dev0x/admin/pretzel-api/artifacts/${ID}/file${query}`);

describe("shapes and paths", () => {
  test("an order's artifacts and jobs, and the stations, read as Pretzel sends them", () => {
    const job = { id: "j", orderId: ARTIFACT.orderId, station: "media_image", status: "done", costUsd: "0.0331" };
    const jobs = [{ ...job, artifactId: ID, error: null, startedAt: ARTIFACT.at, endedAt: ARTIFACT.at }];
    const read = OrderArtifactsSchema.parse({ artifacts: [ARTIFACT], jobs });
    expect(read.jobs[0]!.costUsd).toBeCloseTo(0.0331, 6);
    expect(
      StationsSchema.parse({ month: "2026-11", video: { ceiling: "50.00", spent: 0, held: 0 } }).video.ceiling,
    ).toBe(50);
    expect(VideoCeilingBodySchema.safeParse({ monthlyUsd: 2_001 }).success).toBe(false);
    expect(VideoCeilingBodySchema.safeParse({ monthlyUsd: 50, extra: 1 }).success).toBe(false);
  });
  test("a path from the browser names something only with a UUID", () => {
    expect(artifactPath(ID, "/file")).toBe(`/artifacts/${ID}/file`);
    expect(artifactPath("../connections/1", "/file")).toBeNull();
    expect(orderArtifactsPath("1")).toBeNull();
    expect(STATION_WRITES.approve("x").path).toBeNull();
  });
});

describe("an artifact's file", () => {
  test("no session or an id that names nothing: Pretzel is not called", async () => {
    const out = deps({ session: async () => null });
    expect((await handleArtifactFile(req(), ID, out.d)).status).toBe(401);
    const bad = deps();
    expect((await handleArtifactFile(req(), "../../connections", bad.d)).status).toBe(404);
    expect(out.calls.length + bad.calls.length).toBe(0);
  });
  test("streams with the partner's headers, keeps type and name, never cached, under the closed policy", async () => {
    const { d, calls } = deps();
    const res = await handleArtifactFile(req(), ID, d);
    expect(res.status).toBe(200);
    expect(await res.text()).toBe("PNGBYTES");
    expect(calls[0]!.url).toBe(`${PRETZEL.url}/internal/admin/artifacts/${ID}/file`);
    const sent = calls[0]!.init.headers as Record<string, string>;
    expect(sent.authorization).toBe(`Bearer ${PRETZEL.token}`);
    expect(sent["x-brot-wallet"]).toBe(WALLET);
    expect(res.headers.get("content-type")).toBe("image/png");
    expect(res.headers.get("content-disposition")).toBe('inline; filename="baked.png"');
    expect(res.headers.get("cache-control")).toBe("private, no-store");
    expect(res.headers.get("content-security-policy")).toBe(ARTIFACT_FILE_CSP);
  });
  test("?download=1 saves it; a removed file keeps Pretzel's 410", async () => {
    const res = await handleArtifactFile(req("?download=1"), ID, deps().d);
    expect(res.headers.get("content-disposition")).toBe('attachment; filename="baked.png"');
    const gone = () => Response.json({ error: "refused", message: "removed to free space" }, { status: 410 });
    const removed = await handleArtifactFile(req(), ID, deps({}, gone).d);
    expect(removed.status).toBe(410);
  });
  test("the site frames the file from its own pages only; every other page keeps refusing frames", async () => {
    const rules = await (await config("test")).headers!();
    const rule = rules.find((r) => r.source === ARTIFACT_FILE_SOURCE)!;
    expect(rule.headers).toContainEqual({ key: "X-Frame-Options", value: "SAMEORIGIN" });
    expect(ARTIFACT_FILE_CSP).toContain("sandbox allow-scripts");
    expect(ARTIFACT_FILE_CSP).toContain("frame-ancestors 'self'");
    expect(ARTIFACT_FILE_CSP).not.toContain("allow-same-origin");
    expect(rules[0]!.headers).toContainEqual({ key: "X-Frame-Options", value: "DENY" });
  });
});
