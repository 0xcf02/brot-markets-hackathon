/**
 * Purpose: P-1 and P-1c on the campaign page (QUESTION-FORMATS-SPEC 1.0.2 section 7.10): a voided price campaign's
 *          refund lines follow `campaign_void_class`, the byte at 0 (Brot keeps the opening fee, as today) and at 1 (a
 *          Pyth failure is Brot's: the fee goes back), rendered from the account the page's own loader reads; the class
 *          per kind and reason, and on the mainnet build, which never reads the byte; what the opener gets back; and the
 *          flag on a gold deadline when its price is not updated, drawn since its sentences were confirmed (FD
 *          2026-11-24) exactly where the rule knows the price closed. Filter: `bun test tests/ -t "P-1 on the campaign page"`.
 * Version: 0.3.0 (Sprint 46: the flag drawn; 0.2.0, Sprint 45's fix round: the flag's gate and its two sentences here)
 * Sprint:  45 (lane qw); 46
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
import { closedDeadlineOf } from "../../app/features/feed-hours/closed-days";
import { CANNOT_TELL_FLAG, CLOSED_DAY_FLAG } from "../../app/features/feed-hours/copy-flag";
import { openingWorld, type OpeningWorld } from "../brot/opening";
import { startFakeChain, type FakeChain } from "./fake-chain";
import { injectState, OPENING_FEE } from "./state-world";

const site = (path: string) => `${import.meta.dir}/../../app/${path}`;
type Render = (component: unknown, props: Record<string, unknown>) => string;
let render: Render;
let StatePanel: unknown;
let ClosedDayNote: unknown;
let closedDayNotice: (c: unknown, cluster?: string, words?: unknown) => { line: string; tip: string } | null;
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

  test("the flag: one line and its tip, drawn exactly where knownClosed says so, nothing once resolved", () => {
    const gold = hexToBytes("765d2ba906dbc32ca17cc11f5310a89e9ee1f6420508c63861f2f8ba4ee34bb2");
    const thanksgiving = BigInt(Date.parse("2026-11-26T19:45:00Z") / 1000);
    const at = (deadlineAt: bigint, outcome = Outcome.Unresolved) =>
      ({ kind: ReaderKind.PriceTouch, feedId: gold, deadlineAt, outcome }) as Pick<
        Campaign,
        "kind" | "feedId" | "deadlineAt" | "outcome"
      >;
    // Sprint 46 [FD 2026-11-24, wording by the orchestrator]: one short line and a tip, the site's InfoTip.
    expect([CLOSED_DAY_FLAG.en, CLOSED_DAY_FLAG.tip]).toEqual([
      "This deadline may fall while the price is paused.",
      "Gold and stock prices pause at night, on weekends, on US exchange holidays and after early closes. A deadline in a pause, or minutes before one, may end the campaign voided.",
    ]);
    expect([CANNOT_TELL_FLAG.en, CANNOT_TELL_FLAG.tip]).toEqual([
      "We can't tell if the price is live at this deadline.",
      "This deadline is past our list of US exchange holidays, which ends on 2027-07-05.",
    ]);
    expect([CLOSED_DAY_FLAG.confirmed, CANNOT_TELL_FLAG.confirmed]).toEqual([true, true]);
    const drawn = (deadline: bigint, outcome = Outcome.Unresolved) =>
      text(render(ClosedDayNote, { campaign: at(deadline, outcome) })).trim();
    const closed = `${CLOSED_DAY_FLAG.en} i ${CLOSED_DAY_FLAG.tip}`;
    expect(drawn(thanksgiving)).toBe(closed);
    expect(render(ClosedDayNote, { campaign: at(thanksgiving) })).toContain('aria-label="About this deadline"');
    expect(closedDayNotice(at(thanksgiving), "mainnet")).toEqual({
      line: CLOSED_DAY_FLAG.en,
      tip: CLOSED_DAY_FLAG.tip,
    });
    expect(drawn(9_000_000_000_000n)).toBe(`${CANNOT_TELL_FLAG.en} i ${CANNOT_TELL_FLAG.tip}`);
    for (const outcome of [Outcome.Yes, Outcome.No, Outcome.Void]) expect(drawn(thanksgiving, outcome)).toBe("");
    expect(drawn(thanksgiving - 3_600n)).toBe("");
    // Gold's Friday evening, and a Friday 16:30 New York when it is still updated.
    expect(drawn(BigInt(Date.parse("2026-12-04T22:00:00Z") / 1000))).toBe(closed);
    expect(drawn(BigInt(Date.parse("2027-01-08T21:30:00Z") / 1000))).toBe("");
    // A week of quarter hours, both seasons: drawn exactly where the rule knows the price closed.
    for (const week of ["2026-11-30", "2027-06-07"]) {
      const start = BigInt(Date.parse(`${week}T00:00:00Z`) / 1000);
      for (let t = start; t < start + 7n * 86_400n; t += 900n) {
        const expected = closedDeadlineOf(at(t), "devnet") === null ? "" : closed;
        expect([Number(t), drawn(t)]).toEqual([Number(t), expected]);
      }
    }
    for (const words of [CLOSED_DAY_FLAG, CANNOT_TELL_FLAG])
      expect(/\b(market|bet)s?\b/i.test(`${words.en} ${words.tip}`)).toBe(false);
  });
});
