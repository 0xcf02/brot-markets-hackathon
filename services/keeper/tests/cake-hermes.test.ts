/**
 * Purpose: Pyth's service client and its settings (Sprint 47, lane qs; moved out of cake-rules.test.ts in Sprint 50's fix
 *          round): its request, the key only in its header, a refusal never carrying it; the settings read from a file only.
 * Version: 0.1.0
 * Sprint:  47 (lane qs); 50
 */
import { describe, expect, test } from "bun:test";

import { loadHermesSettings } from "../src/config-hermes";
import { hermesClient, HermesRefused } from "../src/pyth-hermes";

describe("Pyth's service", () => {
  test("asks the first update at or after T for every feed, the key in its header only", async () => {
    const seen: { url: string; auth: string | null }[] = [];
    const answer = (status: number) =>
      (async (url: string, init: { headers: Record<string, string> }) => {
        seen.push({ url, auth: init.headers.authorization ?? null });
        return new Response(JSON.stringify({ binary: { encoding: "hex", data: [] } }), { status });
      }) as unknown as typeof fetch;
    const client = hermesClient({ url: "https://hermes.test/", apiKey: "SECRET", fetch: answer(200) });
    await expect(client.updateAt(["0xab", "cd"], 1_700n)).rejects.toThrow("no base64");
    expect(seen[0]).toEqual({
      url: "https://hermes.test/v2/updates/price/1700?ids[]=ab&ids[]=cd&encoding=base64&parsed=false",
      auth: "Bearer SECRET",
    });
    for (const [status, unfetchable] of [
      [403, true],
      [404, false],
      [429, false],
      [503, false],
    ] as const) {
      const refused = hermesClient({ url: "https://hermes.test", apiKey: "SECRET", fetch: answer(status) });
      const error = await refused.updateAt(["ab"], 1n).catch((e: unknown) => e);
      expect(error).toBeInstanceOf(HermesRefused);
      expect([(error as HermesRefused).unfetchable, String((error as Error).message).includes("SECRET")]).toEqual([
        unfetchable,
        false,
      ]);
    }
  });

  test("its settings: the file only, Pyth's hosts over https, never a throw", () => {
    const key = "k".repeat(24);
    expect(loadHermesSettings({ KEEPER_HERMES_API_KEY: key }, () => key)).toEqual({ off: true });
    const file = { KEEPER_HERMES_API_KEY_FILE: "/run/credentials/k" };
    expect(loadHermesSettings(file, () => ` ${key} \n`)).toEqual({
      settings: { url: "https://hermes.pyth.network", apiKey: key },
    });
    const curl = `curl -H "Authorization: Bearer ${key}" https://hermes.pyth.network`;
    expect(loadHermesSettings(file, () => curl)).toMatchObject({ settings: { apiKey: key } });
    const refused = (env: Record<string, string>, read: () => string) =>
      (loadHermesSettings({ ...file, ...env }, read) as { refused: string }).refused;
    expect(refused({ KEEPER_HERMES_URL: "http://hermes.pyth.network" }, () => key)).toContain("https");
    expect(refused({ KEEPER_HERMES_URL: "https://evil.example" }, () => key)).toContain("host");
    expect(refused({ KEEPER_HERMES_URL: "pyth.dourolabs.app/hermes" }, () => key)).toContain("not a URL");
    expect(
      refused({}, () => {
        throw new Error("EACCES");
      }),
    ).toContain("cannot be read");
    expect(refused({}, () => "")).toContain("holds no key");
  });
});
