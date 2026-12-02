/**
 * Purpose: a house opening of kind 9 to 18 is a house demonstration (QUESTION-FORMATS-SPEC sections 5.3 and 7.9; Sprint 54, lane qs): since Sprint 53 the
 *          program refuses the house, the team, the admin and the campaign's own opener at every join of one, with or without an operator key, so the indexer
 *          reads it from the opening's own `origin` and no Cake: `isDemoKind` names exactly ten kinds (9 to 18), `houseDemoOf` is true for a House opening of
 *          one, false for a paid one and `null` when the origin was not read, kind 19 keeps its Cake's flag and kinds below 9 are never one; the list items'
 *          `house_demo` (closed, openings and a wallet's rows carry the origin), the metric views (a house demonstration is out of the KPIs, a paid opening of
 *          the same kind is in), the Crumbs (none for a demonstration), the ranking's events (`withoutHouseDemos`) and the shared win follow. No cluster.
 * Version: 0.1.0
 * Sprint:  54 (lane qs)
 */
import { describe, expect, test } from "bun:test";
import { Origin, QUESTION_CONSTANTS, ReaderKind, SettleMode, type DecodedEvent, type RpcTransaction } from "@brot/sdk/read";

import { cakeItemFields } from "../src/api/cake-names";
import { houseDemoOf, isHouseDemoOpening } from "../src/cakes";
import { withoutHouseDemos } from "../src/cake-events";
import { openStore } from "../src/db/store";
import { DEMO_KIND_NAMES, demoByOrigin, isDemoKind, isDemoKindNumber } from "../src/demo-kinds";
import { createIngest } from "../src/ingest";
import { refreshMetricViews } from "../src/metric-views";
import { computeKpis } from "../src/kpis";
import { ADDR, closed, noLive, opened, resolved, scripted, SOL, txOf } from "./fake-chain";
import * as V from "./fake-chain-v5";

let n = 0;
const ev = (name: string, data: Record<string, unknown>) =>
  ({ name, data, key: { signature: `s${n++}`, ixIndex: 0, innerIndex: -1 }, slot: BigInt(n), blockTime: null }) as unknown as DecodedEvent;

const [HOUSE11, PAID11, HOUSE13, HOUSE0, HOUSE9] = [ADDR(2), ADDR(4), ADDR(5), ADDR(6), ADDR(7)];

async function file() {
  const store = openStore(":memory:");
  const txs = [
    txOf("a", 10, [opened(HOUSE11, { kind: ReaderKind.DammV2FeesAtLeast, origin: Origin.House })]),
    txOf("b", 11, [opened(PAID11, { kind: ReaderKind.DammV2FeesAtLeast, origin: Origin.Paid })]),
    txOf("c", 12, [opened(HOUSE13, { kind: ReaderKind.ClmmFeesAtLeast, origin: Origin.House })]),
    txOf("d", 13, [opened(HOUSE0, { kind: ReaderKind.PriceTouch, origin: Origin.House })]),
    txOf("e", 14, [opened(HOUSE9, { kind: ReaderKind.ClockAtLeast, origin: Origin.House })]),
  ];
  await createIngest(scripted({ txs }).rpc, store, { readLive: noLive }).refresh();
  return store;
}

describe("kinds 9 to 18 by name and origin", () => {
  test("exactly the ten kinds 9 to 18 are the range; 8 and 19 are not; a name the SDK lacks is none", () => {
    expect([...DEMO_KIND_NAMES].sort()).toEqual(
      ["ClockAtLeast", "StakeShareAtLeast", "DammV2FeesAtLeast", "AmmLockedLpAtLeast", "ClmmFeesAtLeast", "DbcGraduatedWithin", "PepperGraduated", "KaminoReserveFeesAtLeast", "KaminoVaultFeesAtLeast", "HubBurnedAtLeast"].sort(),
    );
    expect(DEMO_KIND_NAMES.length).toBe(10);
    // the range is the SDK's constants (the program's `demo_operators.rs`), and they are the enum's kinds 9 and 18
    expect([QUESTION_CONSTANTS.HOUSE_DEMO_FIRST_KIND, QUESTION_CONSTANTS.HOUSE_DEMO_LAST_KIND]).toEqual([ReaderKind.ClockAtLeast, ReaderKind.HubBurnedAtLeast]);
    expect(isDemoKindNumber(8)).toBe(false);
    expect(isDemoKindNumber(9)).toBe(true);
    expect(isDemoKindNumber(18)).toBe(true);
    expect(isDemoKindNumber(19)).toBe(false);
    for (const name of ["PriceAtClose", "CakeAnswer", "PoolPriceAverage", "Nope", ""]) expect(isDemoKind(name)).toBe(false);
    expect([demoByOrigin("House"), demoByOrigin("Paid"), demoByOrigin("Credit"), demoByOrigin(null), demoByOrigin(undefined)]).toEqual([true, false, false, null, null]);
  });

  test("houseDemoOf: a House opening of a demonstration kind is one, a paid one is not, unread is maybe, kind 19 keeps its Cake and kind 0 is never one", async () => {
    const store = await file();
    const of = (kind: string, origin?: string | null) => houseDemoOf(store, kind, ADDR(9), null, ADDR(2), origin);
    expect([of("DammV2FeesAtLeast", "House"), of("DammV2FeesAtLeast", "Paid"), of("DammV2FeesAtLeast"), of("ClockAtLeast", "House")]).toEqual([true, false, null, true]);
    expect([of("PriceTouch", "House"), of("StakePoolTvlAtLeast", "House"), of("PriceAtClose", "House")]).toEqual([false, false, false]);
    expect(of("CakeAnswer", "House")).toBeNull(); // no CakeCreated in the file: the indexer cannot tell, as before
  });

  test("a stored opening: House of kind 11, 13 and 9 are demonstrations; Paid of kind 11 and House of kind 0 are not", async () => {
    const store = await file();
    expect([HOUSE11, PAID11, HOUSE13, HOUSE0, HOUSE9].map((a) => isHouseDemoOpening(store, a, 1))).toEqual([true, false, true, false, true]);
  });

  test("the list items' house_demo: the origin decides for kinds 9 to 18, `null` when a list did not carry it, no cake", async () => {
    const store = await file();
    const item = (address: string, kind: string, origin?: string) => cakeItemFields(store, { address, opening: 1, kind, metric_account: ADDR(9), origin });
    expect([item(HOUSE11, "DammV2FeesAtLeast", "House"), item(PAID11, "DammV2FeesAtLeast", "Paid"), item(HOUSE11, "DammV2FeesAtLeast")]).toEqual([
      { house_demo: true, cake: null },
      { house_demo: false, cake: null },
      { house_demo: null, cake: null },
    ]);
    expect(item(HOUSE0, "PriceTouch", "House")).toEqual({ house_demo: false, cake: null });
  });

  test("the metric views leave a house demonstration of kind 9 to 18 out, and keep a paid one and a house kind 0", async () => {
    const store = await file();
    expect(refreshMetricViews(store)).toBe(3);
    const left = (store.db.query("SELECT address FROM temp.metric_campaigns").all() as { address: string }[]).map((r) => r.address).sort();
    expect(left).toEqual([PAID11, HOUSE0].sort());
  });

  test("the ranking's events: every event of a house demonstration but its CampaignOpened is dropped, a paid opening of the same kind keeps all", () => {
    const [h, p] = [HOUSE11, PAID11];
    const events = [
      ev("CampaignOpened", { campaign: h, kind: ReaderKind.DammV2FeesAtLeast, origin: Origin.House }),
      ev("CampaignOpened", { campaign: p, kind: ReaderKind.DammV2FeesAtLeast, origin: Origin.Paid }),
      ev("EntryAdded", { campaign: h, seq: 1n, baker: ADDR(8) }),
      ev("EntryAdded", { campaign: p, seq: 1n, baker: ADDR(8) }),
    ];
    const kept = withoutHouseDemos(events).map((e) => [e.name, (e.data as { campaign: string }).campaign]);
    expect(kept).toEqual([["CampaignOpened", h], ["CampaignOpened", p], ["EntryAdded", p]]);
  });
});

/** A whole life of a kind 11 opening (two joins, a YES, the snapshot, the payments, the close): `origin` is the only difference between two of them. */
function played(letters: string, campaign: string, origin: number, slot: number): RpcTransaction[] {
  const none = { winning: 0n, losing: 0n, fee: 0n, distributable: 0n };
  const [A, B] = [ADDR(8), ADDR(9)];
  return [
    txOf(letters[0]!, slot, [opened(campaign, { kind: ReaderKind.DammV2FeesAtLeast, origin })]),
    txOf(letters[1]!, slot + 1, [
      V.join(campaign, 1n, A, 0, 2n * SOL, [2n * SOL, 0n], { usd: 2_000_000n }),
      V.join(campaign, 2n, B, 1, SOL, [2n * SOL, SOL], { usd: 1_000_000n }),
    ]),
    txOf(letters[2]!, slot + 2, [resolved(campaign, 3n, 1, ReaderKind.DammV2FeesAtLeast)]),
    txOf(letters[3]!, slot + 3, [V.finalizedV5(campaign, 4n, SettleMode.Split, none)]),
    txOf(letters[4]!, slot + 4, [
      V.entrySettled(campaign, 5n, A, 3n * SOL - SOL / 10n, SettleMode.Split),
      V.entrySettled(campaign, 6n, B, 0n, SettleMode.Split),
    ]),
    txOf(letters[5]!, slot + 5, [closed(campaign, 7n)]),
  ];
}

describe("a house demonstration of kind 11 leaves every metric and earns no Crumbs (section 7.9, rule 6)", () => {
  test("the KPIs equal a file that never held it; a paid opening of the same kind keeps its entries and its Crumbs", async () => {
    const [demo, paid] = [ADDR(3), ADDR(4)];
    const run = async (txs: RpcTransaction[]) => {
      const store = openStore(":memory:");
      await createIngest(scripted({ txs }).rpc, store, { readLive: noLive }).refresh();
      return store;
    };
    const both = await run([...played("abcdef", demo, Origin.House, 10), ...played("ghijkl", paid, Origin.Paid, 20)]);
    const paidOnly = await run(played("ghijkl", paid, Origin.Paid, 20));
    expect(refreshMetricViews(both)).toBe(1);
    expect(computeKpis(both, [], 1_900_000_000)).toEqual(computeKpis(paidOnly, [], 1_900_000_000));
    const crumbs = (store: typeof both, at: string) => (store.db.query("SELECT COUNT(*) AS n FROM crumbs_inputs WHERE campaign = ?").get(at) as { n: number }).n;
    expect([crumbs(both, demo), crumbs(both, paid) > 0, crumbs(both, paid) === crumbs(paidOnly, paid)]).toEqual([0, true, true]);
  });
});
