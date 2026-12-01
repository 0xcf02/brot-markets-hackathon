/**
 * Purpose: no keeper script prints the RPC URL, its host or its key when a connection fails (Sprint 53's fix round, red team M5; the secrets rule). The
 *          red team ran scripts/guess-count.ts against a closed loopback port with a canary where a key would be, and Bun printed the rejected fetch
 *          with its fields, `path: "http://...?api-key=CANARY"`, in the output a person pastes into a chat to ask for help; the script's own header
 *          said "no URL is printed". Here each script that takes an RPC URL is RUN as a process (no cluster, loopback only) against a made-up canary
 *          URL on a closed port, on a server that answers HTTP 429 and on one that answers 403, and its whole output (stdout and stderr) must hold
 *          neither the canary, nor the key's name, nor the loopback address, nor the port. The scripts that retry a 429 (the capture scripts) are
 *          tried with the closed port and the 403 only. The redaction itself is unit-tested, the Bearer token and a service's stack included (0.2.0).
 *          The services' own boot is tried in boot-leak.test.ts.
 * Version: 0.2.0 (the Bearer token, `describeWithStack`; 0.1.0)
 * Sprint:  53 (lane qs: the fix round); 53's carried lows
 */
import { generateKeyPairSync } from "node:crypto";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, test } from "bun:test";

import { describeError, describeWithStack, redact } from "../scripts/redact-errors";

const SCRIPTS = new URL("../scripts/", import.meta.url).pathname;
const CANARY = "CANARY-NOT-A-KEY-0000";
const POT = "11111111111111111111111111111112";

const dir = mkdtempSync(join(tmpdir(), "script-leak-"));
const keypair = join(dir, "wallet.json");
const { privateKey, publicKey } = generateKeyPairSync("ed25519");
const [d, x] = [privateKey.export({ format: "jwk" }).d!, publicKey.export({ format: "jwk" }).x!];
writeFileSync(keypair, JSON.stringify([...Buffer.from(d, "base64url"), ...Buffer.from(x, "base64url")]));
const hermesKey = join(dir, "hermes.txt");
writeFileSync(hermesKey, "a-made-up-service-key-of-twenty-chars");

type Where = "a closed port" | "HTTP 429" | "HTTP 403";
/** A loopback URL with the canary in its query: a closed port, or a server that answers `status`. Returns the URL and the port. */
function target(where: Where) {
  const status = where === "HTTP 429" ? 429 : 403;
  const server = Bun.serve({ port: 0, fetch: () => new Response("no", { status }) });
  const port = server.port;
  if (where === "a closed port") void server.stop(true);
  return { url: `http://127.0.0.1:${port}/?api-key=${CANARY}`, port: String(port), stop: () => void server.stop(true) };
}

async function run(script: string, args: string[], env: Record<string, string>) {
  const p = Bun.spawn(["bun", join(SCRIPTS, script), ...args], {
    env: { PATH: process.env.PATH ?? "", HOME: process.env.HOME ?? dir, ...env },
    stdout: "pipe",
    stderr: "pipe",
  });
  const [out, err, code] = await Promise.all([new Response(p.stdout).text(), new Response(p.stderr).text(), p.exited]);
  return { text: `${out}\n${err}`, code };
}

const scripts: { name: string; script: string; args: string[]; env: (url: string) => Record<string, string>; retries429?: boolean }[] = [
  { name: "guess-count", script: "guess-count.ts", args: ["--pot", POT, "--keypair", keypair], env: (url) => ({ RPC_URL: url }) },
  {
    name: "race-record",
    script: "race-record.ts",
    args: ["--pot", POT, "--subject", "0", "--minute", "1800000000", "--keypair", keypair],
    env: (url) => ({ RPC_URL: url, HERMES_API_KEY_FILE: hermesKey }),
  },
  {
    name: "cake-record",
    script: "cake-record.ts",
    args: ["--campaign", POT, "--keypair", keypair],
    env: (url) => ({ RPC_URL: url, HERMES_API_KEY_FILE: hermesKey }),
  },
  { name: "capture-cake-tx", script: "capture-cake-tx.ts", args: [], env: (url) => ({ CAPTURE_RPC_URL: url }), retries429: true },
  { name: "capture-proof-tx", script: "capture-proof-tx.ts", args: [], env: (url) => ({ CAPTURE_RPC_URL: url }), retries429: true },
];

describe("a script that cannot reach its RPC prints no URL, no host and no key", () => {
  for (const s of scripts)
    for (const where of ["a closed port", "HTTP 429", "HTTP 403"] as Where[]) {
      if (s.retries429 && where === "HTTP 429") continue;
      test(`${s.name}: ${where}`, async () => {
        const t = target(where);
        try {
          const { text, code } = await run(s.script, s.args, s.env(t.url));
          expect(code).not.toBe(0);
          for (const secret of [CANARY, "api-key", "127.0.0.1", `:${t.port}`, "localhost"]) expect(text).not.toContain(secret);
          expect(text).toContain("the script stopped:"); // the one line, with the error's name and message
        } finally {
          t.stop();
        }
      }, 60_000);
    }
});

describe("the redaction", () => {
  test("every URL and every key-shaped value in an error's message is cut; the name and the rest of the message stay", () => {
    expect(redact(`fetch failed for https://rpc.example.com/v1/abc?api-key=${CANARY} and http://127.0.0.1:9/`)).toBe("fetch failed for <url> and <url>");
    // 0.2.0: the Bearer token is cut too; 0.1.0 cut the word "Bearer" and kept the token after it.
    expect(redact("the request had api-key=abc123 and token: xyz and Authorization: Bearer q")).toBe(
      "the request had api-key=<redacted> and token: <redacted> and Authorization: <redacted> <redacted>",
    );
    expect(redact(`curl -H "Authorization: Bearer ${CANARY}"`)).not.toContain(CANARY);
    expect(redact(`bearer ${CANARY}`)).toBe("bearer <redacted>");
    expect(describeError(Object.assign(new TypeError("Unable to connect"), { path: `http://x/?api-key=${CANARY}` }))).toBe("TypeError: Unable to connect");
    expect(describeError("plain")).toBe("Error: plain");
  });

  test("a service's crash keeps its stack, redacted; an error with no stack is told in one line", () => {
    const error = new Error(`the read of https://rpc.example.com/?api-key=${CANARY} failed`);
    const told = describeWithStack(error);
    expect(told).toStartWith("Error: the read of <url> failed\n");
    expect(told).toContain("script-leak.test.ts"); // the frames stay: a crash in the journal still says where
    expect(told).not.toContain(CANARY);
    const noStack = Object.assign(new TypeError("Unable to connect"), { path: `http://x/?api-key=${CANARY}` });
    noStack.stack = undefined;
    expect(describeWithStack(noStack)).toBe("TypeError: Unable to connect");
    expect(describeWithStack("plain")).toBe("Error: plain");
  });
});
