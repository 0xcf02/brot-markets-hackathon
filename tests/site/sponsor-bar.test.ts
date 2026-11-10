/**
 * Purpose: the prizes sponsors add show in the pot's bar as their own segment, apart from the opening's prize: the bar
 *          draws YES, NO, the opening's prize (striped) and the sponsors' prizes (their own colour), each its share of
 *          the whole; the card reads the sponsors' prizes from the read API, 0 from an API that does not send them.
 *          Filter: `bun test tests/ -t "sponsors' prizes in the bar"`.
 * Version: 0.1.0
 * Sprint:  the IslandDAO check-in campaign (2026-11-10)
 *
 * The component is imported by a computed path, so the tests' typecheck does not follow it into the site's TSX.
 */
import { beforeAll, describe, expect, test } from "bun:test";

import { toCard } from "../../app/features/campaigns/model";
import type { Campaign } from "../../app/lib/api-client";

const site = (path: string) => `${import.meta.dir}/../../app/${path}`;
let render: (props: Record<string, unknown>) => string;

beforeAll(async () => {
  const react = await import(site("node_modules/react/index.js"));
  const server = await import(site("node_modules/react-dom/server.node.js"));
  const { SplitBar } = await import(site("components/ui/split-bar.tsx"));
  render = (props) => server.renderToStaticMarkup(react.createElement(SplitBar, props));
});

const widths = (html: string) => [...html.matchAll(/width:\s*([\d.]+)%/g)].map((m) => Number(m[1]));

describe("the sponsors' prizes in the bar", () => {
  test("a fourth segment, its share of the whole, named to screen readers", () => {
    const html = render({ yes: 1, no: 0.5, prize: 0, sponsor: 8.5 });
    expect(widths(html)).toEqual([10, 5, 0, 85]);
    expect(html).toContain("sponsors 85%");
    expect(html).toContain("var(--sponsor-bar)");
  });

  test("without sponsors the bar is what it was", () => {
    const html = render({ yes: 3, no: 1, prize: 0 });
    expect(widths(html)).toEqual([75, 25, 0, 0]);
    expect(html).not.toContain("sponsors");
  });

  test("the card reads the sponsors' prizes, and 0 from an API without them", () => {
    const base: Campaign = {
      address: "FmDoXD1qx2ZfLr71WjrHHxFhLqDRkA6s24je1YfCj1Ho",
      id: "1",
      state: "open",
      kind: "CheckinMirror",
      status: "Open",
      outcome: "Unresolved",
      creator: "creator",
      creator_is_team: true,
      pool_yes: "1000000000",
      pool_no: "500000000",
      prize_lamports: "0",
      entries_close_at: "1799800000",
      deadline_at: "1799900000",
      review_ends_at: null,
      resolved_at: "0",
      target: "60",
      metric_account: "CUA6UU2zbM9ZZeWyF1nR2uMpG6zEPM4XJ3epsvgQKwWB",
      feed_id: "0".repeat(64),
      direction: "Above",
      price_exponent: 0,
      opens_at: "1799000000",
      entries_count: 2,
      fee_bps: 1000,
      one_sided_fee_bps: 100,
      creator_share_bps: 100,
    };
    const now = 1_799_000_100n;
    expect(toCard({ ...base, sponsors: { prize_lamports: "9853600000" } }, now).sponsorLamports).toBe(9_853_600_000n);
    expect(toCard(base, now).sponsorLamports).toBe(0n);
  });
});
