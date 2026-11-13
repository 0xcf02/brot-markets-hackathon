/**
 * Purpose: the indexer's closed-campaigns route (2026-11-12), on the indexer's own fake chain and no cluster: a campaign
 *          whose account `close_campaign` deleted is listed with what its card and page need (its sentence's terms, the
 *          target's price exponent from its `CampaignOpened`, the result, the pot, how many bakers entered, what was
 *          paid in all and to bakers, its dates), newest close first, paged, and every answer is checked against
 *          `ClosedCampaignsSchema`. A live opening is never listed; an address reused after a close has one item per
 *          opening, each with its own numbers; a bad or unknown parameter is a 400. Each item names its settle mode
 *          (2026-11-13), so a refund is never shown as a payout.
 * Version: 0.0.2
 * Sprint:  08 (indexer, API, relay and points), the closed campaigns' history
 */
import { describe, expect, test } from "bun:test";
import { SettleMode } from "@brot/sdk/read";
import { ClosedCampaignsSchema } from "@brot/sdk/schemas";

import { handle } from "../src/api/routes";
import { openStore } from "../src/db/store";
import { createIngest } from "../src/ingest";
import { ADDR, closed, entry, finalized, noLive, opened, resolved, scripted, SOL, txOf } from "./fake-chain";
import * as V from "./fake-chain-v5";

const [C1, C2, C3, B1, B2, B3] = [ADDR(2), ADDR(4), ADDR(5), ADDR(6), ADDR(7), ADDR(8)];
const BLOCK = (slot: number) => String(1_800_000_000 + slot);
// The target's exponent (-6) differs from the opening price's (-8): the route must give the first.
const TERMS = { priceExponent: -6, openingPriceExponent: -8 };

/** C1 opening 1: two bakers, YES wins, paid, closed at slot 20. C2: voided, refunded, closed at slot 30. */
const FIRST = [
  txOf("a", 10, [opened(C1, TERMS), entry(C1, 1n, B1, 0, 2n * SOL, [2n * SOL, 0n])]),
  txOf("b", 11, [entry(C1, 2n, B2, 1, SOL, [2n * SOL, SOL])]),
  txOf("c", 12, [resolved(C1, 3n, 1), finalized(C1, 4n, SettleMode.Split)]),
  txOf("d", 13, [V.entrySettled(C1, 5n, B1, 3n * SOL + SOL / 2n, SettleMode.Split)]),
  txOf("e", 14, [V.entrySettled(C1, 6n, B2, 0n, SettleMode.Split), V.feeCollected(C1, 7n, SOL / 10n, 0n, 0n)]),
  txOf("f", 20, [closed(C1, 8n)]),
  txOf("g", 21, [V.openedV5(C2, { id: 9n, ...TERMS }), entry(C2, 1n, B3, 0, SOL, [SOL, 0n])]),
  txOf("h", 22, [resolved(C2, 2n, 3), finalized(C2, 3n, SettleMode.Refund)]),
  txOf("i", 23, [V.entrySettled(C2, 4n, B3, SOL, SettleMode.Refund), V.feeCollected(C2, 5n, 0n, 0n, 0n)]),
  txOf("j", 30, [closed(C2, 6n)]),
  // C1's address carries a second campaign (same id); C3 was never closed.
  txOf("k", 31, [opened(C1, { ...TERMS, opensAt: 1_800_100_000n }), entry(C1, 1n, B3, 0, SOL, [SOL, 0n])]),
  txOf("l", 32, [opened(C3, { id: 11n })]),
];

async function store(txs = FIRST) {
  const s = openStore(":memory:");
  expect(await createIngest(scripted({ txs }).rpc, s, { readLive: noLive }).refresh()).toMatchObject({ gaps: [] });
  return s;
}

const get = async (s: ReturnType<typeof openStore>, query = "") => {
  const response = handle(s, new Request(`http://127.0.0.1:4241/api/v1/closed-campaigns${query}`), { corsOrigin: "*" });
  return { status: response.status, body: await response.json() };
};

describe("the closed campaigns' route", () => {
  test("lists the closed openings, newest close first, with the freshness and the schema's shape", async () => {
    const { status, body } = await get(await store());
    expect(status).toBe(200);
    const page = ClosedCampaignsSchema.parse(body);
    expect(page).toMatchObject({ total: 2, offset: 0, limit: 100, chain_time: BLOCK(32) });
    expect(page.items.map((i) => [i.campaign, i.opening, i.state, i.settle_mode])).toEqual([
      [C2, 1, "void", "Refund"],
      [C1, 1, "paid", "Split"],
    ]);
  });

  test("a paid campaign gives its terms, the target's exponent, the result, the pot, the bakers, the payouts and dates", async () => {
    const [, paid] = ClosedCampaignsSchema.parse((await get(await store())).body).items;
    expect(paid).toMatchObject({
      ...{ id: "7", kind: "PriceTouch", direction: "Above", target: "100", price_exponent: -6, currency: "Sol" },
      ...{ outcome: "Yes", void_reason: null, cancelled: false, pool_yes: String(2n * SOL), pool_no: String(SOL) },
      ...{ entries_count: 2, paid_total: String(3n * SOL + SOL / 2n), paid_bakers: String(3n * SOL + SOL / 2n) },
      ...{ prize_lamports: "4500000000", fee_bps: 1_000, one_sided_fee_bps: 100, creator_share_bps: 100 },
      ...{ opens_at: "1800000000", entries_close_at: "1800500000", deadline_at: "1800600000" },
      ...{ closed_at: BLOCK(20), closed_slot: "20" },
    });
  });

  test("a void gives its outcome and the refund it paid; a live opening is never listed", async () => {
    const page = ClosedCampaignsSchema.parse((await get(await store())).body);
    expect(page.items[0]).toMatchObject({ outcome: "Void", paid_total: String(SOL), entries_count: 1, id: "9" });
    expect(page.items.some((i) => i.campaign === C3)).toBe(false);
  });

  test("an address reused after its close is one item per opening, each with its own numbers", async () => {
    const s = await store([
      ...FIRST,
      txOf("m", 40, [resolved(C1, 2n, 2), finalized(C1, 3n, SettleMode.OneSided)]),
      txOf("n", 41, [V.entrySettled(C1, 4n, B3, 7n, SettleMode.OneSided), closed(C1, 5n)]),
    ]);
    const { body } = await get(s, `?campaign=${C1}`);
    const items = ClosedCampaignsSchema.parse(body).items;
    expect(items.map((i) => [i.opening, i.outcome, i.settle_mode, i.paid_total, i.opens_at])).toEqual([
      [2, "No", "OneSided", "7", "1800100000"],
      [1, "Yes", "Split", String(3n * SOL + SOL / 2n), "1800000000"],
    ]);
    const one = ClosedCampaignsSchema.parse((await get(s, `?campaign=${C1}&opening=1`)).body);
    expect([one.total, one.items.map((i) => i.opening)]).toEqual([1, [1]]);
    expect(ClosedCampaignsSchema.parse((await get(s, `?campaign=${C1}&opening=3`)).body).items).toEqual([]);
  });

  test("it is paged by limit and offset", async () => {
    const s = await store();
    const first = ClosedCampaignsSchema.parse((await get(s, "?limit=1")).body);
    const second = ClosedCampaignsSchema.parse((await get(s, "?limit=1&offset=1")).body);
    expect([first.total, first.items.map((i) => i.campaign), second.items.map((i) => i.campaign)]).toEqual([
      2,
      [C2],
      [C1],
    ]);
    expect(ClosedCampaignsSchema.parse((await get(s, "?limit=1&offset=2")).body).items).toEqual([]);
  });

  test("an unknown or bad parameter is a 400, never a silent default", async () => {
    const s = await store();
    for (const query of ["?state=paid", "?limit=0", "?limit=101", "?offset=-1", "?campaign=nope", `?opening=1`]) {
      const { status, body } = await get(s, query);
      expect([query, status, typeof body.error.code]).toEqual([query, 400, "string"]);
    }
  });

  test("an empty file answers an empty page", async () => {
    const page = ClosedCampaignsSchema.parse((await get(openStore(":memory:"))).body);
    expect(page).toMatchObject({ total: 0, items: [], as_of_slot: "0", chain_time: null });
  });
});
