/**
 * Purpose: the home page's "Filter by kind" chips (app/features/campaigns/campaign-list.tsx, `kindChips`), rendered with
 *          the site's React on the server: a chip only for a kind with a campaign in the list (the chosen one stays), so
 *          an empty list draws "All kinds" alone, and a kind no campaign has, such as the Clock or a stake share while
 *          their switches are off, is never named on the home page (Sprint 46's fix round, red team H1, coordinator M1).
 *          Needs no binary, no network. Filter: `bun test tests/ -t "the home page's kind chips"`.
 * Version: 0.1.0
 * Sprint:  46 (lane qw's fix round)
 *
 * The components are imported by a computed path, so the tests' typecheck does not follow them into the site's TSX.
 */
import { beforeAll, describe, expect, test } from "bun:test";

import { KIND_NAME } from "../../app/features/campaigns/readings";

const site = (path: string) => `${import.meta.dir}/../../app/${path}`;
let html: string;
let labels: string[];
let kindChips: (cards: { kind: string }[], chosen: string) => [string, string][];

beforeAll(async () => {
  const react = await import(site("node_modules/react/index.js"));
  const server = await import(site("node_modules/react-dom/server.node.js"));
  const list = await import(site("features/campaigns/campaign-list.tsx"));
  const { KINDS } = await import(site("features/campaigns/card-parts.tsx"));
  kindChips = list.kindChips;
  labels = Object.values(KIND_NAME).map((name) => KINDS[name].label);
  const props = { cards: [], now: 0n, readings: new Map(), saved: new Set(), onToggle: () => {} };
  html = server.renderToStaticMarkup(react.createElement(list.CampaignList, props));
});

describe("the home page's kind chips", () => {
  test("an empty list: the kind row holds All kinds alone, no Clock, no Stake share", () => {
    const start = html.indexOf('aria-label="Filter by kind"');
    const row = html.slice(start, html.indexOf("</div>", start));
    expect(row.match(/<button/g)?.length).toBe(1);
    expect(labels.length).toBeGreaterThan(9);
    for (const label of labels) expect([label, row.includes(label)]).toEqual([label, false]);
    expect([row.includes("Clock"), row.includes("Stake share")]).toEqual([false, false]);
  });

  test("a chip for each kind the list has, and the chosen one; none for a kind it lacks", () => {
    const names = (cards: { kind: string }[], chosen = "all") => kindChips(cards, chosen).map(([api]) => api);
    expect(names([])).toEqual([]);
    expect(names([{ kind: "PriceTouch" }, { kind: "SupplyAtMost" }, { kind: "PriceTouch" }])).toEqual([
      "PriceTouch",
      "SupplyAtMost",
    ]);
    expect(names([{ kind: "PriceTouch" }], "ClockAtLeast")).toEqual(["PriceTouch", "ClockAtLeast"]);
    expect(names([{ kind: "StakeShareAtLeast" }])).toEqual(["StakeShareAtLeast"]);
    expect(names([{ kind: "PriceTouch" }])).not.toContain("ClockAtLeast");
  });
});
