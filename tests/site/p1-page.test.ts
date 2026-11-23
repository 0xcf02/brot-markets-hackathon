/**
 * Purpose: P-1 and P-1c on the campaign page (QUESTION-FORMATS-SPEC 1.0.2 section 7.10): a voided price campaign's
 *          refund lines follow `campaign_void_class`, the byte at 0 (Brot keeps the opening fee, as today) and at 1 (a
 *          Pyth failure is Brot's: the fee goes back), rendered from the account the page's own loader reads; the class
 *          per kind and reason, and on the mainnet build, which never reads the byte; what the opener gets back; and the
 *          flag on a gold deadline when its price is not updated, computed but drawn nowhere until its proposed sentence
 *          is confirmed. Filter: `bun test tests/ -t "P-1 on the campaign page"`.
 * Version: 0.2.0 (Sprint 45's fix round: the flag's gate and its two sentences here, its rule in feed-hours-flag)
 * Sprint:  45 (lane qw)
 *
 * The components are imported by a computed path, as tests/site/states-render.test.ts does.
 */
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { createSolanaRpc, type Address } from "@solana/kit";

import { hexToBytes, Outcome, PRICE_FAILURE_HOUSE_OFFSET, ReaderKind, VoidReason, type Campaign } from "@brot/sdk/read";

import { STATES } from "../../app/features/campaign-page/copy-states";
import { loadCampaignPage, type PageData } from "../../app/features/campaign-page/load";
import { proofOf } from "../../app/features/campaign-page/proof";
import { openerViewOf, pageStateOf } from "../../app/features/campaign-page/states";
import { CANNOT_TELL_FLAG, CLOSED_DAY_FLAG } from "../../app/features/feed-hours/copy-flag";
import { openingWorld, type OpeningWorld } from "../brot/opening";
import { startFakeChain, type FakeChain } from "./fake-chain";
import { injectState, OPENING_FEE } from "./state-world";

const site = (path: string) => `${import.meta.dir}/../../app/${path}`;
type Render = (component: unknown, props: Record<string, unknown>) => string;
let render: Render;
let StatePanel: unknown;
let ClosedDayNote: unknown;
let closedDayNotice: (c: unknown, cluster?: string, words?: unknown) => string | null;
let w: OpeningWorld;
let chain: FakeChain;

beforeAll(async () => {
  const react = await import(site("node_modules/react/index.js"));
  const server = await import(site("node_modules/react-dom/server.node.js"));
  render = (component, props) => server.renderToStaticMarkup(react.createElement(component, props));
  StatePanel = (await import(site("features/campaign-page/state-panel.tsx"))).StatePanel;
  const note = await import(site("features/feed-hours/closed-day-note.tsx"));
  [ClosedDayNote, closedDayNotice] = [note.ClosedDayNote, note.closedDayNotice];
  w = await openingWorld();
  chain = startFakeChain(w);
});
afterAll(() => chain.close());

/** A voided campaign of `kind` (StaleFeed unless said) with P-1's byte at `byte`, read back as the page reads it. */
async function voided(kind: number, byte: number, reason = VoidReason.StaleFeed): Promise<PageData> {
  const { id, campaign } = await injectState(w, "void-stale", { kind, void_reason: reason });
  const account = w.client.svm.getAccount(campaign as Address);
  if (!account.exists) throw new Error("no campaign");
  const data = new Uint8Array(account.data);
  data[PRICE_FAILURE_HOUSE_OFFSET] = byte;
  w.client.svm.setAccount({ ...account, address: campaign as Address, data });
  const page = await loadCampaignPage(createSolanaRpc(chain.url), id, null);
  if (!page) throw new Error("no page");
  return page;
}

const text = (html: string) =>
  html
    .replace(/<[^>]+>/g, " ")
    .replace(/&#x27;/g, "'")
    .replace(/&quot;/g, '"')
    .replace(/&amp;/g, "&")
    .replace(/\s+/g, " ");
const panel = (data: PageData) =>
  text(
    render(StatePanel, {
      data,
      proof: proofOf(data.campaign, data.metric, data.chain),
      entriesTaken: true,
      note: null,
    }),
  );
const house = (data: PageData, cluster?: "devnet" | "mainnet") => {
  const state = pageStateOf(data.campaign, data.view, data.chain, cluster);
  return state.kind === "void" ? state.house : null;
};

describe("P-1 on the campaign page", () => {
  test("a stale price on kinds 0 and 8: Brot keeps the opening fee at 0, it goes back at 1", async () => {
    for (const kind of [ReaderKind.PriceTouch, ReaderKind.PriceAtClose]) {
      const [zero, one] = [await voided(kind, 0), await voided(kind, 1)];
      expect([house(zero), house(one)]).toEqual([false, true]);
      const [lines0, lines1] = [panel(zero), panel(one)];
      expect([lines0.includes(STATES.feeKept), lines0.includes(STATES.feeRefunded)]).toEqual([true, false]);
      expect([lines1.includes(STATES.feeKept), lines1.includes(STATES.feeRefunded)]).toEqual([false, true]);
      // What whoever opened gets back: the prize, and the opening fee only at 1.
      expect([openerViewOf(zero.campaign)?.openingFeeBack, openerViewOf(one.campaign)?.openingFeeBack]).toEqual([
        0n,
        OPENING_FEE,
      ]);
      // The mainnet build never reads the byte.
      expect([house(one, "mainnet"), openerViewOf(one.campaign, "mainnet")?.openingFeeBack]).toEqual([false, 0n]);
    }
  });

  test("the class by kind and reason at 1: UnreadableAccount on kind 0 only, nothing on another kind", async () => {
    const unreadable0 = await voided(ReaderKind.PriceTouch, 1, VoidReason.UnreadableAccount);
    const unreadable8 = await voided(ReaderKind.PriceAtClose, 1, VoidReason.UnreadableAccount);
    const team = await voided(ReaderKind.PriceTouch, 1, VoidReason.TeamOutsideCause);
    expect([house(unreadable0), house(unreadable8), house(team)]).toEqual([true, false, false]);
    expect(panel(unreadable0)).toContain(STATES.feeRefunded);
    expect(panel(team)).toContain(STATES.feeKept);
  });

  test("the flag: drawn nowhere until confirmed; once confirmed, its two sentences, nothing once resolved", () => {
    const gold = hexToBytes("765d2ba906dbc32ca17cc11f5310a89e9ee1f6420508c63861f2f8ba4ee34bb2");
    const thanksgiving = BigInt(Date.parse("2026-11-26T19:45:00Z") / 1000);
    const at = (deadlineAt: bigint, outcome = Outcome.Unresolved) =>
      ({ kind: ReaderKind.PriceTouch, feedId: gold, deadlineAt, outcome }) as Pick<
        Campaign,
        "kind" | "feedId" | "deadlineAt" | "outcome"
      >;
    // Unconfirmed: no sentence, nothing drawn, whatever the deadline (one past what a date can name included).
    expect([CLOSED_DAY_FLAG.confirmed, CANNOT_TELL_FLAG.confirmed]).toEqual([false, false]);
    for (const deadline of [thanksgiving, 9_000_000_000_000n]) {
      expect(closedDayNotice(at(deadline), "devnet")).toBeNull();
      expect(render(ClosedDayNote, { campaign: at(deadline) })).toBe("");
    }
    // Confirmed, as the founders would: the closed sentence, the "cannot tell" one, and nothing once resolved.
    const words = {
      closed: { ...CLOSED_DAY_FLAG, confirmed: true },
      cannotTell: { ...CANNOT_TELL_FLAG, confirmed: true },
    };
    expect(closedDayNotice(at(thanksgiving), "devnet", words)).toBe(CLOSED_DAY_FLAG.en);
    expect(closedDayNotice(at(thanksgiving), "mainnet", words)).toBe(CLOSED_DAY_FLAG.en);
    expect(closedDayNotice(at(9_000_000_000_000n), "devnet", words)).toBe(CANNOT_TELL_FLAG.en);
    expect(closedDayNotice(at(thanksgiving, Outcome.Void), "devnet", words)).toBeNull();
    expect(closedDayNotice(at(thanksgiving - 3_600n), "devnet", words)).toBeNull();
    // The sentence no longer says the site opens no such campaign (red team M-1): false for one opened before.
    expect(CLOSED_DAY_FLAG.en).not.toContain("does not open");
  });
});
