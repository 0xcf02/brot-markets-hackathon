/**
 * Purpose: the campaign page of kinds 11 to 15, 17 and 18 (QUESTION-FORMATS-SPEC 1.0.8 sections 3.3 and 7.9; Sprint 55's page for the house demonstrations
 *          of Sprints 53 and 54), rendered with the site's React on the server from the account the page's own loader reads: each kind's proof
 *          (the counter its reader reads from the REAL captured bytes: a DAMM v2 pool's protocol fees, the older AMM's locked LP, a CLMM pool's
 *          fees, a pepper_curve curve, a Kamino vault's performance fees, the hub's burned total), its sentence and rule in the page's header with the
 *          demonstration line, its re-check request at the reader's offsets, and the guard of a kind the site does not draw (kind 16, closed): an empty
 *          state, never a throw. No manipulable sentence shows (the founders have not confirmed them), and no word the site bars is in a new string.
 *          Needs the SBF build only for the world. Filter: `bun test tests/ -t "the pages of kinds 11 to 18"`.
 * Version: 0.1.0
 * Sprint:  55 (lane qw)
 *
 * The components are imported by a computed path, as tests/site/clock-stake-page.test.ts does.
 */
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { address, createSolanaRpc, type Address } from "@solana/kit";

import * as R from "@brot/sdk/read";
import { ReaderKind } from "@brot/sdk/read";

import {
  counterConditions,
  counterRules,
  QUESTION_COUNTER_NAMES,
} from "../../app/features/campaign-page/copy-question-kinds";
import { hasPage, isRenderedQuestionKind, KIND_OF } from "../../app/features/campaign-page/kind-names";
import { loadCampaignPage } from "../../app/features/campaign-page/load";
import { proofOf } from "../../app/features/campaign-page/proof";
import {
  QUESTION_CARD,
  QUESTION_DECODE,
  QUESTION_LINE,
  QUESTION_SLICE,
} from "../../app/features/campaign-page/question-kind-facts";
import { recheckCommands } from "../../app/features/campaign-page/recheck-commands";
import { questionOf } from "../../app/features/campaigns/sentence";
import { openingWorld, type OpeningWorld } from "../brot/opening";
import { setFixture } from "../brot/readers";
import { startFakeChain, type FakeChain } from "./fake-chain";
import { injectState } from "./state-world";

const site = (path: string) => `${import.meta.dir}/../../app/${path}`;
type Render = (component: unknown, props: Record<string, unknown>) => string;
let render: Render;
let CampaignHeader: unknown;
let w: OpeningWorld;
let chain: FakeChain;
const RAYDIUM = address("devi51mZmdwUJGU9hjN27vEz64Gps7uUefqxg27EAtH");

beforeAll(async () => {
  const react = await import(site("node_modules/react/index.js"));
  const server = await import(site("node_modules/react-dom/server.node.js"));
  render = (component, props) => server.renderToStaticMarkup(react.createElement(component, props));
  CampaignHeader = (await import(site("features/campaign-page/campaign-header.tsx"))).CampaignHeader;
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

/** A campaign of `kind` on the real captured account `fixture`, read back as the page reads it. */
async function page(kind: ReaderKind, fixture: string, target: bigint, owner?: Address) {
  const at = setFixture(w.client, fixture, owner ? { owner } : {});
  const { id } = await injectState(w, "closed", {
    kind,
    metric_account: at.address,
    target,
    feed_id: new Uint8Array(32),
    price_exponent: 0,
  });
  const data = await loadCampaignPage(createSolanaRpc(chain.url), id, null);
  if (!data) throw new Error("no page");
  const proof = proofOf(data.campaign, data.metric, data.chain);
  return { at, data, proof, head: text(render(CampaignHeader, { data, proof, sentence: "?" })) };
}

describe("the pages of kinds 11 to 18", () => {
  const KIND = ReaderKind;
  test("kind 11, a pool's protocol fees: the counter it reads, its rule and its demonstration line", async () => {
    const p = await page(KIND.DammV2FeesAtLeast, "damm-sol-usdc", 5_000_000_000n);
    expect(p.proof.kind).toBe("damm-fees");
    expect(p.proof.value).toBe(R.dammSolProtocolFees(R.DAMM_V2_PROGRAM_ID, p.at.data));
    expect(p.head).toContain("has booked at least 5.0000 SOL in protocol fees on its wrapped-SOL side before");
    expect(p.head).toContain("This is a demonstration: Brot controls this account");
    expect(p.head).not.toContain(R.MANIPULABLE["anyone-with-money"].en);
    const sentence = questionOf({
      kind: "DammV2FeesAtLeast",
      direction: "Above",
      feedIdHex: null,
      priceExponent: 0,
      target: "17000000000",
      metricAccount: p.at.address,
    });
    expect(sentence).toMatch(/^The pool .* books at least 17 SOL in protocol fees\?$/);
  });

  test("kind 12, locked LP on the older AMM: the counter, the unit and the rule", async () => {
    const p = await page(KIND.AmmLockedLpAtLeast, "house-amm-pool-devnet", 2_000_000n);
    expect(p.proof.kind).toBe("amm-locked-lp");
    expect(p.proof.value).toBe(R.ammLockedLp(R.AMM_V1_PROGRAM_ID, p.at.data));
    expect(p.head).toContain("LP units locked before");
    expect(
      questionOf({
        kind: "AmmLockedLpAtLeast",
        direction: "Above",
        feedIdHex: null,
        priceExponent: 0,
        target: "2000000",
        metricAccount: p.at.address,
      }),
    ).toMatch(/has at least 2,000,000 LP units locked\?$/);
  });

  test("kind 13, a CLMM pool's fees on the wrapped-SOL side", async () => {
    const p = await page(KIND.ClmmFeesAtLeast, "pool-clmm-sol-usdc", 1_000_000_000n, RAYDIUM);
    expect(p.proof.kind).toBe("clmm-fees");
    expect(p.proof.value).toBe(R.clmmSolFees(RAYDIUM, p.at.data));
    expect(p.head).toContain("has collected at least 1.0000 SOL in fees on its wrapped-SOL side before");
  });

  test("kind 15, a pepper_curve curve: raised so far, YES only for a curve stamped graduated", async () => {
    const p = await page(KIND.PepperGraduated, "house-pepper-curve-devnet-a", 85_000_000_000n);
    expect(p.proof.kind).toBe("pepper-curve");
    const curve = R.readPepperCurve(R.PEPPER_CURVE_PROGRAM_ID, p.at.data);
    expect([p.proof.value, p.proof.ifReadNow]).toEqual([curve.realSol, R.pepperGraduated(curve) ? "YES" : null]);
    expect(p.head).toContain("graduates by");
    expect(p.head).toContain("Brot does not run");
  });

  test("kind 17, a Kamino vault's performance fees; kind 18, the hub's burned tokens", async () => {
    const v = await page(KIND.KaminoVaultFeesAtLeast, "house-kamino-vault-mainnet-a", 1_000n);
    expect(v.proof.kind).toBe("kamino-vault-fees");
    expect(v.proof.value).toBe(R.kaminoPerformanceFees(R.KAMINO_VAULT_PROGRAM_ID, v.at.data));
    expect(v.head).toContain("has charged at least 1,000 in performance fees before");
    const h = await page(KIND.HubBurnedAtLeast, "house-hub-burnstate-devnet", 2_000_000_000_000n);
    expect(h.proof.kind).toBe("hub-burns");
    expect(h.proof.value).toBe(R.hubBurnedTotal(R.HUB_PROGRAM_ID, h.at.data));
    expect(h.head).toContain("Whoever runs the buyback can move this number");
  });

  test("kind 14: the window is the target, in seconds, and the page reads no value", async () => {
    const p = await page(KIND.DbcGraduatedWithin, "dbc-pool-devnet-curve", 86_400n);
    expect(p.proof.kind).toBe("curve-within");
    expect([p.proof.value, p.proof.ifReadNow]).toEqual([null, null]);
    expect(p.head).toContain("completes within 86,400 s of its launch");
  });

  test("the re-check asks for the reader's own bytes, at the SDK's offsets", () => {
    const ask = (kind: Parameters<typeof recheckCommands>[0]["kind"]) =>
      recheckCommands({ kind, account: "Acct", campaign: "Camp", rpcUrl: "https://rpc.example", cluster: "devnet" })[0]!
        .text;
    expect(ask("damm-fees")).toContain(`"dataSlice":{"offset":${R.DAMM_FEES_AT.protocolA},"length":16}`);
    expect(ask("amm-locked-lp")).toContain(`"dataSlice":{"offset":${R.AMM_LOCKED_LP_AT},"length":8}`);
    expect(ask("hub-burns")).toContain(`"dataSlice":{"offset":${R.HUB_BURN_AT.totalHubBurned},"length":8}`);
    expect(ask("kamino-vault-fees")).not.toContain("dataSlice");
    for (const name of Object.keys(QUESTION_SLICE))
      expect(QUESTION_DECODE[name as keyof typeof QUESTION_DECODE].length).toBeGreaterThan(0);
  });

  test("kind 16 has no page: no name to render, and the empty state, not a throw, in its place", async () => {
    expect(hasPage(KIND.KaminoReserveFeesAtLeast)).toBe(false);
    expect(isRenderedQuestionKind(KIND_OF[KIND.KaminoReserveFeesAtLeast] as string)).toBe(false);
    for (const kind of [11, 12, 13, 14, 15, 17, 18]) expect(hasPage(kind)).toBe(true);
    const { unavailableOf } = await import(site("features/campaign-page/unavailable.tsx"));
    const shown = unavailableOf({
      status: "ready",
      data: { campaign: { kind: KIND.KaminoReserveFeesAtLeast } },
      failed: false,
    });
    expect(text(render((await import(site("components/ui/empty-state.tsx"))).EmptyState, shown.props))).toContain(
      "This campaign has no page here",
    );
    expect(
      unavailableOf({ status: "ready", data: { campaign: { kind: KIND.DammV2FeesAtLeast } }, failed: false }),
    ).toBeNull();
  });

  test("no word the site bars is in a new string, and every rendered kind has its card, rule, line and name", () => {
    const barred = /\b(market|markets|bet|bets|odds|race|over\/under|dead heat|long|short)\b|devnet/i;
    const terms = { name: "Pool A", target: "5 SOL", deadline: "Fri 4 Dec" };
    const strings = [
      ...Object.values(counterRules(terms)),
      ...Object.values(counterConditions(terms)),
      ...Object.values(QUESTION_CARD).flatMap((c) => [c.label, c.long]),
      ...Object.values(QUESTION_DECODE),
      ...Object.values(QUESTION_LINE),
      ...Object.values(QUESTION_COUNTER_NAMES),
    ];
    for (const s of strings) expect([s, barred.test(s)]).toEqual([s, false]);
    expect(Object.keys(QUESTION_CARD).sort()).toEqual(Object.keys(QUESTION_COUNTER_NAMES).sort());
  });
});
