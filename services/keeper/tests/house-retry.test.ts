/**
 * Purpose: the house opener tries a transient refusal again inside its period (Sprint 36 lane s36f1, the pre-beta
 *          pass's F2), with a fake chain and landing, no cluster: a `SolUsdStale` keeps the period pending with the same
 *          id and a doubling wait, nothing is sent before the wait is over, and the next try lands it, once; each
 *          transient refusal named in house-retry.ts is one of the program's codes; a permanent refusal (a duplicate
 *          question, a house kind off) is refused at once and alerted; the tries stop at `MAX_TRIES`, and a wait that
 *          would end too late for the minimum duration refuses the period instead. Filter: `bun test services/keeper`.
 * Version: 0.1.0
 * Sprint:  36 (pre-beta verification), fix lane s36f1
 */
import { afterAll, describe, expect, test } from "bun:test";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { generateKeyPairSigner, getBase64Decoder, type Instruction } from "@solana/kit";
import {
  ACCOUNT_TAG,
  BROT_ERROR_CODES,
  campaignAddress,
  CLOCK_SYSVAR_ID,
  configAddress,
  LAYOUT_VERSION,
  PROGRAM_ID,
  type SolanaRpc,
} from "@brot/sdk/read";

import * as A from "../../../packages/sdk/src/idl/generated/accounts";
import type { Alerter } from "../src/alert";
import { houseCycle, type HouseContext } from "../src/house-open";
import { MAX_TRIES, TRANSIENT_REFUSALS, transientRefusal, waitAfter } from "../src/house-retry";
import type { ItemResult } from "../src/landing";
import { campaignWith, configWith, KEY } from "./kit/accounts";

const dir = mkdtempSync(join(tmpdir(), "brot-house-retry-"));
afterAll(() => rmSync(dir, { recursive: true, force: true }));
const NOW = 1_800_003_700n;
const schedulePath = join(dir, "schedule.json");
const item = {
  ...{ name: "sol-daily", kind: "PriceTouch", direction: "Above", feed_id: "ef".repeat(32), metric_account: KEY(9) },
  ...{ target: "15000000000", start_at: 1_800_000_000, every_secs: 3_600, duration_secs: 7_200 },
};
writeFileSync(schedulePath, JSON.stringify({ version: 1, items: [item] }));
const STALE = BROT_ERROR_CODES.SolUsdStale;

function world(minDurationSecs = 900) {
  const base = configWith({ tag: ACCOUNT_TAG.globalConfig, version: LAYOUT_VERSION.globalConfig, paramsVersion: 7 });
  const cfg = {
    ...base,
    switches: { kindsEnabled: 63, featuresEnabled: 63 },
    limits: { ...base.limits, houseKinds: 63 },
    schedule: { ...base.schedule, minDurationSecs },
  };
  const accounts = new Map<string, Uint8Array>();
  const clock = new Uint8Array(40);
  new DataView(clock.buffer).setBigInt64(32, NOW, true);
  const owners = new Map<string, string>([[CLOCK_SYSVAR_ID, "Sysvar1111111111111111111111111111111111111"]]);
  accounts.set(CLOCK_SYSVAR_ID, clock);
  const put = async (at: Promise<string>, data: Uint8Array) => accounts.set(await at, data);
  const ready = put(configAddress(), new Uint8Array(A.getGlobalConfigEncoder().encode(cfg)));
  const rpc = {
    getAccountInfo: (at: string) => ({
      send: async () => {
        await ready;
        const data = accounts.get(at);
        const owner = owners.get(at) ?? PROGRAM_ID;
        const value = data && {
          owner,
          lamports: 1n,
          executable: false,
          data: [getBase64Decoder().decode(data), "base64"],
        };
        return { context: { slot: 1n }, value };
      },
    }),
  } as unknown as SolanaRpc;
  const opened = async (id: bigint, creator: string) =>
    put(
      campaignAddress(id),
      new Uint8Array(
        A.getCampaignEncoder().encode(
          campaignWith({ tag: ACCOUNT_TAG.campaign, version: LAYOUT_VERSION.campaign, id, creator: creator as never }),
        ),
      ),
    );
  return { rpc, opened };
}

/** A house opener whose landing answers `answers` in turn (the last one repeats); a landed one opens it on-chain. */
async function opener(statePath: string, answers: { outcome: ItemResult["outcome"]; code?: number }[], min = 900) {
  const payer = await generateKeyPairSigner();
  const { rpc, opened } = world(min);
  const clock = { ms: 1_000_000 };
  const sent: bigint[] = [];
  const alerts: { kind: string; detail: unknown }[] = [];
  const ctx: HouseContext = {
    landing: { rpc, payer, dryRun: false, fees: { floor: 0n, ceiling: 1n, maxLamports: 1n }, batchMax: 1 },
    ...{ schedulePath, statePath, now: () => clock.ms },
    builders: {
      houseOpenCampaign: async (o) => (sent.push(o.id), { programAddress: PROGRAM_ID } as Instruction),
    },
    alerter: { alert: (kind, _key, detail) => (alerts.push({ kind, detail }), true) } as Alerter,
    land: async (_, items) => {
      const a = answers[Math.min(sent.length - 1, answers.length - 1)]!;
      if (a.outcome === "landed") await opened(sent.at(-1)!, payer.address);
      return items.map((i) => ({ key: i.key, kind: i.kind, outcome: a.outcome, detail: null, code: a.code ?? null }));
    },
  };
  const record = () => JSON.parse(readFileSync(statePath, "utf8")).openings[0];
  return { ctx, clock, sent, alerts, record };
}

describe("the house opener retries a transient refusal", () => {
  test("every transient refusal is one of the program's codes; a permanent one is not transient", () => {
    for (const name of TRANSIENT_REFUSALS) expect(transientRefusal(BROT_ERROR_CODES[name])).toBe(true);
    for (const name of ["DuplicateQuestion", "HouseKindNotAllowed", "FeatureDisabled", "ScheduleOutOfRange"] as const)
      expect(transientRefusal(BROT_ERROR_CODES[name])).toBe(false);
    expect([transientRefusal(null), transientRefusal(undefined), transientRefusal(1)]).toEqual([false, false, false]);
    expect([1, 2, 3, 4, 5, 6, 7].map(waitAfter)).toEqual([30_000, 60_000, 120_000, 240_000, 480_000, 600_000, 600_000]);
  });

  test("SolUsdStale: the period stays pending with the same id, waits, then lands once", async () => {
    const o = await opener(join(dir, "a.json"), [{ outcome: "refused", code: STALE }, { outcome: "landed" }]);
    expect(await houseCycle(o.ctx)).toMatchObject({ retrying: 1, refused: 0, failed: 0 });
    expect(o.record()).toMatchObject({ status: "pending", tries: 1, last_code: STALE, retry_at: 1_030_000 });
    expect(o.alerts).toEqual([]);
    // Before the wait is over nothing is built or sent.
    o.clock.ms += 29_999;
    expect(await houseCycle(o.ctx)).toMatchObject({ retrying: 1, due: 0 });
    expect(o.sent).toHaveLength(1);
    o.clock.ms += 1;
    expect(await houseCycle(o.ctx)).toMatchObject({ opened: 1, retrying: 0 });
    expect(o.sent).toEqual([o.sent[0]!, o.sent[0]!]); // the same id both times: the program refuses a second opening
    expect(o.record()).toMatchObject({ status: "landed", tries: 2 });
    expect(await houseCycle(o.ctx)).toMatchObject({ due: 0, opened: 0 });
    expect(o.sent).toHaveLength(2);
  });

  test("a permanent refusal is refused at once and alerted, never tried again", async () => {
    const code = BROT_ERROR_CODES.HouseKindNotAllowed;
    const o = await opener(join(dir, "b.json"), [{ outcome: "refused", code }]);
    expect(await houseCycle(o.ctx)).toMatchObject({ refused: 1, retrying: 0 });
    expect(o.record()).toMatchObject({ status: "refused", last_code: code });
    expect(o.alerts.map((a) => a.kind)).toEqual(["house_open_failed"]);
    o.clock.ms += 3_600_000;
    expect(await houseCycle(o.ctx)).toMatchObject({ due: 0 });
    expect(o.sent).toHaveLength(1);
  });

  test("the tries stop at MAX_TRIES: the period is then refused and alerted once", async () => {
    const o = await opener(join(dir, "c.json"), [{ outcome: "refused", code: STALE }]);
    for (let i = 0; i < MAX_TRIES + 2; i++) {
      await houseCycle(o.ctx);
      o.clock.ms += 600_000;
    }
    expect(o.sent).toHaveLength(MAX_TRIES);
    expect(o.record()).toMatchObject({ status: "refused", tries: MAX_TRIES });
    expect(o.alerts.map((a) => a.kind)).toEqual(["house_open_failed"]);
  });

  test("a wait that would end too late for the minimum duration refuses the period instead", async () => {
    // The period's deadline is 7,100 s ahead; a minimum duration of 7,080 s leaves no room for a 30 s wait.
    const o = await opener(join(dir, "d.json"), [{ outcome: "refused", code: STALE }], 7_080);
    expect(await houseCycle(o.ctx)).toMatchObject({ refused: 1, retrying: 0 });
    expect(o.record()).toMatchObject({ status: "refused" });
  });
});
