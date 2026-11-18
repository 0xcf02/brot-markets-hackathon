/**
 * Purpose: the icon fetcher's request-forgery guard, the cases the exposure audit of 2026-11-17 (H3) named that the
 *          other files did not test one by one: every literal spelling of a refused host (decimal and hex IPv4, the
 *          cloud metadata address, IPv4-mapped, IPv4-compatible and SIIT IPv6, unique-local and link-local IPv6) is
 *          refused before any connection; DNS is asked once per GET and the connection goes to that answer, so a name
 *          that turns private between the check and the connection (DNS rebinding) is never reached there; and the
 *          real opener connects to the checked address and never looks the name up again.
 *          Filter: `bun test services/icons -t "icon request forgery"`.
 * Version: 0.1.0
 * Sprint:  security hardening, 2026-11-17
 */
import { afterEach, describe, expect, test } from "bun:test";

import { isPublicAddress } from "../src/address";
import { DEFAULT_GET, guardedGet, IconRefused } from "../src/guarded-get";
import { PUBLIC, scriptedHost, towards, type Host } from "./kit";

let host: Host | null = null;
afterEach(async () => {
  await host?.close();
  host = null;
});

async function reason(run: Promise<unknown>): Promise<string> {
  try {
    await run;
    return "read";
  } catch (error) {
    if (error instanceof IconRefused) return error.reason;
    throw error;
  }
}

describe("icon request forgery", () => {
  test("every literal spelling of a refused host is refused before any connection", async () => {
    host = await scriptedHost({ "/a": { chunks: ["{}"] } });
    const deps = towards(host, {});
    for (const raw of [
      "https://2130706433/a", // 127.0.0.1 in decimal
      "https://0x7f.0.0.1/a",
      "https://0177.0.0.1/a",
      "https://127.1/a",
      "https://0.0.0.0/a",
      "https://169.254.169.254/latest/meta-data/",
      "https://[::ffff:127.0.0.1]/a",
      "https://[::ffff:a9fe:a9fe]/a", // 169.254.169.254, mapped
      "https://[::127.0.0.1]/a", // IPv4-compatible
      "https://[::ffff:0:127.0.0.1]/a", // SIIT
      "https://[::1]/a",
      "https://[fd00:ec2::254]/a", // a cloud's IPv6 metadata address, unique-local
      "https://[fc00::1]/a",
      "https://[fe80::1]/a",
      "https://10.0.0.1/a",
      "https://192.168.1.1/a",
    ])
      expect([raw, await reason(guardedGet(new URL(raw), 100, deps))]).toEqual([raw, "private_address"]);
    expect(deps.opened).toEqual([]);
    for (const a of ["::127.0.0.1", "::ffff:0:127.0.0.1", "fd00:ec2::254", "64:ff9b::a9fe:a9fe"])
      expect([a, isPublicAddress(a)]).toEqual([a, false]);
  });

  test("DNS rebinding: one lookup per GET, the connection to that answer; a private answer is never reached", async () => {
    host = await scriptedHost({ "/a.json": { chunks: ["{}"] } });
    const deps = towards(host, {});
    const answers = [[PUBLIC], ["127.0.0.1"], ["169.254.169.254"]];
    let lookups = 0;
    deps.resolve = async () => answers[Math.min(lookups++, answers.length - 1)];
    const got = await guardedGet(new URL("https://flip.example/a.json"), 100, deps);
    expect([got.status, lookups, deps.opened]).toEqual([200, 1, [`${PUBLIC} flip.example`]]);
    // The same name, now answering a private address: refused at the check, nothing opened.
    expect(await reason(guardedGet(new URL("https://flip.example/a.json"), 100, deps))).toBe("private_address");
    expect(await reason(guardedGet(new URL("https://flip.example/a.json"), 100, deps))).toBe("private_address");
    expect([lookups, deps.opened.length]).toEqual([3, 1]);
  });

  test("the real opener connects to the checked address, never to a second lookup of the name", async () => {
    // `.invalid` never resolves (RFC 6761): a lookup of it would fail as ENOTFOUND, or as the opener's own refusal.
    const outcome = (address: string) =>
      DEFAULT_GET.open(address, new URL("https://rebind.invalid/a.json"), AbortSignal.timeout(3_000)).then(
        (answer) => {
          answer.destroy();
          return "answered";
        },
        (error: NodeJS.ErrnoException) => `${error.code ?? ""} ${error.message}`,
      );
    const failure = await outcome("127.0.0.1");
    expect(failure).not.toContain("ENOTFOUND");
    expect(failure).not.toContain("EAI_AGAIN");
    expect(failure).not.toContain("no second lookup");
    // The control: handed a name instead of an address, the opener refuses to look it up.
    expect(await outcome("rebind.invalid")).toContain("no second lookup");
  });
});
