/**
 * Purpose: the campaign page's Share (2026-11-17). The link: a live campaign by its id, a closed one with its opening,
 *          under the site's base path, never a query of the page's own address. The text: the question and the link,
 *          nothing that promises a gain, a payout or a date. X's composer gets both; the device's share sheet gets
 *          both, once each, and is offered only on a touch screen whose browser has one (else Copy link stays). Where
 *          it shows: on a live campaign's header and on a closed campaign's page, never on a campaign the team unlisted
 *          (content/unlisted.json, that id at that opening time) and never on a page that names no campaign.
 *          Filter: `bun test tests/ -t "campaign share"`. The live header's case needs the SBF build.
 * Version: 0.1.0
 * Sprint:  outside the roadmap (the campaign page's Share, 2026-11-17)
 *
 * The components are imported by a computed path, so the tests' typecheck does not follow them into the site's TSX
 * (the site typechecks them with its own configuration).
 */
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { createSolanaRpc } from "@solana/kit";

import { decodeCampaign } from "@brot/sdk/read";

import { loadCampaignPage } from "../../app/features/campaign-page/load";
import { PAGE } from "../../app/features/campaign-page/copy";
import { proofOf } from "../../app/features/campaign-page/proof";
import {
  campaignLink,
  shareable,
  shareText,
  sheetDataOf,
  xPostUrl,
} from "../../app/features/campaign-share/share-text";
import { CAMPAIGN_SHARE } from "../../app/features/campaign-share/copy";
import { EMPTY_CLOSED, ISLAND_FIRST, ISLAND_SECOND, PRICE_VOID } from "../../app/features/campaigns/closed-fixtures";
import { questionOf } from "../../app/features/campaigns/sentence";
import { REPORT_CAMPAIGN } from "../../app/features/report/copy";
import { loadUnlisted } from "../../app/features/report/unlisted";
import { sheetOffered } from "../../app/lib/share";
import { openingWorld } from "../brot/opening";
import { priceCampaign } from "../brot/resolve-support";
import { startFakeChain, type FakeChain } from "./fake-chain";
import { rawOf } from "./support";

const site = (path: string) => `${import.meta.dir}/../../app/${path}`;
type Render = (component: unknown, props: Record<string, unknown>) => string;
let render: Render;
let CampaignShare: unknown;
let CampaignHeader: unknown;
let ClosedCampaignPage: unknown;
let MissingCampaign: unknown;
let chain: FakeChain | null = null;

beforeAll(async () => {
  const react = await import(site("node_modules/react/index.js"));
  const server = await import(site("node_modules/react-dom/server.node.js"));
  render = (component, props) => server.renderToStaticMarkup(react.createElement(component, props));
  CampaignShare = (await import(site("features/campaign-share/campaign-share.tsx"))).CampaignShare;
  CampaignHeader = (await import(site("features/campaign-page/campaign-header.tsx"))).CampaignHeader;
  ClosedCampaignPage = (await import(site("features/campaign-page/closed-page.tsx"))).ClosedCampaignPage;
  MissingCampaign = (await import(site("features/campaign-page/missing-page.tsx"))).MissingCampaign;
});
afterAll(() => chain?.close());

const ORIGIN = "https://v5.brot.markets";
const SOL_USD = "ef0d8b6fda2ceba41da15d4095d1da392a0d2f8ed0c6c7bc0f4cfac8c280b56d";
const QUESTION = questionOf({
  ...{ kind: "PriceTouch", direction: "Above", feedIdHex: SOL_USD, target: "15000000000", priceExponent: -8 },
  metricAccount: "So11111111111111111111111111111111111111112",
});
const SHARE_BUTTON = `aria-label="${CAMPAIGN_SHARE.label}"`;
/** The question a closed page shows, as closed-page.tsx writes it. */
const closedQuestion = (item: typeof ISLAND_SECOND) =>
  questionOf({
    ...{ kind: item.kind, direction: item.direction, feedIdHex: item.feed_id, target: item.target },
    ...{ priceExponent: item.price_exponent, metricAccount: item.metric_account, accountName: null },
    deadlineAt: BigInt(item.deadline_at),
  });
/** Words a share must never carry: a gain, a payout or a date (the product's promises, Sprint 13). */
const PROMISE = /\b(win|wins|won|winning|earn\w*|gain\w*|pay\w*|paid|profit\w*|return\w*|guarantee\w*|\d+(\.\d+)?x)\b/i;
const DATE = /\b\d{4}-\d{2}-\d{2}\b|\bUTC\b|\b(Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)\b/;

describe("campaign share", () => {
  test("the link: a live campaign by its id, a closed one with its opening, under the base path", () => {
    expect(campaignLink(ORIGIN, "", "5368792077394394715")).toBe(`${ORIGIN}/c/5368792077394394715`);
    expect(campaignLink(ORIGIN, "", ISLAND_SECOND.id, ISLAND_SECOND.opening)).toBe(
      `${ORIGIN}/c/5368792077394394715?opening=1`,
    );
    expect(campaignLink("https://brot.markets", "/dev0x", "42")).toBe("https://brot.markets/dev0x/c/42");
    for (const id of ["", "abc", "../admin", "42?side=yes", "1".repeat(21)])
      expect(() => campaignLink(ORIGIN, "", id)).toThrow();
  });

  test("the text is the question and the link, with no gain, payout or date", () => {
    const link = campaignLink(ORIGIN, "", "42");
    expect(QUESTION).toBe("SOL/USD reaches $150?");
    expect(shareText(QUESTION, link)).toBe(`SOL/USD reaches $150?\n${ORIGIN}/c/42`);
    for (const item of [ISLAND_FIRST, ISLAND_SECOND, PRICE_VOID, EMPTY_CLOSED]) {
      const text = shareText(closedQuestion(item), campaignLink(ORIGIN, "", item.id, item.opening));
      expect(text.split("\n")).toHaveLength(2);
      expect(`${item.id}: ${PROMISE.exec(text)?.[0] ?? "none"}`).toBe(`${item.id}: none`);
      expect(`${item.id}: ${DATE.exec(text)?.[0] ?? "none"}`).toBe(`${item.id}: none`);
    }
  });

  test("Post on X opens X's composer with the text and the link", () => {
    const link = campaignLink(ORIGIN, "", "42");
    const url = new URL(xPostUrl(QUESTION, link));
    expect(`${url.origin}${url.pathname}`).toBe("https://x.com/intent/post");
    expect([...url.searchParams.keys()]).toEqual(["text"]);
    expect(url.searchParams.get("text")).toBe(shareText(QUESTION, link));
  });

  test("the share sheet: offered on a touch screen whose browser has one; otherwise Copy link stays", () => {
    const data = sheetDataOf(QUESTION, `${ORIGIN}/c/42`);
    // Each app gets the question and the link once: the text does not repeat the link.
    expect(data).toEqual({ title: QUESTION, text: QUESTION, url: `${ORIGIN}/c/42` });
    const share = () => Promise.resolve();
    expect(sheetOffered({ share }, true, data)).toBe(true);
    expect(sheetOffered({ share, canShare: () => true }, true, data)).toBe(true);
    expect(sheetOffered({ share, canShare: () => false }, true, data)).toBe(false);
    expect(sheetOffered({ share }, false, data)).toBe(false);
    expect(sheetOffered({}, true, data)).toBe(false);
    expect(sheetOffered(undefined, true, data)).toBe(false);
  });

  test("the server renders the button alone: the link and the menu wait for a click in the browser", () => {
    const html = render(CampaignShare, { id: "42", question: QUESTION });
    expect(html).toContain(SHARE_BUTTON);
    expect(html).toContain('aria-haspopup="menu"');
    expect(html).toContain('aria-expanded="false"');
    expect(html).not.toContain('role="menu"');
    expect(html).not.toContain("x.com");
  });

  test("an unlisted campaign shows no Share; the id's other campaigns and other ids do", () => {
    const entry = loadUnlisted().find((u) => u.id === ISLAND_FIRST.id);
    if (!entry) throw new Error("content/unlisted.json no longer unlists the first IslandDAO campaign");
    expect(shareable(entry, ISLAND_FIRST.id, ISLAND_FIRST.opens_at)).toBe(false);
    expect(shareable(entry, ISLAND_FIRST.id, "1794999999")).toBe(true);
    expect(shareable(entry, ISLAND_SECOND.id, ISLAND_FIRST.opens_at)).toBe(true);
    expect(shareable(null, ISLAND_FIRST.id, ISLAND_FIRST.opens_at)).toBe(true);
  });

  test("a closed campaign's page has Share; the same page for an unlisted campaign has none", () => {
    const props = { all: [], wallet: null, unlisted: null };
    const shown = render(ClosedCampaignPage, { ...props, item: ISLAND_SECOND, idParam: ISLAND_SECOND.id });
    expect(shown).toContain('data-testid="closed-page"');
    expect(shown).toContain(SHARE_BUTTON);
    const entry = loadUnlisted().find((u) => u.id === ISLAND_FIRST.id);
    const hidden = render(ClosedCampaignPage, {
      ...props,
      item: ISLAND_FIRST,
      idParam: ISLAND_FIRST.id,
      unlisted: entry,
    });
    expect(hidden).toContain('data-testid="closed-page"');
    expect(hidden).toContain(REPORT_CAMPAIGN.unlisted);
    expect(hidden).not.toContain(SHARE_BUTTON);
  });

  test("a page that names no campaign has no Share", () => {
    for (const closed of [false, true]) {
      const html = render(MissingCampaign, { closed, idParam: "42", id: 42n, wallet: null });
      expect(html).toContain(closed ? PAGE.closedAccount : PAGE.notFound);
      expect(html).not.toContain(SHARE_BUTTON);
    }
  });

  test("a live campaign's header has Share, and none once the team unlisted it", async () => {
    const w = await openingWorld();
    const c = await priceCampaign(w);
    chain = startFakeChain(w);
    const id = decodeCampaign(rawOf(w, c.campaign)).id;
    const data = await loadCampaignPage(createSolanaRpc(chain.url), id, null);
    if (!data) throw new Error("the campaign page did not load");
    const props = { data, proof: proofOf(data.campaign, data.metric, data.chain), sentence: "BTC/USD reaches $1?" };
    expect(render(CampaignHeader, props)).toContain(SHARE_BUTTON);
    expect(render(CampaignHeader, { ...props, listed: true })).toContain(SHARE_BUTTON);
    expect(render(CampaignHeader, { ...props, listed: false })).not.toContain(SHARE_BUTTON);
  });
});
