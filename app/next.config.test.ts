/**
 * Purpose: the site's Content-Security-Policy lets the page reach the Mobile Wallet Adapter's socket on the phone
 *          (ws://localhost:<port>), which it refused before 2026-10-15, and the http://localhost request by which
 *          Chrome asks for the local network permission first, which it refused before 2026-11-09; and keeps the rest
 *          of the policy closed.
 * Version: 0.2.0 (the permission request)
 * Sprint:  the Solana Mobile submission (2026-10-15)
 */
import { describe, expect, test } from "bun:test";
import config from "./next.config";

const policy = async () => {
  const settings = await config("test");
  const [rules] = await settings.headers!();
  return rules!.headers.find((h) => h.key === "Content-Security-Policy")!.value;
};

describe("the Content-Security-Policy", () => {
  test("lets the page connect to the MWA wallet's socket on the phone", async () => {
    const connect = (await policy()).split("; ").find((d) => d.startsWith("connect-src "));
    expect(connect?.split(" ")).toContain("ws://localhost:*");
  });

  test("lets MWA's 'Continue to Allow' reach http://localhost, on its default port only, so Chrome asks", async () => {
    const sources = (await policy())
      .split("; ")
      .find((d) => d.startsWith("connect-src "))
      ?.split(" ");
    expect(sources).toContain("http://localhost");
    expect(sources?.filter((s) => s.startsWith("http://localhost"))).toEqual(["http://localhost"]);
    expect(sources).not.toContain("http://127.0.0.1:*");
  });

  test("without our Umami configured, no other script origin", async () => {
    const script = (await policy()).split("; ").find((d) => d.startsWith("script-src "));
    expect(script).toBe("script-src 'self' 'unsafe-inline'");
  });

  test("keeps the rest closed", async () => {
    const csp = await policy();
    expect(csp).toContain("default-src 'self'");
    expect(csp).toContain("object-src 'none'");
    expect(csp).toContain("frame-ancestors 'none'");
  });
});
