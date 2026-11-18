/**
 * Purpose: the regression capture never prints its RPC URL (Sprint 45's fix round; audit L-1, red team M-2): every
 *          error `rpcCaller` (scripts/capture-fixtures-campaigns-io.ts) throws names the method only, never the URL,
 *          its path or its query, and carries no `cause` whose `path` would hold it. Against a closed local port (a
 *          network failure), and against a local server answering a body that is not JSON and an RPC error. Needs no
 *          build and no network beyond the loopback. Filter: `bun test tests/ -t "never prints its RPC URL"`.
 * Version: 0.1.0
 * Sprint:  45 (the fix round)
 */
import { afterAll, describe, expect, test } from "bun:test";

import { rpcCaller } from "../../scripts/capture-fixtures-campaigns-io";

const MARKER = "qp45-MARKER-not-a-key";

/** Everything a log could show of `error`: its message, stack, string form, inspection and own fields. */
const shown = (error: Error) =>
  [error.message, error.stack, String(error), Bun.inspect(error), JSON.stringify(error)].join("\n");

async function refusal(url: string, method = "getSlot"): Promise<Error> {
  const outcome = await rpcCaller(url)(method, []).then(
    () => null,
    (error: unknown) => error,
  );
  if (!(outcome instanceof Error)) throw new Error(`expected a refusal from ${method}`);
  return outcome;
}

const server = Bun.serve({
  port: 0,
  hostname: "127.0.0.1",
  fetch: (request) =>
    new URL(request.url).pathname.includes("not-json")
      ? new Response("<html>bad gateway</html>", { status: 502 })
      : Response.json({ jsonrpc: "2.0", id: 1, error: { code: -32601, message: `no such method ${request.url}` } }),
});
afterAll(() => server.stop(true));

describe("the regression capture never prints its RPC URL", () => {
  test("a network failure (a closed local port) names the method and nothing of the URL", async () => {
    const error = await refusal(`http://127.0.0.1:1/path-${MARKER}?api-key=${MARKER}`);
    expect(error.message).toBe("getSlot: network error (RPC URL withheld)");
    expect(shown(error)).not.toContain(MARKER);
    expect(shown(error)).not.toContain("127.0.0.1");
    expect(error.cause).toBeUndefined();
  });

  test("a body that is not JSON, and an RPC error that echoes the URL, name the method and nothing of the URL", async () => {
    const base = `http://127.0.0.1:${server.port}`;
    const notJson = await refusal(`${base}/not-json-${MARKER}?api-key=${MARKER}`, "getProgramAccounts");
    expect(notJson.message).toBe("getProgramAccounts: HTTP 502, no JSON body (RPC URL withheld)");
    const rpcError = await refusal(`${base}/rpc-${MARKER}?api-key=${MARKER}`, "getMultipleAccounts");
    expect(rpcError.message).toBe("getMultipleAccounts: RPC error -32601 (RPC URL withheld)");
    for (const error of [notJson, rpcError]) {
      expect(shown(error)).not.toContain(MARKER);
      expect(shown(error)).not.toContain(String(server.port));
      expect(error.cause).toBeUndefined();
    }
  });
});
