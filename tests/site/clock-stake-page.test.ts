/**
 * Purpose: the campaign page of kinds 9 and 10 (QUESTION-FORMATS-SPEC 1.0.2 sections 3.4 and 14; Sprint 46), rendered with
 *          the site's React on the server from the account the page's own loader reads: kind 9's sentence and rule by
 *          what it counts, section 14's Clock sentence verbatim and no creator notice (nobody moves the Clock); kind
 *          10's "at least P%" and the manipulable sentence; a kind 9 void's `observed` (the Clock's slot) never shown as
 *          the value read, a kind 0 void's still shown; the re-check commands. And the founder's answers of 2026-11-24:
 *          the manipulable notice on K1, K2, K5 and K7 ("all A"), and `ExponentChanged`'s void sentence, exactly, with
 *          no cause. Filter: `bun test tests/ -t "kinds 9 and 10's pages"`.
 * Version: 0.1.0
 * Sprint:  46 (lane qw)
 *
 * The components are imported by a computed path, as tests/site/states-render.test.ts does.
 */
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { address, createSolanaRpc } from "@solana/kit";

import { MANIPULABLE, Outcome, ReaderKind, SITE_WORDS, VoidReason } from "@brot/sdk/read";

import { CREATOR_NOTICE } from "../../app/features/campaign-page/copy";
import { EXPONENT_CHANGED } from "../../app/features/campaign-page/copy-questions";
import { STATES, VOID_REASON } from "../../app/features/campaign-page/copy-states";
import { loadCampaignPage } from "../../app/features/campaign-page/load";
import { proofOf } from "../../app/features/campaign-page/proof";
import { recheckCommands } from "../../app/features/campaign-page/recheck-commands";
import { questionOf } from "../../app/features/campaigns/sentence";
import { openingWorld, type OpeningWorld } from "../brot/opening";
import { setFixture } from "../brot/readers";
import { startFakeChain, type FakeChain } from "./fake-chain";
import { injectState, type StateName } from "./state-world";

const site = (path: string) => `${import.meta.dir}/../../app/${path}`;
type Render = (component: unknown, props: Record<string, unknown>) => string;
let render: Render;
let [CampaignHeader, StatePanel, ManipulableNote]: unknown[] = [];
let w: OpeningWorld;
let chain: FakeChain;
const CLOCK = address("SysvarC1ock11111111111111111111111111111111");
const EPOCHS = address("SysvarEpochSchedu1e111111111111111111111111");

beforeAll(async () => {
  const react = await import(site("node_modules/react/index.js"));
  const server = await import(site("node_modules/react-dom/server.node.js"));
  render = (component, props) => server.renderToStaticMarkup(react.createElement(component, props));
  CampaignHeader = (await import(site("features/campaign-page/campaign-header.tsx"))).CampaignHeader;
  StatePanel = (await import(site("features/campaign-page/state-panel.tsx"))).StatePanel;
  ManipulableNote = (await import(site("features/campaign-page/manipulable-note.tsx"))).ManipulableNote;
  w = await openingWorld();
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

/** A campaign of `kind` on `metric` in state `name`, read back as the page reads it, with its header and its card. */
async function page(name: StateName, extra: Record<string, unknown>) {
  const { id } = await injectState(w, name, { feed_id: new Uint8Array(32), price_exponent: 0, ...extra });
  const data = await loadCampaignPage(createSolanaRpc(chain.url), id, null);
  if (!data) throw new Error("no page");
  const proof = proofOf(data.campaign, data.metric, data.chain);
  const props = { data, proof, sentence: "?" };
  return {
    data,
    proof,
    head: text(render(CampaignHeader, props)),
    card: text(render(StatePanel, { data, proof, entriesTaken: true, note: null })),
  };
}

describe("kinds 9 and 10's pages", () => {
  test("a Clock campaign: its sentence and rule by what it counts, the Clock sentence, no creator notice", async () => {
    const slot = await page("closed", { kind: ReaderKind.ClockAtLeast, metric_account: CLOCK, target: 530_000_000n });
    expect(slot.proof.kind).toBe("clock");
    expect(slot.head).toContain(SITE_WORDS.clock.en);
    expect(slot.head).toContain("YES if a reading finds the network at slot 530,000,000 or past it");
    expect(slot.head).toContain("gives NO only if it shows the slot was reached after the deadline");
    expect(slot.head).not.toContain(CREATOR_NOTICE);
    expect(slot.head).not.toContain(MANIPULABLE["anyone-with-money"].en);
    expect(slot.proof.value).toBe(slot.data.chain.slot);
    const epoch = await page("closed", { kind: ReaderKind.ClockAtLeast, metric_account: EPOCHS, target: 1_215n });
    expect(epoch.head).toContain("YES if epoch 1215 starts at or before");
    expect(epoch.proof.value).toBe(epoch.data.chain.epoch);
    const ask = { kind: "ClockAtLeast", direction: "Above", feedIdHex: null, priceExponent: 0 };
    expect(questionOf({ ...ask, target: "530000000", metricAccount: CLOCK })).toBe(
      "The network reaches slot 530,000,000?",
    );
    expect(questionOf({ ...ask, target: "1215", metricAccount: EPOCHS })).toBe("Epoch 1215 starts?");
  });

  test("a stake-share campaign: at least P% of the stake in its epoch, and who can move it", async () => {
    const vote = setFixture(w.client, "vote-mainnet-top").address;
    const share = await page("closed", {
      kind: ReaderKind.StakeShareAtLeast,
      metric_account: vote,
      target: 325n,
      epoch: 1_214n,
    });
    expect(share.head).toContain(MANIPULABLE["anyone-with-money"].en);
    expect(share.head).toContain("holds at least 3.25% of the network's active stake in epoch 1214");
    const ask = { kind: "StakeShareAtLeast", direction: "Above", feedIdHex: null, priceExponent: 0, epoch: "1214" };
    expect(questionOf({ ...ask, target: "300", metricAccount: vote })).toBe(
      `Validator ${vote.slice(0, 4)}…${vote.slice(-4)} holds at least 3% of the stake in epoch 1214?`,
    );
  });

  test("a Clock void's observed slot is never shown as the value read; a price void's still is", async () => {
    const voided = { outcome: Outcome.Void, void_reason: VoidReason.MissedWindow, observed_value: 524_000_123n };
    const clock = await page("review", { ...voided, kind: ReaderKind.ClockAtLeast, metric_account: CLOCK, target: 9n });
    expect(clock.card).toContain(STATES.voidRead);
    expect(clock.card).not.toContain(STATES.valueRead);
    expect(clock.card).not.toContain("524,000,123");
    const { id } = await injectState(w, "review", voided);
    const price = await loadCampaignPage(createSolanaRpc(chain.url), id, null);
    const proof = proofOf(price!.campaign, price!.metric, price!.chain);
    expect(text(render(StatePanel, { data: price, proof, entriesTaken: true, note: null }))).toContain(
      STATES.valueRead,
    );
  });

  test("the re-check commands: the Clock by getEpochInfo, a share by getVoteAccounts", () => {
    const at = { account: "V", campaign: "C", rpcUrl: "https://api.devnet.solana.com", cluster: "devnet" };
    const [clock, share] = (["clock", "stake-share"] as const).map((kind) => recheckCommands({ ...at, kind }));
    expect([clock[0].text, clock[1].text]).toEqual([
      expect.stringContaining('"getEpochInfo"'),
      expect.stringContaining("solana epoch-info"),
    ]);
    expect([share[0].text, share[1].text]).toEqual([
      expect.stringContaining('"getVoteAccounts"'),
      expect.stringContaining("solana validators"),
    ]);
  });

  test("the manipulable notice on K1, K2, K5 and K7 since the founder's answer, and on kinds 3, 4 and 10", () => {
    const notice = (kind: ReaderKind) => text(render(ManipulableNote, { kind }));
    const K = ReaderKind;
    for (const kind of [
      K.SupplyAtMost,
      K.DammV2LockedAtLeast,
      K.DbcGraduated,
      K.PoolPriceAverage,
      K.StakeShareAtLeast,
    ]) {
      expect([kind, notice(kind).trim()]).toEqual([kind, MANIPULABLE["anyone-with-money"].en]);
    }
    for (const kind of [K.StakePoolTvlAtLeast, K.StakeAtLeast])
      expect(notice(kind)).toContain(MANIPULABLE["anyone-with-money"].en);
    for (const kind of [K.PriceTouch, K.PriceAtClose, K.CheckinMirror]) expect(notice(kind).trim()).toBe("");
    expect(notice(K.ClockAtLeast).trim()).toBe(SITE_WORDS.clock.en);
  });

  test("ExponentChanged's void sentence, exactly as the founder confirmed it, without a cause", () => {
    // FD 2026-11-24: no need to say the cause is Brot's (the founder's words, in translation).
    const en =
      "The price feed changed its scale between the start and the end of the question, so the two prices can't be compared.";
    const pt =
      "O feed de preço mudou de escala entre o início e o fim da pergunta, então os dois preços não podem ser comparados.";
    expect([EXPONENT_CHANGED.confirmed, EXPONENT_CHANGED.en, EXPONENT_CHANGED.pt]).toEqual([true, en, pt]);
    expect(VOID_REASON[VoidReason.ExponentChanged]).toBe(en);
  });

  test("a burn campaign's page carries the notice in its header (K1)", async () => {
    const burn = await page("closed", { kind: ReaderKind.SupplyAtMost });
    expect(burn.head).toContain(MANIPULABLE["anyone-with-money"].en);
    expect(burn.head).toContain(CREATOR_NOTICE);
  });
});
