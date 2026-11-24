/**
 * Purpose: the campaign page's re-check result (app/features/campaign-page/recheck-panel.tsx, `RecheckResult`), rendered
 *          with the site's React on the server: a kind 9 or 10 void never shows its `observed` as a recorded value (it
 *          is no value the program recorded), and kind 10's values read as a percent, kind 9's as slots or an epoch, the
 *          other kinds as before (Sprint 46's fix round, coordinator M3, red team M4). Needs no binary, no network.
 *          Filter: `bun test tests/ -t "the re-check result"`.
 * Version: 0.1.0
 * Sprint:  46 (lane qw's fix round)
 *
 * The component is imported by a computed path, as tests/site/states-render.test.ts does.
 */
import { beforeAll, describe, expect, test } from "bun:test";
import { address } from "@solana/kit";

import { Outcome, ReaderKind, type Recheck } from "@brot/sdk/read";

import { RECHECK } from "../../app/features/campaign-page/copy";
import { valueWithUnit } from "../../app/features/campaign-page/format";

const site = (path: string) => `${import.meta.dir}/../../app/${path}`;
let RecheckResult: unknown;
let render: (props: Record<string, unknown>) => string;

beforeAll(async () => {
  const react = await import(site("node_modules/react/index.js"));
  const server = await import(site("node_modules/react-dom/server.node.js"));
  RecheckResult = (await import(site("features/campaign-page/recheck-panel.tsx"))).RecheckResult;
  render = (props) => server.renderToStaticMarkup(react.createElement(RecheckResult, props));
});

const text = (html: string) => html.replace(/<[^>]+>/g, "").replace(/&#x27;/g, "'");

const done = (kind: ReaderKind, outcome: Outcome, recorded: bigint, reread: bigint | null): Recheck => ({
  campaign: address("11111111111111111111111111111111"),
  kind,
  outcome,
  account: "SysvarC1ock11111111111111111111111111111111",
  field: "slot",
  recorded,
  reread,
  matches: reread === null ? null : reread === recorded,
  consistent: reread === null ? null : true,
  note: "voided (MissedWindow): nothing was read to record a value",
  asOf: { slot: 1n, unixTimestamp: 1n } as Recheck["asOf"],
});

const shown = (kind: string, result: Recheck, outcome: Outcome) =>
  text(render({ result, onRun: () => {}, kind, outcome }));

describe("the re-check result", () => {
  test("a kind 9 or 10 void shows no recorded value, only the verdict; a price void keeps its line", () => {
    for (const [kind, reader] of [
      ["clock", ReaderKind.ClockAtLeast],
      ["stake-share", ReaderKind.StakeShareAtLeast],
    ] as const) {
      const page = shown(kind, done(reader, Outcome.Void, 523_000_000n, null), Outcome.Void);
      expect([kind, page.includes(RECHECK.recorded), page.includes("523,000,000")]).toEqual([kind, false, false]);
      expect(page).toContain(RECHECK.cannot("voided (MissedWindow): nothing was read to record a value"));
    }
    const price = shown("price", done(ReaderKind.PriceTouch, Outcome.Void, 7n, 8n), Outcome.Void);
    expect(price).toContain(`${RECHECK.recorded}: 7`);
  });

  test("kind 10 in percent, kind 9 in its units, a burn grouped as before", () => {
    const share = shown("stake-share", done(ReaderKind.StakeShareAtLeast, Outcome.Yes, 312n, 312n), Outcome.Yes);
    expect(share).toContain(`${RECHECK.recorded}: ${valueWithUnit("stake-share", 312n, 0)}`);
    expect(valueWithUnit("stake-share", 312n, 0)).toContain("%");
    expect(share).not.toContain(`${RECHECK.recorded}: 312 `);
    const clock = shown("clock", done(ReaderKind.ClockAtLeast, Outcome.Yes, 530_000_000n, 530_000_100n), Outcome.Yes);
    expect(clock).toContain(`${RECHECK.recorded}: ${valueWithUnit("clock", 530_000_000n, 0)}`);
    const burn = shown("burn", done(ReaderKind.SupplyAtMost, Outcome.No, 1_234_567n, 1_234_567n), Outcome.No);
    expect(burn).toContain(`${RECHECK.recorded}: 1,234,567`);
  });
});
