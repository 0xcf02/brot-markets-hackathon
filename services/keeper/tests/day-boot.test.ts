/**
 * Purpose: the keeper's start with the day's settings (Sprint 54, lane qs, the keeper's day, stage 1; design v2 L4 and M5), RUN as a process on a closed
 *          loopback port (no cluster, no key): (1) with NEITHER `KEEPER_DAY_CALLS` nor `KEEPER_DAY_STATE` set (a server whose keeper.env has not been
 *          edited yet) it starts and goes as far as the cluster check, where the closed port stops it, as before; (2) with `KEEPER_DAY_STATE` it has
 *          WRITTEN the day file before that first call (the boot's write); (3) a `KEEPER_DAY_CALLS` out of reason no longer stops the start (it warns once and the day has no allowance), and `KEEPER_DAY=off` builds no day;
 *          (4) `KEEPER_MODE=house` reads its mode BEFORE the day is built: it builds none (no file, and a setting the day would refuse is not read), and
 *          stops where it always did.
 * Version: 0.1.0
 * Sprint:  54 (lane qs, the keeper's day, stage 1)
 */
import { generateKeyPairSync } from "node:crypto";
import { existsSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, test } from "bun:test";
import { PROGRAM_ID } from "@brot/sdk/read";

const ROOT = new URL("../../../", import.meta.url).pathname;
const dir = mkdtempSync(join(tmpdir(), "day-boot-"));
const keypair = join(dir, "wallet.json");
const { privateKey, publicKey } = generateKeyPairSync("ed25519");
const [d, x] = [privateKey.export({ format: "jwk" }).d!, publicKey.export({ format: "jwk" }).x!];
writeFileSync(keypair, JSON.stringify([...Buffer.from(d, "base64url"), ...Buffer.from(x, "base64url")]));

/** A loopback URL on a port nothing listens on. */
function closedPort() {
  const server = Bun.serve({ port: 0, fetch: () => new Response("no") });
  const url = `http://127.0.0.1:${server.port}/`;
  void server.stop(true);
  return url;
}

async function start(env: Record<string, string>) {
  const p = Bun.spawn(["bun", join(ROOT, "services/keeper/src/main.ts")], {
    cwd: ROOT,
    env: { PATH: process.env.PATH ?? "", HOME: process.env.HOME ?? dir, KEEPER_RPC_URL: closedPort(), KEEPER_KEYPAIR: keypair, ...env },
    stdout: "pipe",
    stderr: "pipe",
  });
  const [out, err, code] = await Promise.all([new Response(p.stdout).text(), new Response(p.stderr).text(), p.exited]);
  return { text: `${out}\n${err}`, code };
}

describe("the keeper's start with the day's settings", () => {
  test("with neither KEEPER_DAY_CALLS nor KEEPER_DAY_STATE set, it starts: only the closed port stops it, at the cluster check, as before", async () => {
    const { text, code } = await start({});
    expect(code).not.toBe(0);
    expect(text).toContain("the keeper stopped:");
    expect(text).not.toContain("KEEPER_DAY");
  }, 60_000);

  test("with KEEPER_DAY_STATE, the day file is written at boot, before the first call (the closed port stops the start after it)", async () => {
    const file = join(dir, "state", "day.json");
    const { text, code } = await start({ KEEPER_DAY_STATE: file, KEEPER_DAY_CALLS: "13600" });
    expect(code).not.toBe(0);
    expect(text).toContain("the keeper stopped:");
    expect(existsSync(file)).toBe(true);
    const data = JSON.parse(readFileSync(file, "utf8")) as Record<string, unknown>;
    expect(data).toMatchObject({ version: 1, program: PROGRAM_ID, cluster: "devnet", used: 0, cleanStop: false, shortLives: 0 });
  }, 60_000);

  test("a KEEPER_DAY_CALLS out of reason (`13,600`, `13_600`, `1500`) does NOT stop the keeper: it warns once, the day file is written and only the closed port stops it", async () => {
    for (const [i, bad] of ["13,600", "13_600", "1500"].entries()) {
      const file = join(dir, `typo${i}`, "day.json");
      const { text, code } = await start({ KEEPER_DAY_STATE: file, KEEPER_DAY_CALLS: bad });
      expect(code).not.toBe(0);
      expect(text).toContain("the keeper stopped:"); // the cluster check, as with nothing set
      expect(text).not.toContain("is refused");
      expect(text.split("no_allowance").length - 1).toBe(1); // warned ONCE
      expect(text).toContain(`KEEPER_DAY_CALLS=${bad}`);
      expect(existsSync(file)).toBe(true); // the day started
    }
  }, 120_000);

  test("KEEPER_DAY=off runs the old expression: no day, no file, one client, and the setting the day would warn of is not read", async () => {
    const file = join(dir, "off", "day.json");
    const { text, code } = await start({ KEEPER_DAY: "off", KEEPER_DAY_STATE: file, KEEPER_RACE_STATE: join(dir, "off", "race.json"), KEEPER_DAY_CALLS: "13,600" });
    expect(code).not.toBe(0);
    expect(text).toContain("the keeper stopped:");
    expect(text).not.toContain("KEEPER_DAY_CALLS");
    expect(existsSync(file)).toBe(false);
    expect(existsSync(join(dir, "off", "race.json.day"))).toBe(false);
  }, 60_000);

  test("KEEPER_MODE=house reads its mode before the day is built: no file, and the setting the day would refuse is not read", async () => {
    const file = join(dir, "house", "day.json");
    const { text, code } = await start({ KEEPER_MODE: "house", KEEPER_HOUSE_SCHEDULE: join(dir, "schedule.json"), KEEPER_DAY_STATE: file, KEEPER_DAY_CALLS: "100" });
    expect(code).not.toBe(0);
    expect(text).toContain("the keeper stopped:");
    expect(text).not.toContain("KEEPER_DAY_CALLS");
    expect(existsSync(file)).toBe(false);
  }, 60_000);
});
