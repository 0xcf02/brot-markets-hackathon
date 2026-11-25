/**
 * Purpose: kind 19 is never named YES or NO, on every surface the red team and the coordinator listed (Sprint 47's fix
 *          round, item 1), each rendered with the site's React on the server or drawn as the image it makes: the live
 *          page's activity list and chance chart, the side buttons ("Join <answer>", section 14), the proof panel (the
 *          Cake's answer, never `observed` or a target: item 2), the closed page, the Victory Screen and its drawn card
 *          and post, a My entries row and a My wins card, the home carousel (wide and phone) with its proof box, the
 *          home's "Answered recently", and the sponsor's share card. Also the records panel's headline (item 9) and a
 *          closed demonstration's win (item 10). Needs no binary. Filter: `bun test tests/ -t "kind 19's surfaces"`.
 * Version: 0.1.0
 * Sprint:  47 (lane qw, the fix round)
 */
import { beforeAll, describe, expect, test } from "bun:test";

import { Outcome } from "@brot/sdk/read";

import { CAKE_COPY } from "../../app/features/cake/copy";
import { ISLAND_SECOND } from "../../app/features/campaigns/closed-fixtures";
import { closedCard } from "../../app/features/campaigns/closed";
import { toCard } from "../../app/features/campaigns/model";
import type { Reading } from "../../app/features/campaigns/readings";
import { closedFacts } from "../../app/features/campaign-page/closed-view";
import { CREATOR_NOTICE } from "../../app/features/campaign-page/copy";
import { shareCardSvg } from "../../app/features/campaign-page/share-card";
import type { Row } from "../../app/features/my-entries/model";
import { NOTHING } from "../../app/features/my-entries/received";
import { winsOf } from "../../app/features/my-wins/model";
import { cardLayout } from "../../app/features/victory/card-layout";
import { postText } from "../../app/features/victory/copy";
import { closedWinCampaignOf, winView } from "../../app/features/victory/present";
import type { Campaign } from "../../app/lib/api-client";

const site = (path: string) => `${import.meta.dir}/../../app/${path}`;
let render: (component: unknown, props: Record<string, unknown>) => string;
let named: (component: unknown, props: Record<string, unknown>) => string;
const C: Record<string, unknown> = {};

const SOL = 1_000_000_000n;
const NOW = 1_800_000_000n;
const NAMES = { yes: "SOL", no: "ETH" };
const BARRED = /\b(YES|NO)\b/;
const text = (html: string) =>
  html
    .replace(/<[^>]+>/g, " ")
    .replace(/&#x27;/g, "'")
    .replace(/\s+/g, " ");
/** Every visible word of `html`, and every attribute (an image's alt, a link's label). */
const shown = (html: string) => `${text(html)} ${[...html.matchAll(/="([^"]*)"/g)].map((m) => m[1]).join(" ")}`;
const clean = (where: string, said: string) => expect([where, said.match(BARRED)?.[0] ?? null]).toEqual([where, null]);

beforeAll(async () => {
  const react = await import(site("node_modules/react/index.js"));
  const server = await import(site("node_modules/react-dom/server.node.js"));
  render = (component, props) => server.renderToStaticMarkup(react.createElement(component, props));
  const { AnswerNamesProvider } = await import(site("features/cake/answer-names.tsx"));
  named = (component, props) =>
    render(AnswerNamesProvider, { value: NAMES, children: react.createElement(component, props) });
  for (const [file, name] of [
    ["campaign-page/activity-panel.tsx", "ActivityItems"],
    ["campaign-page/proof-panel.tsx", "ProofPanel"],
    ["campaign-page/closed-page.tsx", "ClosedCampaignPage"],
    ["entry/side-picker.tsx", "SidePicker"],
    ["my-entries/entry-row.tsx", "EntryRow"],
    ["my-wins/win-card.tsx", "WinCard"],
    ["home/home-slide.tsx", "HomeSlide"],
    ["home/home-phone.tsx", "HomePhone"],
    ["home/home-proof.tsx", "HomeProof"],
    ["home/home-side.tsx", "HomeSide"],
  ])
    C[name] = (await import(site(`features/${file}`)))[name];
});

/** A kind 19 campaign as the read API lists it: 1.6 SOL on its first answer and 1 SOL on its second. */
const listed = (over: Partial<Campaign> = {}): Campaign => ({
  ...{ address: "FmDoXD1qx2ZfLr71WjrHHxFhLqDRkA6s24je1YfCj1Ho", id: "7", state: "open", kind: "CakeAnswer" },
  ...{ status: "Open", outcome: "Unresolved", creator: "creator", creator_is_team: false },
  ...{ pool_yes: String((16n * SOL) / 10n), pool_no: String(SOL), prize_lamports: "0", entries_count: 2 },
  ...{ entries_close_at: "1800500000", deadline_at: "1800900000", review_ends_at: null, resolved_at: "0" },
  ...{ target: "0", metric_account: "APgzQGGdv2qCgBkX6aHVkrGePtBVDDg68GiqaM7rmtf5", direction: "Above" },
  ...{ feed_id: "0".repeat(64), price_exponent: 0 },
  ...{ opens_at: "1799000000", fee_bps: 1000, one_sided_fee_bps: 100, creator_share_bps: 100 },
  ...over,
});
const reading: Reading = { value: 0n, exponent: 0, ifReadNow: null, cake: { answers: NAMES, sentence: "SOL or ETH" } };
const CAKE = { kind: "CakeAnswer" } as Row["sentence"];
const row = (over: Partial<Row> = {}): Row => ({
  ...{ campaign: "c19", id: "19", title: "Does SOL rise more than ETH, in %?", sentence: CAKE, state: "closedAccount" },
  ...{ sides: { yes: SOL, no: SOL / 2n }, payout: { kind: "none" }, opener: null, isCreator: false, pot: null },
  ...{ team: false, opening: null, clock: null, pending: false, at: 1n },
  received: { ...NOTHING, asBaker: 3n * SOL, entrySettled: true },
  ...over,
});

describe("kind 19's surfaces", () => {
  test("the live page: the activity list and its chart, the side buttons, the proof panel", () => {
    const item = { signature: "sig", slot: 1n, blockTime: null, seq: 0n, baker: "baker", amount: SOL };
    const items = [
      { ...item, side: "yes", poolYes: SOL, poolNo: 0n, flags: 0, turbo: 0n },
      { ...item, seq: 1n, side: "no", poolYes: SOL, poolNo: SOL, flags: 0, turbo: 0n },
    ];
    const activity = shown(named(C.ActivityItems, { items, flags: null, currency: 0 }));
    expect(activity).toContain("SOL chance after each entry");
    clean("activity", activity);
    const views = ["yes", "no"].map((side) => ({ side, chance: 50, estimateBps: null, first: false }));
    const buttons = text(named(C.SidePicker, { value: "yes", views, onChange: () => undefined }));
    expect(buttons).toContain("Join SOL");
    expect(buttons).toContain("Join ETH");
    clean("buttons", buttons);
    const campaign = { kind: 19, outcome: Outcome.Yes, observedValue: 1n, priceExponent: 0, resolvedAt: NOW };
    const data = {
      address: "FmDoXD1qx2ZfLr71WjrHHxFhLqDRkA6s24je1YfCj1Ho",
      campaign: { ...campaign, feedId: new Uint8Array(32), maxAge: 0, entriesCloseAt: NOW - 9n, deadlineAt: NOW - 5n },
      chain: { unixTimestamp: NOW + 100n, slot: 1n, epoch: 1n },
      view: { state: "InReview" },
      poolAsset: null,
      metric: null,
    };
    const proof = { kind: "cake", account: "x", value: null, target: 0n, comparator: "≥", ifReadNow: null };
    const panel = shown(named(C.ProofPanel, { data, proof: { ...proof, problem: null, price: null, curve: null } }));
    expect(panel).toContain(CAKE_COPY.answered("SOL"));
    expect(panel).not.toContain("≥ 0");
    clean("proof", panel);
  });

  test("the closed page, the Victory Screen, its drawn card and post; a closed demonstration shares no link", () => {
    const closed = {
      ...ISLAND_SECOND,
      kind: "CakeAnswer",
      origin: "Paid" as const,
      outcome: "Yes" as const,
      house_demo: false,
    };
    expect(closedFacts(closed).result).toBe(CAKE_COPY.neutral.yes);
    const page = shown(
      render(C.ClosedCampaignPage, { item: closed, all: [closed], idParam: closed.id, wallet: null, unlisted: null }),
    );
    expect(page).toContain(`14.1000 SOL on ${CAKE_COPY.neutral.yes}`);
    clean("closed page", page);
    const win = {
      ...{ put: { yes: SOL, no: 0n, turbo: 0n, voucher: 0n }, back: { amount: 3n * SOL, turbo: 0n }, settledAt: NOW },
      key: { signature: "5".repeat(88), ix: 0, inner: 1 },
    };
    const view = winView(
      closedWinCampaignOf(closed),
      win,
      "Does SOL rise more than ETH?",
      null,
      "brot.markets/c/7",
      true,
    );
    expect([view.outcomeWord, view.sides]).toEqual([CAKE_COPY.neutral.yes, CAKE_COPY.neutral.yes]);
    expect(view.shareKey).not.toBe(null);
    const ops = cardLayout(
      view.card,
      { question: true, amount: true, usd: false, entry: true },
      "wide",
      "dark",
      (s, n) => s.length * n * 0.5,
    );
    clean("drawn card", JSON.stringify(ops));
    clean(
      "post",
      postText(view.card, { question: true, amount: true, usd: false, entry: true }, "https://brot.markets/c/7"),
    );
    const demo = closedWinCampaignOf({ ...closed, origin: "House", house_demo: null });
    expect([demo.demo, winView(demo, win, "q", null, "l", true).shareKey]).toEqual([true, null]);
  });

  test("a My entries row and a My wins card", () => {
    const entry = shown(render(C.EntryRow, { row: row(), onChange: () => undefined }));
    expect(entry).toContain(CAKE_COPY.neutral.yes);
    clean("my entries", entry);
    const [win] = winsOf([row({ answer: "Yes" } as Partial<Row>)], new Map([["c19", false]]));
    const card = shown(render(C.WinCard, { win }));
    clean("my wins", card);
  });

  test("the home carousel, wide and phone, its proof box, and Answered recently", () => {
    const card = toCard(listed(), NOW);
    const props = { card, index: 0, total: 3, active: true, now: NOW, reading, onGo: () => undefined };
    for (const [where, component] of [
      ["wide slide", C.HomeSlide],
      ["phone slide", C.HomePhone],
      ["proof box", C.HomeProof],
    ] as const) {
      const said = shown(render(component, props));
      expect([where, said.includes("SOL")]).toEqual([where, true]);
      clean(where, said);
      // The fix round's item 10: the home slides' generic creator notice is not on kind 19.
      expect(said).not.toContain(CREATOR_NOTICE);
    }
    const ended = { ...ISLAND_SECOND, kind: "CakeAnswer", origin: "Paid" as const, outcome: "Yes" as const };
    const at = BigInt(ended.closed_at ?? 0) + 3_600n;
    const side = shown(
      render(C.HomeSide, { cards: [{ ...closedCard(ended, at), listed: true }], now: at, loading: false }),
    );
    expect(side).toContain(CAKE_COPY.neutral.yes);
    clean("answered recently", side);
  });

  test("the sponsor's share card names the answers", () => {
    const svg = shareCardSvg({ question: "Q", potSol: "2.6", yesPct: 62, sponsors: [], url: "u", answers: NAMES });
    expect(svg).toContain("SOL 62% / ETH 38%");
    clean("share card", svg.replace(/<[^>]+>/g, " "));
  });
});
