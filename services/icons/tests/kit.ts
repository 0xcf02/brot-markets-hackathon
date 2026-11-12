/**
 * Purpose: what the icon service's tests share, with no network beyond loopback: a scripted HTTP server that stands in
 *          for a creator's host (each path answers as its script says: status, headers, a body sent in chunks, a delay),
 *          and the guarded GET's dependencies pointed at it, with the resolver scripted per host name, so the address
 *          rule is tested on the names a creator would use while the bytes still cross a real socket.
 * Version: 0.1.0
 * Sprint:  43 (the token beside its ticker)
 */
import http from "node:http";
import type { AddressInfo } from "node:net";

import type { GetDeps } from "../src/guarded-get";

export type Script = {
  status?: number;
  headers?: Record<string, string>;
  chunks?: (string | Uint8Array)[];
  delayMs?: number;
  /** Sends the head, then waits this long before the body. */
  bodyDelayMs?: number;
};

export type Host = { port: number; hits: string[]; close(): Promise<void> };

export async function scriptedHost(routes: Record<string, Script>): Promise<Host> {
  const hits: string[] = [];
  const server = http.createServer(async (req, res) => {
    hits.push(req.url ?? "");
    const script = routes[req.url ?? ""] ?? { status: 404, chunks: ["missing"] };
    if (script.delayMs) await Bun.sleep(script.delayMs);
    res.writeHead(script.status ?? 200, script.headers ?? {});
    res.flushHeaders();
    if (script.bodyDelayMs) await Bun.sleep(script.bodyDelayMs);
    for (const chunk of script.chunks ?? []) res.write(chunk);
    res.end();
  });
  await new Promise<void>((done) => server.listen(0, "127.0.0.1", done));
  return {
    port: (server.address() as AddressInfo).port,
    hits,
    close: () => new Promise((done) => server.close(() => done())),
  };
}

/** The guarded GET's dependencies: names resolved by `dns`, every connection sent to `host` over plain HTTP. */
export function towards(
  host: Host,
  dns: Record<string, string[]>,
  o: Partial<GetDeps> = {},
): GetDeps & { opened: string[] } {
  const opened: string[] = [];
  return {
    opened,
    headMs: o.headMs ?? 1_000,
    totalMs: o.totalMs ?? 2_000,
    resolve: async (name) => dns[name] ?? [],
    open: (address, url, signal) =>
      new Promise((resolve, reject) => {
        opened.push(`${address} ${url.hostname}`);
        const request = http.request(
          { host: "127.0.0.1", port: host.port, path: `${url.pathname}${url.search}`, signal, agent: false },
          resolve,
        );
        request.on("error", reject);
        request.end();
      }),
  };
}

export const PUBLIC = "93.184.215.14";
