/**
 * Purpose: kind 19's pages (QUESTION-FORMATS-SPEC 1.0.3 sections 3.4, 6.2, 6.3, 7.9, 7.10 and 14; Sprint 47), rendered
 *          with the site's React on the server from a Cake and a campaign the binary opened in LiteSVM and the page's own
 *          loader read: the two answers by their names, never YES or NO (a duel's sides, F2's "Above" and "Below");
 *          the measured period "From the opening (date, time) to <date>" and the elapsed-time sentence; the Cake's
 *          line; a house demonstration's sentence; no manipulable sentence on a price duel (the flag's sentence: ./cake-fixround.test.ts);
 *          its rules; its own void lines; the cancel line only when its Cake already shows a house-failure void; a
 *          card's names and question from its Cake; and no barred word. Needs the SBF build (the devnet one).
 *          Filter: `bun test tests/ -t "kind 19's pages"`.
 * Version: 0.1.0
 * Sprint:  47 (lane qw)
 *
 * The components are imported by a computed path, as tests/site/clock-stake-page.test.ts does.
 */
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { createSolanaRpc, type Address } from "@solana/kit";

import { formatUtc, MANIPULABLE, ReaderKind, SITE_WORDS, VoidReason } from "@brot/sdk/read";

import { CAKE_COPY, CAKE_VOID, cakeCondition, cakeRule } from "../../app/features/cake/copy";
import { cancelKeepsReturnedFee } from "../../app/features/cake/cancel";
import { answerNamesOf, cakeOf, cakeSentence, elapsedLine, elapsedPercent } from "../../app/features/cake/view";
import { voidReasonOf } from "../../app/features/campaign-page/copy-clock-stake";
import { loadCampaignPage } from "../../app/features/campaign-page/load";
import { proofOf } from "../../app/features/campaign-page/proof";
import { observedShown } from "../../app/features/campaign-page/states";
import { readingOf } from "../../app/features/campaigns/readings";
import * as P from "../brot/program";
import { cakeRecordIx, minuteOf, openCake, proofsAt } from "../brot/questions-cake-flow";
import { cakeWorld, Format, Source, type CakeAsk } from "../brot/questions-cake-kit";
import { join } from "../brot/flows";
import { fundedWallet, now, send } from "../brot/setup";
import type { UsdcWorld } from "../brot/usdc-support";
import { startFakeChain, type FakeChain } from "./fake-chain";

const site = (path: string) => `${import.meta.dir}/../../app/${path}`;
type Render = (component: unknown, props: Record<string, unknown>) => string;
let render: Render;
let wrap: (names: unknown, component: unknown, props: Record<string, unknown>) => string;
let [CampaignHeader, StatePanel, Provider, CancelPanel, PayoutPanel]: any[] = [];
let w: UsdcWorld;
let chain: FakeChain;

beforeAll(async () => {
  const react = await import(site("node_modules/react/index.js"));
  const server = await import(site("node_modules/react-dom/server.node.js"));
  render = (component, props) => server.renderToStaticMarkup(react.createElement(component, props));
  wrap = (names, component, props) =>
    render(Provider, { value: names, children: react.createElement(component, props) });
  CampaignHeader = (await import(site("features/campaign-page/campaign-header.tsx"))).CampaignHeader;
  StatePanel = (await import(site("features/campaign-page/state-panel.tsx"))).StatePanel;
  CancelPanel = (await import(site("features/campaign-page/cancel-panel.tsx"))).CancelPanel;
  PayoutPanel = (await import(site("features/campaign-page/payout-panel.tsx"))).PayoutPanel;
  Provider = (await import(site("features/cake/answer-names.tsx"))).AnswerNamesProvider;
  w = await cakeWorld();
  chain = startFakeChain(w);
});
afterAll(() => chain.close());

const text = (html: string) =>
  html
    .replace(/<[^>]+>/g, " ")
    .replace(/&#x27;/g, "'")
    .replace(/&quot;/g, '"')
    .replace(/&amp;/g, "&")
    .replace(/\s+/g, " ");
const BARRED = /\b(YES|NO|market|markets|bet|bets|odds|over\/under)\b|this week/;

/** The question grid (300 s): a Cake's deadline sits on it (`fields.rs`, the program lane's fix round). */
const onGrid = (t: bigint) => t - (t % 300n);
/** Each question its own deadline, an hour apart: the same content opened twice in five minutes is one question. */
let asked = 0n;
const duel = (operators?: Address[]): CakeAsk => ({
  format: Format.Duel,
  subjects: [
    { source: Source.PythPrice, group: 0, feed: "SOL" },
    { source: Source.PythPrice, group: 1, feed: "ETH" },
  ],
  deadlineAt: onGrid(now(w.client) + 7n * P.DAY + 3_600n * asked++),
  operators,
});

/** A kind 19 campaign opened by `path`, read back as the page reads it, its header and state card rendered. */
async function page(ask: CakeAsk, path: "paid" | "house" = "paid") {
  const o = await openCake(w, ask, path);
  if (!o.sent.ok) throw new Error(`the opening failed: ${o.sent.code}`);
  const data = await loadCampaignPage(createSolanaRpc(chain.url), o.id, null);
  if (!data) throw new Error("no page");
  const proof = proofOf(data.campaign, data.metric, data.chain);
  const cake = cakeOf(data.campaign, data.metric);
  const names = answerNamesOf(cake);
  const head = text(wrap(names, CampaignHeader, { data, proof, sentence: `${cakeSentence(cake)}?` }));
  const card = text(wrap(names, StatePanel, { data, proof, entriesTaken: true, note: null }));
  return { o, data, proof, cake, names, head, card };
}

describe("kind 19's pages", () => {
  test("a price duel: the two sides' names, the period, the elapsed time, the Cake, its rules; no YES, no NO", async () => {
    const p = await page(duel());
    expect(p.proof.kind).toBe("cake");
    expect(p.names).toEqual({ yes: "SOL", no: "ETH" });
    // Section 6.0: the catalogue's F3 template, its date the deadline's (the page adds the question mark).
    expect(cakeSentence(p.cake)).toBe(
      `Does SOL rise more than ETH, in %, from the opening to ${formatUtc(p.cake!.content.deadlineAt)}`,
    );
    expect(p.head).toContain("From the opening (");
    expect(p.head).toContain(elapsedLine(0));
    expect(elapsedLine(37)).toBe("37% of the period has passed: joining now, you have seen part of it");
    expect(p.head).toContain(`${SITE_WORDS.cake.en} `);
    const terms = { answers: p.names, source: "price" as const };
    expect(cakeCondition(terms)).toBe(
      "SOL if it rises more than ETH, in %, from the opening to the deadline; ETH otherwise, a tie included",
    );
    expect(p.head).toContain(cakeCondition(terms));
    expect(p.head).toContain(cakeRule(terms));
    expect(p.head).toContain(CAKE_COPY.creator);
    expect(p.head).not.toContain(SITE_WORDS.houseDemo.en);
    expect(p.head).not.toContain(MANIPULABLE["anyone-with-money"].en);
    for (const html of [p.head, p.card]) expect([html.match(BARRED)?.[0] ?? null]).toEqual([null]);
    expect(observedShown("cake", "YES")).toBe(false);
  });

  test("a house demonstration says so; F2 names its answers Above and Below", async () => {
    const demo = await page(duel([w.creator.address, w.creator.address]), "house");
    expect(demo.head).toContain(SITE_WORDS.houseDemo.en);
    const cake = { ...demo.cake!, format: Format.OverUnder };
    expect(answerNamesOf(cake)).toEqual({ yes: "Above", no: "Below" });
    expect(answerNamesOf(null)).toEqual(CAKE_COPY.neutral);
  });

  test("the elapsed share runs from the opening's minute to the deadline", () => {
    const content = { opensAt: 1_000n, deadlineAt: 2_000n } as never;
    const at = (t: bigint) => elapsedPercent({ content } as never, t);
    expect([at(900n), at(1_000n), at(1_250n), at(1_999n), at(2_000n), at(9_000n)]).toEqual([0, 0, 25, 99, 100, 100]);
  });

  test("its void lines name no cause; ExponentChanged keeps section 14's line", () => {
    for (const reason of [VoidReason.MissedWindow, VoidReason.StaleFeed, VoidReason.UnreadableAccount])
      expect(voidReasonOf("cake", reason)).toBe(CAKE_VOID[reason]!);
    expect(voidReasonOf("cake", VoidReason.ExponentChanged)).toBe(voidReasonOf("price", VoidReason.ExponentChanged));
    for (const line of Object.values(CAKE_VOID)) expect(line).not.toMatch(/Brot|YES|NO\b/);
  });

  test("the cancel line shows once its Cake shows a house-failure void, and only on kind 19", async () => {
    const p = await page(duel());
    const panel = () => text(wrap(p.names, CancelPanel, { data: p.data, wallet: w.creator.address, onSent: () => {} }));
    expect(cancelKeepsReturnedFee(p.data.campaign, p.cake)).toBe(false);
    expect(panel()).not.toContain(CAKE_COPY.cancelKeepsFee);
    // A baseline published 61 s after the opening's minute: the Cake marks it stale, so resolving voids StaleFeed.
    const t0 = p.data.campaign.opensAt;
    const [sol] = await proofsAt(w, minuteOf(t0), [["pyth-sol-usd-devnet", 100n * 100_000_000n]], 61n);
    const [eth] = await proofsAt(w, minuteOf(t0), [["pyth-eth-usd-devnet", 3_000n * 100_000_000n]]);
    const sent = await send(w, [cakeRecordIx(p.o.cake, p.o.campaign, 0, 0b11, [sol!, eth!])]);
    expect(sent.ok).toBe(true);
    const data = (await loadCampaignPage(createSolanaRpc(chain.url), p.o.id, null))!;
    const stale = cakeOf(data.campaign, data.metric);
    expect(cancelKeepsReturnedFee(data.campaign, stale)).toBe(true);
    expect(text(wrap(p.names, CancelPanel, { data, wallet: w.creator.address, onSent: () => {} }))).toContain(
      CAKE_COPY.cancelKeepsFee,
    );
    expect(cancelKeepsReturnedFee({ ...data.campaign, kind: ReaderKind.PriceTouch }, stale)).toBe(false);
  });

  test("a card reads its Cake for the names and the question, never a value", async () => {
    const p = await page(duel());
    const card = { kind: "CakeAnswer", target: null } as never;
    const reading = readingOf(card, p.data.metric);
    expect(reading?.cake).toMatchObject({ answers: { yes: "SOL", no: "ETH" }, sentence: cakeSentence(p.cake) });
    expect(reading?.ifReadNow).toBe(null);
    expect(readingOf(card, null)?.cake?.answers).toEqual(CAKE_COPY.neutral);
  });

  test("a baker's own entry line names the answer it backs (the fix round's item 1)", async () => {
    const p = await page(duel());
    const baker = await fundedWallet(w);
    expect((await join(w, baker, p.o.campaign, { side: P.Side.Yes, amount: P.SOL })).ok).toBe(true);
    const data = (await loadCampaignPage(createSolanaRpc(chain.url), p.o.id, baker.address))!;
    const props = { data, wallet: baker.address, round: 0, onChange: () => {}, question: "q" };
    const panel = text(wrap(p.names, PayoutPanel, props));
    expect(panel).toContain("SOL 1 SOL");
    expect([panel.match(BARRED)?.[0] ?? null]).toEqual([null]);
  });
});
