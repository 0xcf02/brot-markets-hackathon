/**
 * Purpose: the house opener's test world (Sprint 36 lane s36f1 and its fix round), no cluster: the team's schedule (one
 *          hourly item, each period open two hours), a fake chain with the config and a clock the test moves
 *          (`setChain`), and a landing that answers in turn, opening the campaign on-chain when it lands; the alerts and
 *          the ids sent are recorded. `houseDir()` makes a test file's folder with the schedule, removed by the caller.
 * Version: 0.1.0
 * Sprint:  36 (pre-beta verification), fix lane s36f1
 */
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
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

import * as A from "../../../../packages/sdk/src/idl/generated/accounts";
import type { Alerter } from "../../src/alert";
import type { HouseContext } from "../../src/house-open";
import type { ItemResult } from "../../src/landing";
import { campaignWith, configWith, KEY } from "./accounts";

export const NOW = 1_800_003_700n;
export const item = {
  ...{ name: "sol-daily", kind: "PriceTouch", direction: "Above", feed_id: "ef".repeat(32), metric_account: KEY(9) },
  ...{ target: "15000000000", start_at: 1_800_000_000, every_secs: 3_600, duration_secs: 7_200 },
};
/** A fresh folder with the schedule in it, for one test file; the caller removes it. */
export function houseDir(): string {
  const dir = mkdtempSync(join(tmpdir(), "brot-house-retry-"));
  writeFileSync(join(dir, "schedule.json"), JSON.stringify({ version: 1, items: [item] }));
  return dir;
}
export const STALE = BROT_ERROR_CODES.SolUsdStale;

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
  const setChain = (t: bigint) => new DataView(clock.buffer).setBigInt64(32, t, true);
  setChain(NOW);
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
  return { rpc, opened, setChain };
}

/** A house opener whose landing answers `answers` in turn (the last one repeats); a landed one opens it on-chain. */
export async function opener(
  statePath: string,
  answers: { outcome: ItemResult["outcome"]; code?: number }[],
  min = 900,
) {
  const payer = await generateKeyPairSigner();
  const { rpc, opened, setChain } = world(min);
  const clock = { ms: 1_000_000 };
  const sent: bigint[] = [];
  const alerts: { kind: string; detail: unknown }[] = [];
  const ctx: HouseContext = {
    cluster: "devnet",
    landing: { rpc, payer, dryRun: false, fees: { floor: 0n, ceiling: 1n, maxLamports: 1n }, batchMax: 1 },
    ...{ schedulePath: join(dirname(statePath), "schedule.json"), statePath, now: () => clock.ms },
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
  return { ctx, clock, sent, alerts, record, setChain };
}
