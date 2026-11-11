/**
 * Purpose: the chef's routes under /admin/pretzel-api/ without a server: the paths built from the browser's ids (an
 *          order only by UUID, a memory only by its three scopes, a proposal only by a plain number), a memory sent
 *          with PUT, an order's first message reaching Pretzel as the signed-in partner, a body that does not match
 *          refused before Pretzel, and Pretzel's 503 when the chef is not installed kept with its sentence.
 * Version: 0.1.0
 * Sprint:  Pretzel F2 (2026-11-02)
 */
import { describe, expect, test } from "bun:test";

import type { AdminSettings } from "../access/settings";
import { CHEF_WRITES, memoryPath, orderPath, proposalPath } from "./chef-writes";
import { handlePretzelWrite, type RouteDeps } from "./handlers";

const WALLET = "4Evdawm5YNEhScXzocBmmVmaHtJti4tNa85xZrKfaWHn";
const S: AdminSettings = {
  ...{ secret: "s".repeat(48), origin: "https://brot.markets", secure: true, basePath: "/dev0x", chain: "devnet" },
  ...{
    indexer: null,
    bot: null,
    brioche: null,
    vitrine: null,
    pretzel: { url: "http://127.0.0.1:4300", token: "p".repeat(40) },
  },
  roles: new Map([[WALLET, "CEO"]]),
};
const MEMORY_OK = ["project", "team", "mine"];
const ID = "0b9c6a3e-2f1d-4c8b-9a7e-5d4c3b2a1f00";

function deps(status: number, body: unknown) {
  const calls: { url: string; init: RequestInit }[] = [];
  const fetcher = (async (url: string, init: RequestInit) => {
    calls.push({ url, init });
    return status === 204 ? new Response(null, { status }) : Response.json(body, { status });
  }) as unknown as typeof fetch;
  const d: RouteDeps = {
    settings: () => S,
    session: async () => ({ wallet: WALLET, expiresAt: 2_000_000_000 }),
    roleOf: (w) => S.roles.get(w) ?? null,
    fetcher,
  };
  return { d, calls };
}

const req = (body: unknown, method = "POST") =>
  new Request("https://brot.markets/dev0x/admin/pretzel-api/x", {
    method,
    headers: { origin: "https://brot.markets", "content-type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  });

describe("the chef's paths", () => {
  test("only plain ids name something", () => {
    expect(orderPath(ID, "/messages")).toBe(`/orders/${ID}/messages`);
    for (const bad of ["1", "../kitchen", `${ID}/x`, ID.toUpperCase()]) expect(orderPath(bad)).toBeNull();
    expect(MEMORY_OK.map(memoryPath)).toEqual(["/memory/project", "/memory/team", "/memory/mine"]);
    expect(memoryPath("member")).toBeNull();
    expect(proposalPath("12")).toBe("/proposals/12");
    expect(proposalPath("0")).toBeNull();
  });
});

describe("the chef's writes", () => {
  test("a new order reaches Pretzel as the partner and answers 201 with its id", async () => {
    const { d, calls } = deps(201, { id: ID });
    const answer = await handlePretzelWrite(
      req({ title: "Pitch copy", text: "Rewrite slide 3" }),
      CHEF_WRITES.order,
      d,
    );
    expect(answer.status).toBe(201);
    expect(await answer.json()).toEqual({ id: ID });
    expect(calls[0].url).toBe("http://127.0.0.1:4300/internal/admin/orders");
    const headers = calls[0].init.headers as Record<string, string>;
    expect(headers["x-brot-wallet"]).toBe(WALLET);
    expect(headers["x-brot-role"]).toBe("CEO");
  });
  test("a memory goes as PUT; an unknown scope is a 404 before Pretzel", async () => {
    const { d, calls } = deps(204, null);
    expect((await handlePretzelWrite(req({ body: "- ship it" }, "PUT"), CHEF_WRITES.memory("team"), d)).status).toBe(
      204,
    );
    expect(calls[0].init.method).toBe("PUT");
    expect((await handlePretzelWrite(req({ body: "" }, "PUT"), CHEF_WRITES.memory("member"), d)).status).toBe(404);
    expect(calls).toHaveLength(1);
  });
  test("an empty message or an unknown kitchen action is a 400 before Pretzel", async () => {
    const { d, calls } = deps(202, { accepted: true });
    expect((await handlePretzelWrite(req({ text: "  " }), CHEF_WRITES.message(ID), d)).status).toBe(400);
    expect((await handlePretzelWrite(req({ action: "delete" }), CHEF_WRITES.kitchen, d)).status).toBe(400);
    expect(calls).toHaveLength(0);
  });
  test("Pretzel's 503 (the chef not installed) keeps its status and sentence", async () => {
    const message = "The chef (Pretzel F2) is not installed on this server.";
    const { d } = deps(503, { error: "unavailable", message });
    const answer = await handlePretzelWrite(req(undefined), CHEF_WRITES.ticket, d);
    expect(answer.status).toBe(503);
    expect(((await answer.json()) as { error: { message: string } }).error.message).toBe(message);
  });
});
