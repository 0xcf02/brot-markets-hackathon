/**
 * Purpose: the indexer's shared-win route (2026-11-16, the Victory Screen's link preview), on the indexer's own fake
 *          chain and no cluster: a settlement that paid a baker more than it put in answers that entry's joins (by
 *          side, the Turbo on top, the voucher's part), what came back and the closed campaign, and never the wallet;
 *          a settlement that paid less, one in a campaign not closed yet, a key with no settlement are 404s; a bad key
 *          or any query parameter is a 400. Two entries settled in one transaction are told apart by the key's
 *          instruction indexes.
 * Version: 0.1.0
 * Sprint:  outside the roadmap (the Victory Screen's link preview, 2026-11-16)
 */
import { describe, expect, test } from "bun:test";
import { SettleMode } from "@brot/sdk/read";
import { ClosedCampaignSchema } from "@brot/sdk/schemas";

import { handle } from "../src/api/routes";
import { openStore } from "../src/db/store";
import { createIngest } from "../src/ingest";
import { ADDR, closed, finalized, noLive, opened, resolved, scripted, SIG, SOL, txOf } from "./fake-chain";
import * as V from "./fake-chain-v5";

const [C1, B1, B2, VOUCHER] = [ADDR(2), ADDR(6), ADDR(7), ADDR(9)];
const TURBO = SOL / 10n;

/** B1: YES 2 SOL with 0.1 SOL of Turbo, then a 0.5 SOL voucher on YES; B2: NO 1 SOL. YES wins; both settled in "d". */
const CYCLE = [
  txOf("a", 10, [opened(C1), V.join(C1, 1n, B1, 0, 2n * SOL, [2n * SOL, 0n], { turbo: TURBO })]),
  txOf("b", 11, [V.join(C1, 2n, B2, 1, SOL, [2n * SOL, SOL])]),
  txOf("c", 12, [V.voucherUsed(C1, 3n, B1, 0, SOL / 2n, [5n * (SOL / 2n), SOL], VOUCHER)]),
  txOf("e", 13, [resolved(C1, 4n, 1), finalized(C1, 5n, SettleMode.Split)]),
  txOf("d", 14, [
    V.entrySettled(C1, 6n, B1, 3n * SOL, SettleMode.Split, 2n * TURBO),
    V.entrySettled(C1, 7n, B2, 0n, SettleMode.Split),
  ]),
];
const CLOSE = txOf("f", 20, [closed(C1, 8n)]);

async function store(txs = [...CYCLE, CLOSE]) {
  const s = openStore(":memory:");
  expect(await createIngest(scripted({ txs }).rpc, s, { readLive: noLive }).refresh()).toMatchObject({ gaps: [] });
  return s;
}

const get = async (s: ReturnType<typeof openStore>, key: string, query = "") => {
  const response = handle(s, new Request(`http://127.0.0.1:4241/api/v1/wins/${key}${query}`), { corsOrigin: "*" });
  return { status: response.status, text: await response.text() };
};

describe("the shared-win route", () => {
  test("a win answers its joins, what came back and the closed campaign, and never names the wallet", async () => {
    const { status, text } = await get(await store(), `${SIG("d")}.0.0`);
    expect(status).toBe(200);
    const body = JSON.parse(text);
    expect(body).toMatchObject({
      key: `${SIG("d")}.0.0`,
      put: { yes: String(5n * (SOL / 2n)), no: "0", turbo: String(TURBO), voucher: String(SOL / 2n) },
      back: { amount: String(3n * SOL), turbo: String(2n * TURBO) },
      settled_at: "1800000014",
    });
    expect(ClosedCampaignSchema.parse(body.campaign)).toMatchObject({ campaign: C1, opening: 1, outcome: "Yes" });
    expect(text.includes(B1)).toBe(false);
  });

  test("the loser settled in the same transaction, a campaign not closed yet and an unknown key are 404s", async () => {
    const s = await store();
    expect((await get(s, `${SIG("d")}.0.1`)).status).toBe(404);
    expect((await get(s, `${SIG("d")}.0.7`)).status).toBe(404);
    expect((await get(s, `${SIG("x")}.0.0`)).status).toBe(404);
    expect((await get(await store(CYCLE), `${SIG("d")}.0.0`)).status).toBe(404);
  });

  test("a bad key or any query parameter is a 400", async () => {
    const s = await store();
    for (const key of [SIG("d"), `${SIG("d")}.0`, `${SIG("d")}.a.0`, `0OIl.0.0`, `${SIG("d")}.0.0.0`])
      expect([key, (await get(s, key)).status]).toEqual([key, 400]);
    expect((await get(s, `${SIG("d")}.0.0`, "?opening=1")).status).toBe(400);
  });
});
