/**
 * Purpose: the site's USDC screens and the co-creator opening stay hidden while their switches are off (Sprint 37b):
 *          the creation box offers SOL alone and no co-creator fields, a stale draft is stopped, a USDC campaign's
 *          entry panel is replaced by a line, and with the switches on both show (each currency with its logo since
 *          2026-11-13). Then the pure parts: an amount in
 *          USDC parsed and written back exactly, the KOL's split (70% by default, 0 to 10,000 bps), the co-creator link
 *          carried in the fragment and read back, the recorder off the co-creator's page, and a payout in the campaign's
 *          currency. Filter: `bun test tests/ -t "site in USDC and co-creators"`. Needs the SBF build.
 * Version: 0.0.2 (the currencies' logos; 0.0.1, Sprint 37b)
 * Sprint:  37b (the site in USDC and the co-creator opening, switched off)
 *
 * The components are imported by a computed path, so the tests' typecheck does not follow them into the site's TSX.
 */
import { beforeAll, describe, expect, test } from "bun:test";
import {
  appendTransactionMessageInstruction,
  compileTransaction,
  createTransactionMessage,
  generateKeyPairSigner,
  getTransactionEncoder,
  partiallySignTransaction,
  pipe,
  setTransactionMessageFeePayerSigner,
  setTransactionMessageLifetimeUsingBlockhash,
  type Blockhash,
} from "@solana/kit";
import { Currency, FEATURES, Tier, type GlobalConfig } from "@brot/sdk/read";
import { buildNonceAdvance } from "@brot/sdk/tx";

import {
  bpsOf,
  coCreatorOf,
  DEFAULT_KOL_BPS,
  DEFAULT_KOL_PCT,
  splitText,
} from "../../app/features/co-creator/co-draft";
import { COSIGN_PATH, cosignLink, fromFragment } from "../../app/features/co-creator/cosign-link";
import { YOURS } from "../../app/features/campaign-page/copy-states";
import { v5Issues } from "../../app/features/open-campaign/check-v5";
import { EMPTY_DRAFT, choiceOf } from "../../app/features/open-campaign/draft";
import { exactOf, moneyOf, parseUsdc, shown, usdc2, usdcText } from "../../app/features/usdc/money";
import { coCreatorsOn, entryOffered, usdcOn } from "../../app/features/usdc/switches";
import { openedCampaign } from "../brot/flows";
import { openingWorld } from "../brot/opening";
import { inputsOf } from "./support";

const site = (path: string) => `${import.meta.dir}/../../app/${path}`;
type Render = (component: unknown, props: Record<string, unknown>) => string;
let render: Render;
const parts: Record<string, unknown> = {};

beforeAll(async () => {
  const react = await import(site("node_modules/react/index.js"));
  const server = await import(site("node_modules/react-dom/server.node.js"));
  render = (component, props) => server.renderToStaticMarkup(react.createElement(component, props));
  parts.CurrencyChoice = (await import(site("features/usdc/currency-choice.tsx"))).CurrencyChoice;
  parts.CoCreatorFields = (await import(site("features/co-creator/co-creator-fields.tsx"))).CoCreatorFields;
  parts.CampaignEntry = (await import(site("features/usdc/campaign-entry.tsx"))).CampaignEntry;
  parts.measured = (await import(site("components/umami-recorder.tsx"))).measured;
});

/** The world's config with its features set to `features`. */
async function world(features: number) {
  const w = await openingWorld();
  const { campaign } = await openedCampaign(w, w.creator);
  const i = await inputsOf(w, campaign);
  const config: GlobalConfig = { ...i.config, switches: { ...i.config.switches, featuresEnabled: features } };
  return { w, i, config };
}
const OFF = 63;
const ON = 63 | FEATURES.usdc | FEATURES.coCreator;

describe("site in USDC and co-creators", () => {
  test("with the switches off, no USDC or co-creator entry point shows, and a stale draft is stopped", async () => {
    const { w, i, config } = await world(OFF);
    expect([usdcOn(config), coCreatorsOn(config)]).toEqual([false, false]);
    const props = { draft: EMPTY_DRAFT, setDraft: () => undefined, config };
    expect(render(parts.CurrencyChoice, props)).toBe("");
    expect(render(parts.CoCreatorFields, props)).toBe("");
    const usdcCampaign = { ...i.campaign, currency: Currency.Usdc };
    expect(entryOffered(usdcCampaign, config)).toBe(false);
    expect(entryOffered(i.campaign, config)).toBe(true);
    const page = { campaign: usdcCampaign, config, address: "x" };
    const html = render(parts.CampaignEntry, {
      data: page,
      proof: {},
      sentence: "",
      prefill: {},
      onChange: () => undefined,
    });
    expect(html).toContain('data-testid="usdc-closed"');
    expect(html).not.toContain("en-panel");
    const base = {
      config,
      now: i.chain.unixTimestamp,
      tier: Tier.Loaf,
      deadlineAt: null,
      duplicate: null,
      credits: null,
    };
    const stale = { ...EMPTY_DRAFT, currency: "usdc" as const, coCreator: { address: w.team.address, pct: "70" } };
    expect(v5Issues({ ...base, wallet: w.creator.address, draft: stale }).map((x) => x.tag)).toEqual([
      "Currency closed",
      "Co-creators off",
    ]);
  });

  test("with the switches on, the box offers USDC and a co-creator, and a USDC choice carries both", async () => {
    const { config } = await world(ON);
    const props = { draft: EMPTY_DRAFT, setDraft: () => undefined, config };
    const choice = render(parts.CurrencyChoice, props);
    expect(choice).toContain('data-testid="currency-choice"');
    expect(choice).toContain("USDC");
    // Each side with its coin's logo (2026-11-13, the founder on the live /open).
    expect(choice).toContain('src="/img/tokens/sol.png"');
    expect(choice).toContain('src="/img/tokens/usdc.png"');
    expect(render(parts.CoCreatorFields, props)).toContain('data-testid="co-creator-fields"');
    const kol = (await generateKeyPairSigner()).address;
    const draft = {
      ...EMPTY_DRAFT,
      feedHex: "e62df6c8b4a85fe1a67db44dc12de5db330f7ac66b72dc658afedf0f4a415b43",
      target: "100000",
      currency: "usdc" as const,
      coCreator: { address: kol, pct: DEFAULT_KOL_PCT },
    };
    const made = choiceOf(draft, { priceExponent: -8, chainNow: 1_800_000_000n, isTeam: false });
    expect(made.ok && made.choice).toMatchObject({
      currency: Currency.Usdc,
      coCreator: { address: kol, shareBps: 7_000 },
    });
    const bad = choiceOf(
      { ...draft, coCreator: { address: kol, pct: "100.01" } },
      { priceExponent: -8, chainNow: 1n, isTeam: false },
    );
    expect(bad.ok === false && bad.missing).toContain("co");
  });

  test("USDC amounts are parsed and written back exactly, and a payout names its currency", () => {
    expect(parseUsdc("12.5")).toBe(12_500_000n);
    expect(parseUsdc("0,000001")).toBe(1n);
    expect([parseUsdc("1.0000001"), parseUsdc("-1"), parseUsdc("1e3"), parseUsdc("0")]).toEqual([
      null,
      null,
      null,
      null,
    ]);
    expect(usdcText(12_500_000n)).toBe("12.5");
    expect([usdc2(12_345_678n), usdc2(12_345_678n, "up")]).toEqual(["12.34", "12.35"]);
    expect(shown(2_500_000n, "USDC")).toBe("2.50 USDC");
    expect(moneyOf(Currency.Usdc)).toBe("USDC");
    expect(YOURS.received(exactOf(900_000_000n, "USDC"), "USDC")).toBe("Received: 900 USDC");
    expect(YOURS.received("0.5")).toBe("Received: 0.5 SOL");
  });

  test("the co-creator's split: 70% by default, typed in % from 0 to 100, both parts said", () => {
    expect([DEFAULT_KOL_BPS, bpsOf(DEFAULT_KOL_PCT)]).toEqual([7_000, 7_000]);
    expect([bpsOf("0"), bpsOf("100"), bpsOf("100.01"), bpsOf("7.5"), bpsOf("33,33"), bpsOf("")]).toEqual([
      0,
      10_000,
      null,
      750,
      3_333,
      null,
    ]);
    expect(splitText(7_000)).toEqual({ kol: "70", project: "30" });
    expect(coCreatorOf({ coCreator: null })).toBeUndefined();
    expect(coCreatorOf({ coCreator: { address: "not a wallet", pct: "70" } })).toBeNull();
  });

  test("the co-creator link carries the half-signed opening in its fragment, and the app's routes are not measured", async () => {
    const creator = await generateKeyPairSigner();
    const ix = await buildNonceAdvance({ creator });
    const message = pipe(
      createTransactionMessage({ version: 0 }),
      (m) => setTransactionMessageFeePayerSigner(creator, m),
      (m) =>
        setTransactionMessageLifetimeUsingBlockhash(
          { blockhash: "11111111111111111111111111111111" as Blockhash, lastValidBlockHeight: 1n },
          m,
        ),
      (m) => appendTransactionMessageInstruction(ix, m),
    );
    const half = await partiallySignTransaction([creator.keyPair], compileTransaction(message));
    const wire = new Uint8Array(getTransactionEncoder().encode(half));
    const link = cosignLink("https://brot.markets", "/dev0x", wire);
    const url = new URL(link);
    expect(url.pathname).toBe(`/dev0x${COSIGN_PATH}`);
    expect(url.search).toBe("");
    const back = fromFragment(url.hash);
    expect(back?.messageBytes).toEqual(half.messageBytes);
    expect(back?.signatures[creator.address]).toEqual(half.signatures[creator.address]);
    expect(fromFragment("")).toBeNull();
    expect(fromFragment("#b9.AAAA")).toBeNull();
    // FD 2026-10-31: Umami only on the pages the policy names (/welcome, the landing's), never on the app's routes.
    const measured = parts.measured as (path: string | null) => boolean;
    const routes = ["/open/cosign", "/open", "/c/7", "/my-entries", "/fees", "/"];
    expect(routes.map(measured)).toEqual(routes.map(() => false));
    expect(measured("/welcome")).toBe(true);
  });
});
