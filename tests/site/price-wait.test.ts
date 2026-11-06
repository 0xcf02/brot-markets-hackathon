/**
 * Purpose: the creation box's wait for Pyth's SOL/USD price and the credit opening's button (2026-11-05, the demo that
 *          met a disabled button alone): the price's age is said only when the program would refuse it (past
 *          `max_price_age`), in minutes and seconds, with the devnet cadence and the page's own re-check; every other
 *          issue keeps its words. With a Levain credit, the preview's and the phone bar's button stay on screen, lead
 *          to the credit's own button, and the credit sheet says its reason beside a disabled button.
 *          Filter: `bun test tests/ -t "opening waits for the price"`.
 * Version: 0.1.0
 * Sprint:  outside the roadmap (Ronaldo, 2026-11-05)
 *
 * The components are imported by a computed path, as in panels-render.test.ts.
 */
import { readFileSync } from "node:fs";
import { beforeAll, describe, expect, test } from "bun:test";

import { hexToBytes, PYTH_RECEIVER_ID, SOL_USD_FEED_HEX, type FetchedAccount } from "@brot/sdk/read";

import { DEVNET_PRICE_CADENCE } from "../../app/lib/pyth-cadence";
import type { BoxCheck } from "../../app/features/open-campaign/check";
import { REFUSALS } from "../../app/features/open-campaign/copy-refusals";
import { CREDIT } from "../../app/features/open-campaign/copy-v5";
import { EMPTY_DRAFT } from "../../app/features/open-campaign/draft";
import { ageText, issueText, solUsdWait, type WaitWorld } from "../../app/features/open-campaign/price-wait";
import { PRICE_OFFSETS } from "../brot/setup";

const NOW = 1_793_895_705n;
const MAX_AGE = 120;

/** The captured devnet SOL/USD account, published `age` seconds before NOW. */
function solUsdAt(age: bigint): FetchedAccount {
  const data = new Uint8Array(readFileSync("tests/fixtures/pyth-sol-usd-devnet.bin"));
  new DataView(data.buffer).setBigInt64(PRICE_OFFSETS.publishTime, NOW - age, true);
  return { address: "7AviUf9nM4PBEq8LTaxMgk2RCb5cEXrCEuGSAJWvNhrN", owner: PYTH_RECEIVER_ID, data };
}

const worldAt = (age: bigint | null, maxPriceAge = MAX_AGE): WaitWorld => ({
  config: { params: { maxPriceAge, solUsdFeedId: hexToBytes(SOL_USD_FEED_HEX) } },
  solUsd: age === null ? null : solUsdAt(age),
  clock: { unixTimestamp: NOW },
});

describe("opening waits for the price", () => {
  test("the SOL/USD price's age only when the program would refuse it", () => {
    expect(solUsdWait(worldAt(30n))).toBeNull();
    expect(solUsdWait(worldAt(120n))).toBeNull();
    expect(solUsdWait(worldAt(121n))).toEqual({ ageSecs: 121n, maxAgeSecs: 120 });
    expect(solUsdWait(worldAt(234n))).toEqual({ ageSecs: 234n, maxAgeSecs: 120 });
    // The admin's 300 s: the same five-minute-old price is fresh again.
    expect(solUsdWait(worldAt(234n, 300))).toBeNull();
    expect(solUsdWait(worldAt(null))).toBeNull();
    expect(solUsdWait(null)).toBeNull();
    // Another feed's bytes at the SOL/USD slot: unreadable here, so the generic words stay.
    const wrong = { ...worldAt(234n), config: { params: { maxPriceAge: MAX_AGE, solUsdFeedId: new Uint8Array(32) } } };
    expect(solUsdWait(wrong)).toBeNull();
  });

  test("an age in minutes and seconds", () => {
    expect(ageText(45)).toBe("45 s");
    expect(ageText(120)).toBe("2 min");
    expect(ageText(234n)).toBe("3 min 54 s");
    expect(ageText(-3)).toBe("0 s");
  });

  test("the stale price's words: its age, the limit, the cadence, the page's re-check; other issues unchanged", () => {
    const stale = REFUSALS.SolUsdStale!;
    expect(stale.tag).toBe("Waiting for Pyth's price");
    const generic = stale.text({ owner: "", kind: "", phrase: "" });
    expect(generic).toStartWith("Pyth's SOL/USD price is older than the program accepts.");
    expect(generic).toContain(DEVNET_PRICE_CADENCE);
    expect(generic).toContain("turns the button on by itself");
    const wait = solUsdWait(worldAt(234n));
    const said = issueText({ text: generic, refusal: "SolUsdStale" }, wait);
    expect(said).toContain("it is 3 min 54 s old, and the program takes it up to 2 min old");
    expect(issueText({ text: generic, refusal: "SolUsdStale" }, null)).toBe(generic);
    expect(issueText({ text: "Pick an asset.", refusal: undefined }, wait)).toBe("Pick an asset.");
    expect(REFUSALS.PriceStale!.text({ owner: "", kind: "", phrase: "" })).toContain(DEVNET_PRICE_CADENCE);
  });
});

describe("opening waits for the price: the credit's button", () => {
  const site = (path: string) => `${import.meta.dir}/../../app/${path}`;
  let render: (component: unknown, props: Record<string, unknown>) => string;
  let OpenAction: unknown;
  let CreditOpen: unknown;
  beforeAll(async () => {
    const react = await import(site("node_modules/react/index.js"));
    const server = await import(site("node_modules/react-dom/server.node.js"));
    // The credit sheet reads the wallet's context: a disconnected one, so the adapter warns of no missing provider.
    const adapter = await import(site("node_modules/@solana/wallet-adapter-react/lib/esm/index.js"));
    const disconnected = { publicKey: null, connected: false, sendTransaction: async () => "" };
    render = (component, props) =>
      server.renderToStaticMarkup(
        react.createElement(
          adapter.WalletContext.Provider,
          { value: disconnected },
          react.createElement(component, props),
        ),
      );
    OpenAction = (await import(site("features/open-campaign/open-action.tsx"))).OpenAction;
    CreditOpen = (await import(site("features/open-campaign/credit-open.tsx"))).CreditOpen;
  });
  const draft = { ...EMPTY_DRAFT, credit: true };
  const waiting = {
    draft,
    issues: [{ place: "box", level: "block", text: "stale", tag: "Waiting for Pyth's price", refusal: "SolUsdStale" }],
    priceExponent: null,
    choice: null,
    args: null,
    verdict: null,
    quote: null,
    total: 7_564_040n,
    maxTotal: 7_564_040n,
  } as unknown as BoxCheck;
  const ready = { ...waiting, issues: [], verdict: { ok: true } } as unknown as BoxCheck;
  const wallet = { installed: true, connecting: false, connectInstalled: () => {} };
  const action = (check: BoxCheck, bar: boolean) =>
    render(OpenAction, {
      check,
      draft,
      connected: true,
      wallet,
      preparing: false,
      onReview: () => {},
      bar,
      credit: true,
    });

  test("the preview and the phone bar keep the total and a button, leading to the credit's own", () => {
    for (const bar of [false, true]) {
      expect(action(waiting, bar)).toContain("Waiting for Pyth&#x27;s price");
      expect(action(waiting, bar)).toContain("0.00756404 SOL");
      expect(action(ready, bar)).toContain(CREDIT.go);
    }
  });

  test("the credit sheet says why its button is off, beside it", () => {
    const props = { check: waiting, draft, accounts: null, gridSecs: null, onSent: () => {}, onOpened: () => {} };
    const off = render(CreditOpen, { ...props, reason: "Pyth's SOL/USD price is 3 min 54 s old" });
    expect(off).toContain('id="credit-open"');
    expect(off).toContain('data-testid="credit-reason"');
    expect(off).toContain("3 min 54 s old");
    expect(render(CreditOpen, { ...props, reason: null })).not.toContain("credit-reason");
  });
});
