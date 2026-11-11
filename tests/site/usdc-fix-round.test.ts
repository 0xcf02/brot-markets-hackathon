/**
 * Purpose: the site's part of Sprint 37b's fix round: /open/cosign and the fee page's USDC line render nothing while
 *          their switch is off (red team 7, coordinator 5); the link's fragment is taken once and stripped (privacy
 *          M1), a malformed one is a bad link (red team 8); the co-signer's words follow the review's first failed
 *          check; a credit's opening drops a hidden co-creator (coordinator 7) and, since 2026-11-11, keeps its USDC
 *          currency (the founders' decision 3); every amount in its
 *          campaign's currency, totals per currency and a USDC campaign changing no SOL figure (FD 2026-10-31,
 *          coordinator 1, red team 4). Filter: `bun test tests/ -t "site's fix round"`. Needs the SBF build.
 * Version: 0.0.1
 * Sprint:  37b (the fix round)
 *
 * The components are imported by a computed path, so the tests' typecheck does not follow them into the site's TSX.
 */
import { beforeAll, describe, expect, test } from "bun:test";
import { Currency, FEATURES, type GlobalConfig } from "@brot/sdk/read";

import { arrange, DEFAULT_FILTERS } from "../../app/features/campaigns/arrange";
import { toCard } from "../../app/features/campaigns/model";
import { fromFragment, sameBytes, takeFragment } from "../../app/features/co-creator/cosign-link";
import { perCurrency, type Row } from "../../app/features/my-entries/model";
import { NOTHING } from "../../app/features/my-entries/received";
import { usdcFigures } from "../../app/features/my-campaigns/usdc-figures";
import { EMPTY_DRAFT, choiceOf } from "../../app/features/open-campaign/draft";
import type { Campaign } from "../../app/lib/api-client";
import { openedCampaign } from "../brot/flows";
import { openingWorld } from "../brot/opening";
import { inputsOf } from "./support";

const site = (path: string) => `${import.meta.dir}/../../app/${path}`;
type Render = (component: unknown, props: Record<string, unknown>) => string;
let render: Render;
const parts: Record<string, any> = {};

beforeAll(async () => {
  const react = await import(site("node_modules/react/index.js"));
  const server = await import(site("node_modules/react-dom/server.node.js"));
  render = (component, props) => server.renderToStaticMarkup(react.createElement(component, props));
  parts.cosign = await import(site("features/co-creator/cosign-page.tsx"));
  parts.fee = await import(site("features/usdc/usdc-fee-note.tsx"));
});

async function configWith(features: number): Promise<GlobalConfig> {
  const w = await openingWorld();
  const { campaign } = await openedCampaign(w, w.creator);
  const { config } = await inputsOf(w, campaign);
  return { ...config, switches: { ...config.switches, featuresEnabled: features } };
}

const USD = 1_000_000n;
const row = (campaign: string, money: "SOL" | "USDC", owed: bigint): Row =>
  ({ campaign, money, payout: { kind: "owed", amount: owed }, opener: null, isCreator: false }) as unknown as Row;

describe("site's fix round", () => {
  test("/open/cosign and the fee page's USDC line render nothing while their switch is off, and show with it on", async () => {
    const off = await configWith(63);
    expect(render(parts.cosign.CosignView, { config: off })).toBe("");
    expect(render(parts.fee.UsdcFeeNoteView, { config: off })).toBe("");
    const on = { ...off, switches: { ...off.switches, featuresEnabled: 63 | FEATURES.usdc | FEATURES.coCreator } };
    expect(render(parts.fee.UsdcFeeNoteView, { config: on })).toContain('data-testid="usdc-fee-note"');
  });

  test("the fragment is taken once and stripped from the address bar; a malformed one is a bad link", () => {
    const calls: string[] = [];
    const win = {
      location: { hash: "#b1.AAAA", pathname: "/dev0x/open/cosign", search: "" },
      history: { state: { k: 1 }, replaceState: (_s: unknown, _u: string, url: string) => calls.push(url) },
    };
    expect(takeFragment(win)).toBe("#b1.AAAA");
    expect(calls).toEqual(["/dev0x/open/cosign"]);
    expect(fromFragment("#b1.%E0%A4%A")).toBeNull();
    expect(fromFragment("#%")).toBeNull();
    expect([
      sameBytes(Uint8Array.of(1, 2), Uint8Array.of(1, 2)),
      sameBytes(Uint8Array.of(1, 2), Uint8Array.of(1, 3)),
    ]).toEqual([true, false]);
  });

  test("the co-signer reads the first check that failed, and 'ok' only when all passed", () => {
    const verdictOf = parts.cosign.verdictOf as (r: unknown, w: string | null) => string;
    const base = {
      opening: {},
      nonceCurrent: true,
      creatorSigned: true,
      timely: true,
      summary: { trusted: true },
      simulation: { ok: true },
    };
    expect(verdictOf(base, "w")).toContain("Everything checks");
    expect(verdictOf({ ...base, opening: null }, "w")).toContain("do not sign");
    expect(verdictOf({ ...base, timely: false }, "w")).toContain("too close to its deadline");
    expect(verdictOf({ ...base, nonceCurrent: false }, "w")).toContain("can no longer be signed");
    expect(verdictOf(base, null)).toContain("Connect");
  });

  // 2026-11-11: a credit opening may be in USDC (the founders' decision 3), so the currency is kept; the co-creator
  // (CO_CREATOR, off) is still dropped.
  test("a credit's opening keeps its USDC currency and drops a hidden co-creator", () => {
    const draft = {
      ...EMPTY_DRAFT,
      feedHex: "e62df6c8b4a85fe1a67db44dc12de5db330f7ac66b72dc658afedf0f4a415b43",
      target: "100000",
      credit: true,
      currency: "usdc" as const,
      coCreator: { address: "11111111111111111111111111111112", pct: "70" },
    };
    const made = choiceOf(draft, { priceExponent: -8, chainNow: 1_800_000_000n, isTeam: false });
    expect(made.ok).toBe(true);
    expect(made.ok && [made.choice.currency, made.choice.coCreator]).toEqual([Currency.Usdc, undefined]);
    // A SOL credit opening names no currency, as before.
    const sol = choiceOf({ ...draft, currency: "sol" }, { priceExponent: -8, chainNow: 1_800_000_000n, isTeam: false });
    expect(sol.ok && sol.choice.currency).toBeUndefined();
  });

  test("totals are kept per currency: a USDC campaign changes no SOL figure", () => {
    const rows = [row("a", "SOL", 2n * 10n ** 9n), row("b", "USDC", 40n * USD)];
    const received = new Map([
      ["a", { ...NOTHING, asBaker: 10n ** 9n }],
      ["b", { ...NOTHING, asBaker: 25n * USD }],
    ]);
    const solOnly = perCurrency([rows[0]], new Map([["a", received.get("a")!]]));
    const both = perCurrency(rows, received);
    expect(both.sol).toEqual(solOnly.sol);
    expect(both.usdc).toEqual({ received: 25n * USD, waiting: 40n * USD });
    expect(usdcFigures([rows[0]]).campaigns).toBe(0);
    const listed = (address: string, pot: string, currency?: string) =>
      ({
        address,
        id: "1",
        pool_yes: pot,
        pool_no: "0",
        prize_lamports: "0",
        currency,
        entries_close_at: null,
        deadline_at: null,
        review_ends_at: null,
        resolved_at: null,
        target: null,
        opens_at: null,
        status: "Open",
        outcome: "Unresolved",
        feed_id: "00".repeat(32),
        state: "open",
        kind: "PriceTouch",
        direction: "Above",
        price_exponent: -8,
        metric_account: address,
        creator: "c",
        creator_is_team: false,
        entries_count: 1,
        fee_bps: 1_000,
        one_sided_fee_bps: 0,
        creator_share_bps: 100,
      }) as unknown as Campaign;
    const usdcCard = toCard(listed("u", String(1_000n * USD), "USDC"), 1n);
    const solCard = toCard(listed("s", String(2n * 10n ** 9n)), 1n);
    expect([usdcCard.money, solCard.money]).toEqual(["USDC", "SOL"]);
    // Sorting by pot compares within a currency, so 1,000 USDC never outranks 2 SOL as 10^9 against 2·10^9.
    expect(arrange([usdcCard, solCard], { ...DEFAULT_FILTERS, sort: "pot" }, new Set()).map((c) => c.money)).toEqual([
      "SOL",
      "USDC",
    ]);
  });
});
