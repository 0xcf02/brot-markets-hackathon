/**
 * Purpose: a service whose RPC fails at boot prints no RPC URL, no host and no key (Sprint 53's carried lows: "the boot's bare run prints the keyed
 *          URL"). The keeper's `checkCluster` and the indexer's genesis read are the first RPC calls of their `main.ts`; when they failed, Bun printed
 *          the rejected fetch with its fields (`path: "http://...?api-key=..."`). The units' launcher (scripts/vps/v5-redacted.ts) cuts it in the
 *          journal, but a bare `bun services/<name>/src/main.ts` had nothing to cut it. Here each entry point is RUN as a process (loopback only, no
 *          cluster) against a canary URL on a closed port, on a server that answers HTTP 403 and on one that answers 429, and its whole output must
 *          hold neither the canary, nor the key's name, nor the loopback address, nor the port; it stops with its own name and a non-zero code.
 *          The ledger is not here: its boot already catches the genesis read and logs a fixed sentence (services/ledger/src/main.ts).
 * Version: 0.1.0
 * Sprint:  53's carried lows, worked ahead of Sprint 54
 */
import { generateKeyPairSync } from "node:crypto";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, test } from "bun:test";

const ROOT = new URL("../../../", import.meta.url).pathname;
const CANARY = "CANARY-NOT-A-KEY-0000";

const dir = mkdtempSync(join(tmpdir(), "boot-leak-"));
const keypair = join(dir, "wallet.json");
const { privateKey, publicKey } = generateKeyPairSync("ed25519");
const [d, x] = [privateKey.export({ format: "jwk" }).d!, publicKey.export({ format: "jwk" }).x!];
writeFileSync(keypair, JSON.stringify([...Buffer.from(d, "base64url"), ...Buffer.from(x, "base64url")]));

type Where = "a closed port" | "HTTP 403" | "HTTP 429";
/** A loopback URL with the canary in its query: a closed port, or a server that answers `status`. */
function target(where: Where) {
  const server = Bun.serve({ port: 0, fetch: () => new Response("no", { status: where === "HTTP 429" ? 429 : 403 }) });
  const port = server.port;
  if (where === "a closed port") void server.stop(true);
  return { url: `http://127.0.0.1:${port}/?api-key=${CANARY}`, port: String(port), stop: () => void server.stop(true) };
}

async function run(entry: string, env: Record<string, string>) {
  const p = Bun.spawn(["bun", join(ROOT, entry)], {
    cwd: ROOT,
    env: { PATH: process.env.PATH ?? "", HOME: process.env.HOME ?? dir, ...env },
    stdout: "pipe",
    stderr: "pipe",
  });
  const [out, err, code] = await Promise.all([new Response(p.stdout).text(), new Response(p.stderr).text(), p.exited]);
  return { text: `${out}\n${err}`, code };
}

const services: { name: string; entry: string; env: (url: string, n: number) => Record<string, string> }[] = [
  { name: "the keeper", entry: "services/keeper/src/main.ts", env: (url) => ({ KEEPER_RPC_URL: url, KEEPER_KEYPAIR: keypair }) },
  {
    name: "the indexer",
    entry: "services/indexer/src/main.ts",
    env: (url, n) => ({ INDEXER_RPC_URL: url, INDEXER_DB_PATH: join(dir, `indexer-${n}.sqlite`) }),
  },
];

let n = 0;
describe("a service whose RPC fails at boot prints no URL, no host and no key", () => {
  for (const s of services)
    for (const where of ["a closed port", "HTTP 403", "HTTP 429"] as Where[])
      test(`${s.name}: ${where}`, async () => {
        const t = target(where);
        try {
          const { text, code } = await run(s.entry, s.env(t.url, n++));
          expect(code).not.toBe(0);
          for (const secret of [CANARY, "api-key", "127.0.0.1", `:${t.port}`, "localhost"]) expect(text).not.toContain(secret);
          expect(text).toContain(`${s.name} stopped:`); // the handler told it, not Bun's own print of the error's fields
        } finally {
          t.stop();
        }
      }, 60_000);
});
