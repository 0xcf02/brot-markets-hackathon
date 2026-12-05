/**
 * Purpose: no test of a service binds a fixed port (Sprint 49's fix round, lane qs; coordinator L1 and diff audit 1;
 *          the brief's item 2 across `services/*`): two runs of the suites on one machine (a builder's and a CI runner's,
 *          which share loopback) never collide on `EADDRINUSE`. A test that serves (`Bun.serve`, `serveLedger`,
 *          `serveApi`, `serveHttp`, `.listen`) asks for port 0 and reads the port the system gave it from `server.port`.
 *          This reads the source of every test under `services/` and fails on a serving call whose `port` is a literal
 *          above zero; it lists what it found by file and line, so the fix is one line each.
 * Version: 0.1.0
 * Sprint:  49 (lane qs, the fix round)
 */
import { describe, expect, test } from "bun:test";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";

const SERVICES = join(import.meta.dir, "..", "..");
/** A serving call, then (within the call's first lines) a `port:` or listen argument that is a literal above zero. */
const FIXED =
  /(?:Bun\.serve|serveLedger|serveApi|serveHttp)\s*\((?:(?!\);)[\s\S]){0,400}?\bport:\s*[1-9]\d*|\.listen\(\s*[1-9]\d*/g;

function testFiles(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (name === "node_modules" || name === ".git") return [];
    if (statSync(path).isDirectory()) return testFiles(path);
    return /\.test\.(?:ts|mjs)$|[\\/]tests[\\/][^\\/]+\.(?:ts|mjs)$/.test(path) ? [path] : [];
  });
}

describe("the services' tests bind ephemeral ports", () => {
  test("no serving call in a test names a port above zero", () => {
    const found: string[] = [];
    for (const file of testFiles(SERVICES)) {
      if (file === import.meta.path) continue;
      const source = readFileSync(file, "utf8");
      for (const match of source.matchAll(FIXED)) {
        const line = source.slice(0, match.index).split("\n").length;
        found.push(`${relative(SERVICES, file)}:${line}`);
      }
    }
    expect(found).toEqual([]);
  });

  test("the pattern sees a fixed bind and lets port 0 pass", () => {
    const fixed = 'const s = Bun.serve({\n  hostname: "127.0.0.1",\n  port: 4264,\n  fetch: () => ok,\n});';
    const free = 'const s = serveLedger(l, { hostname: "127.0.0.1", port: 0 }, r);';
    const listen = 'server.listen(4310, "127.0.0.1", done);';
    expect([fixed, free, listen].map((s) => [...s.matchAll(FIXED)].length)).toEqual([1, 0, 1]);
  });
});
