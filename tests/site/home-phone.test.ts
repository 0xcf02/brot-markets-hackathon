/**
 * Purpose: the home page's "Open now" slide on a phone (2026-11-14, the founder's design "Market Mobile"), rendered with
 *          the site's React on the server: "Open now", the kind and the asset over the sentence, the arrows only with
 *          more than one slide, the read card (the tabs in its head until measured; the chart's place on a price
 *          campaign; the creator notice on the other kinds), each side's share and amount, YES and NO holding the
 *          estimate and opening the campaign with that side, then the pot with its bakers and the entries'
 *          countdown, and no latest entries nor facts. Filter: `bun test tests/ -t "phone slide"`.
 * Version: 0.1.0
 * Sprint:  outside the roadmap, 2026-11-14
 *
 * The components are imported by a computed path, so the tests' typecheck does not follow them into the site's TSX.
 */
import { beforeAll, describe, expect, test } from "bun:test";

import { toCard } from "../../app/features/campaigns/model";
import { PANEL } from "../../app/features/entry/copy";
import { perOne } from "../../app/features/entry/estimate";
import type { Campaign } from "../../app/lib/api-client";

const site = (path: string) => `${import.meta.dir}/../../app/${path}`;
let render: (props: Record<string, unknown>) => string;

beforeAll(async () => {
  const react = await import(site("node_modules/react/index.js"));
  const server = await import(site("node_modules/react-dom/server.node.js"));
  const { HomePhone } = await import(site("features/home/home-phone.tsx"));
  render = (props) => server.renderToStaticMarkup(react.createElement(HomePhone, props));
});

const NOW = 1_800_000_000n;
const SOL = 1_000_000_000n;

/** An open BTC/USD campaign as the read API lists it, with 1.6 SOL on YES and 1 SOL on NO from two bakers. */
const listed = (over: Partial<Campaign> = {}): Campaign => ({
  ...{ address: "FmDoXD1qx2ZfLr71WjrHHxFhLqDRkA6s24je1YfCj1Ho", id: "7", state: "open", kind: "PriceTouch" },
  ...{ status: "Open", outcome: "Unresolved", creator: "creator", creator_is_team: true },
  ...{ pool_yes: String((16n * SOL) / 10n), pool_no: String(SOL), prize_lamports: "0", entries_count: 2 },
  ...{ entries_close_at: "1800500000", deadline_at: "1800900000", review_ends_at: null, resolved_at: "0" },
  ...{ target: "8366041574000", metric_account: "APgzQGGdv2qCgBkX6aHVkrGePtBVDDg68GiqaM7rmtf5", direction: "Above" },
  ...{ feed_id: "e62df6c8b4a85fe1a67db44dc12de5db330f7ac66b72dc658afedf0f4a415b43", price_exponent: -8 },
  ...{ opens_at: "1799000000", fee_bps: 1000, one_sided_fee_bps: 100, creator_share_bps: 100 },
  ...over,
});
const slide = (over: Partial<Campaign> = {}, total = 3) =>
  render({
    card: toCard(listed(over), NOW),
    index: 0,
    total,
    active: false,
    now: NOW,
    reading: null,
    onGo: () => undefined,
  });

describe("phone slide", () => {
  test("a price campaign: the head, the read card with its tabs, the sides with their estimates, the two tiles", () => {
    const card = toCard(listed(), NOW);
    const html = slide();
    expect(html).toContain(
      '<span class="hp-cap"><i aria-hidden="true"></i><span>Open now · Price · BTC/USD</span></span>',
    );
    expect(html).toContain(`<a class="hp-q" href="/c/7">${card.title}</a>`);
    expect(html.match(/aria-label="(Previous|Next) campaign"/g)).toEqual([
      'aria-label="Previous campaign"',
      'aria-label="Next campaign"',
    ]);
    // The tabs sit in the read card's head until the phone measures them, and the chart's place waits for the line.
    expect(html).toMatch(/<div class="hp-read-head">.*class="hl-ranges".*<\/div><p class="home-ifnow">/);
    expect(html).toContain('<div class="pc skel" aria-hidden="true"></div>');
    expect(html).toContain('<b class="num">62%</b><small>YES · 1.6 SOL</small>');
    expect(html).toContain('<small>1 SOL · NO</small><b class="num">38%</b>');
    const sides = [...html.matchAll(/<a class="hp-side (yes|no)" href="([^"]+)">(.*?)<\/a>/g)];
    expect(sides.map((s) => s[2])).toEqual(["/c/7?side=yes", "/c/7?side=no"]);
    expect(sides.map((s) => s[3])).toEqual([
      `<b>YES</b><small>${PANEL.perOne(perOne(card.estYesBps!))}</small>`,
      `<b>NO</b><small>${PANEL.perOne(perOne(card.estNoBps!))}</small>`,
    ]);
    expect(html).toContain('<small>In the pot · 2 bakers</small><b class="num accent">2.6 SOL</b>');
    expect(html).toContain('<small>Entries close in</small><b class="num">5d 18h 53m 20s</b>');
    // The head and the rest are the slide's two rows, lent by the track so every head is as tall as the tallest.
    expect(html).toMatch(
      /^<article [^>]*><div class="hp-head">.*?<\/div><div class="hp-body"><div class="hp-read.*<\/div><\/article>$/,
    );
    // Ronaldo: no latest entries on the phone, and no facts table either.
    for (const absent of ["hl-entries", "Latest entries", "hl-facts", "Opened by"]) expect(html).not.toContain(absent);
  });

  test("one slide has no arrows; an empty pot says so; another kind reads without a chart, with its notice", () => {
    const alone = slide({ pool_yes: "0", pool_no: "0", entries_count: 0 }, 1);
    expect(alone).not.toContain("hp-arrows");
    expect(alone).toContain('<p class="hp-none">No entries yet</p>');
    expect(alone).toContain("<small>In the pot · 0 bakers</small>");
    const stake = slide({ kind: "StakePoolTvlAtLeast" });
    expect(stake).toContain('<div class="hp-read">');
    expect(stake).not.toContain("hl-ranges");
    expect(stake).not.toContain('class="pc');
    expect(stake).toContain('<p class="home-creator">');
  });
});
