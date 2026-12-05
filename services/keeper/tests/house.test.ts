/**
 * Purpose: the house-opener module (Sprint 31; Sprint 25's DoD line, moved here), no cluster: the team's schedule parsed
 *          whole (a duplicate name, an unknown kind or an extra field refused) and each item's due period with its fixed
 *          deadline; the config deciding whether the house may open (the HOUSE feature, the kind's switch, the house
 *          kinds, the minimum duration); and the cycle with a fake chain and landing: off while the builder is absent;
 *          the id persisted before the send, then the opening simulated and sent with the house opener as opener and the
 *          config's version; a second cycle in the same period does nothing; a lost answer retried with the same id and
 *          found on-chain; a refusal read again (a lost send that landed is recorded so), else recorded and alerted, never
 *          retried (a permanent one; a transient one is house-retry.test.ts's, Sprint 36); a dry run persists nothing.
 * Version: 0.0.2 (the fix round)
 * Sprint:  31 (keeper v5, the house opener)
 */
import { afterAll, describe, expect, test } from "bun:test";
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { generateKeyPairSigner, getBase64Decoder, type Instruction } from "@solana/kit";
import {
  ACCOUNT_TAG,
  campaignAddress,
  CLOCK_SYSVAR_ID,
  configAddress,
  FEATURES,
  LAYOUT_VERSION,
  PROGRAM_ID,
  ReaderKind,
  type SolanaRpc,
} from "@brot/sdk/read";

import * as A from "../../../packages/sdk/src/idl/generated/accounts";
import type { Alerter } from "../src/alert";
import { houseClosedFor, houseCycle, type HouseContext } from "../src/house-open";
import { dueOf, parseSchedule } from "../src/house-schedule";
import type { ItemResult } from "../src/landing";
import type { HouseOpening } from "../src/v5-builders";
import { campaignWith, configWith, KEY } from "./kit/accounts";

const dir = mkdtempSync(join(tmpdir(), "brot-house-"));
afterAll(() => rmSync(dir, { recursive: true, force: true }));
const NOW = 1_800_003_700n;
const item = {
  name: "sol-daily",
  kind: "PriceTouch",
  direction: "Above",
  feed_id: "ef".repeat(32),
  metric_account: KEY(9),
  target: "15000000000",
  start_at: 1_800_000_000,
  every_secs: 3_600,
  duration_secs: 7_200,
};
const schedulePath = join(dir, "schedule.json");
writeFileSync(schedulePath, JSON.stringify({ version: 1, items: [item] }));
const all = (1 << 6) - 1;
const config = (over: { features?: number; houseKinds?: number } = {}) => {
  const base = configWith({ tag: ACCOUNT_TAG.globalConfig, version: LAYOUT_VERSION.globalConfig, paramsVersion: 7 });
  return {
    ...base,
    switches: { kindsEnabled: all, featuresEnabled: over.features ?? 63 },
    limits: { ...base.limits, houseKinds: over.houseKinds ?? all },
    schedule: { ...base.schedule, minDurationSecs: 900 },
  };
};

function chain(cfg: ReturnType<typeof config>) {
  const accounts = new Map<string, { owner: string; data: Uint8Array }>();
  const clock = new Uint8Array(40);
  new DataView(clock.buffer).setBigInt64(32, NOW, true);
  accounts.set(CLOCK_SYSVAR_ID, { owner: "Sysvar1111111111111111111111111111111111111", data: clock });
  const put = async (at: Promise<string> | string, data: Uint8Array) =>
    accounts.set(await at, { owner: PROGRAM_ID, data });
  const ready = put(configAddress(), new Uint8Array(A.getGlobalConfigEncoder().encode(cfg)));
  const rpc = {
    getAccountInfo: (at: string) => ({
      send: async () => {
        await ready;
        const a = accounts.get(at);
        return {
          context: { slot: 1n },
          value: a && {
            owner: a.owner,
            lamports: 1n,
            executable: false,
            data: [getBase64Decoder().decode(a.data), "base64"],
          },
        };
      },
    }),
  } as unknown as SolanaRpc;
  const openOnChain = async (id: bigint, creator: string) => {
    const c = campaignWith({
      tag: ACCOUNT_TAG.campaign,
      version: LAYOUT_VERSION.campaign,
      id,
      creator: creator as never,
    });
    await put(campaignAddress(id), new Uint8Array(A.getCampaignEncoder().encode(c)));
  };
  return { rpc, openOnChain };
}

async function context(statePath: string, outcome: ItemResult["outcome"], cfg = config(), dryRun = false) {
  const payer = await generateKeyPairSigner();
  const { rpc, openOnChain } = chain(cfg);
  const built: HouseOpening[] = [];
  const alerts: unknown[] = [];
  const ctx: HouseContext = {
    cluster: "devnet",
    landing: { rpc, payer, dryRun, fees: { floor: 0n, ceiling: 1n, maxLamports: 1n }, batchMax: 1 },
    ...{ schedulePath, statePath, now: () => 1 },
    builders: { houseOpenCampaign: async (o) => (built.push(o), { programAddress: PROGRAM_ID } as Instruction) },
    alerter: { alert: (kind, key, detail) => (alerts.push({ kind, key, detail }), true) } as Alerter,
    land: async (_, items) => {
      expect(existsSync(statePath) || dryRun).toBe(true); // the id is on disk before the send
      const detail = outcome === "refused" ? "DuplicateQuestion" : null;
      return items.map((i) => ({ key: i.key, kind: i.kind, outcome, detail, signature: "sig" }));
    },
  };
  return { ctx, built, alerts, payer, openOnChain };
}

describe("the house-opener module", () => {
  test("the schedule: parsed whole, each item's due period and its fixed deadline", () => {
    const s = parseSchedule(readFileSync(schedulePath, "utf8"));
    const [due] = dueOf(s, NOW);
    expect([due!.period, due!.deadlineAt, due!.kind, due!.target]).toEqual([
      1,
      1_800_003_600n + 7_200n,
      ReaderKind.PriceTouch,
      15_000_000_000n,
    ]);
    expect(dueOf(s, 1_799_999_999n)).toEqual([]);
    for (const bad of [
      { version: 1, items: [item, item] },
      { version: 1, items: [{ ...item, kind: "Lottery" }] },
      { version: 1, items: [{ ...item, price: 1 }] },
    ])
      expect(() => parseSchedule(JSON.stringify(bad))).toThrow("does not match its schema");
    const example = parseSchedule(readFileSync(join(import.meta.dir, "../house-schedule.example.json"), "utf8"));
    expect(example.items.map((i) => i.name)).toEqual(["sol-usd-daily"]);
  });

  test("the config decides: the HOUSE feature, the kind's switch, the house kinds, the minimum duration", () => {
    const [due] = dueOf(parseSchedule(JSON.stringify({ version: 1, items: [item] })), NOW);
    expect(houseClosedFor(config(), due!, NOW)).toBeNull();
    expect(houseClosedFor(config({ features: 63 - FEATURES.house }), due!, NOW)).toBe("the HOUSE feature is off");
    expect(houseClosedFor(config({ houseKinds: all - (1 << ReaderKind.PriceTouch) }), due!, NOW)).toContain(
      "not a house kind",
    );
    expect(houseClosedFor(config(), due!, due!.deadlineAt - 899n)).toContain("too late");
  });

  test("off without its builder; otherwise the id persisted, simulated and sent once per period", async () => {
    const statePath = join(dir, "state-a.json");
    const { ctx, built } = await context(statePath, "landed");
    expect((await houseCycle({ ...ctx, builders: {} })).off).toBe(true);
    expect(await houseCycle(ctx)).toMatchObject({ off: false, due: 1, opened: 1 });
    expect(built[0]).toMatchObject({
      opener: ctx.landing.payer.address,
      expectedParamsVersion: 7,
      deadlineAt: 1_800_010_800n,
    });
    const [rec] = JSON.parse(readFileSync(statePath, "utf8")).openings;
    expect(rec).toMatchObject({ name: "sol-daily", period: 1, status: "landed", id: built[0]!.id.toString() });
    expect(await houseCycle(ctx)).toMatchObject({ due: 0, opened: 0 });
    expect(built).toHaveLength(1);
  });

  test("a lost answer is retried with the same id and found on-chain; a refusal read again, then recorded and alerted", async () => {
    const statePath = join(dir, "state-b.json");
    const lost = await context(statePath, "failed");
    expect(await houseCycle(lost.ctx)).toMatchObject({ failed: 1 });
    const id = BigInt(JSON.parse(readFileSync(statePath, "utf8")).openings[0].id);
    await lost.openOnChain(id, lost.ctx.landing.payer.address);
    expect(await houseCycle(lost.ctx)).toMatchObject({ due: 1, opened: 0, failed: 0 });
    expect(lost.built).toHaveLength(1);
    expect(JSON.parse(readFileSync(statePath, "utf8")).openings[0]).toMatchObject({ id: `${id}`, status: "landed" });
    const refused = await context(join(dir, "state-c.json"), "refused");
    expect(await houseCycle(refused.ctx)).toMatchObject({ refused: 1 });
    expect(refused.alerts).toEqual([
      { kind: "house_open_failed", key: "sol-daily:1", detail: expect.objectContaining({ outcome: "refused" }) },
    ]);
    expect(await houseCycle(refused.ctx)).toMatchObject({ due: 0 });
    // A refusal of an id a lost earlier send opened: read again, it landed, and nothing is alerted.
    const late = await context(join(dir, "state-e.json"), "refused");
    const send = late.ctx.land!;
    late.ctx.land = async (c, items) => (await late.openOnChain(late.built[0]!.id, c.payer.address), send(c, items));
    expect(await houseCycle(late.ctx)).toMatchObject({ opened: 1, refused: 0 });
    expect(late.alerts).toEqual([]);
  });

  test("a dry run persists nothing", async () => {
    const statePath = join(dir, "state-d.json");
    expect(await houseCycle((await context(statePath, "wouldSend", config(), true)).ctx)).toMatchObject({
      wouldOpen: 1,
    });
    expect(existsSync(statePath)).toBe(false);
  });
});
