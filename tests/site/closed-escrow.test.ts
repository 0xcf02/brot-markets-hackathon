/**
 * Purpose: a closed campaign's own page shows the wallet's USDC still owed, as My entries does (Sprint 37 lane s37c;
 *          app/features/campaign-page/closed-escrow.tsx, missing-page.tsx), and hides it while the USDC switch is off,
 *          as every USDC screen is: shown only with a wallet connected and the switch on; the view renders nothing
 *          otherwise, and the closed campaign's page renders without it before the config is read.
 *          Filter: `bun test tests/ -t "closed campaign's USDC"`.
 * Version: 0.1.0
 * Sprint:  37 (V1 switch-on), lane s37c
 *
 * The components are imported by a computed path, so the tests' typecheck does not follow them into the site's TSX.
 */
import { beforeAll, describe, expect, test } from "bun:test";
import { FEATURES, type GlobalConfig } from "@brot/sdk/read";

const site = (path: string) => `${import.meta.dir}/../../app/${path}`;
type Render = (component: unknown, props: Record<string, unknown>) => string;
let render: Render;
const parts: Record<string, any> = {};

beforeAll(async () => {
  const react = await import(site("node_modules/react/index.js"));
  const server = await import(site("node_modules/react-dom/server.node.js"));
  render = (component, props) => server.renderToStaticMarkup(react.createElement(component, props));
  Object.assign(parts, await import(site("features/campaign-page/closed-escrow.tsx")));
  parts.MissingCampaign = (await import(site("features/campaign-page/missing-page.tsx"))).MissingCampaign;
});

const configWith = (featuresEnabled: number) => ({ switches: { featuresEnabled, kindsEnabled: 0 } }) as GlobalConfig;
const WALLET = "8dCZPE6AkzS3k6eWnJh8MgGrDCbsYBqXukvXKPejqzmm";
const CAMPAIGN = "42pr1LLptV4VSRhgK3TVLGE9M8rwyEc9tvAyvnyWhyxA";

describe("a closed campaign's USDC still owed", () => {
  test("shown only with a wallet and the USDC switch on", () => {
    const on = configWith(63 | FEATURES.usdc);
    expect(parts.closedOwedShown(on, WALLET)).toBe(true);
    expect(parts.closedOwedShown(configWith(63), WALLET)).toBe(false);
    expect(parts.closedOwedShown(null, WALLET)).toBe(false);
    expect(parts.closedOwedShown(on, null)).toBe(false);
  });

  test("the view renders nothing while the switch is off, and its lines' place once it is on", () => {
    const view = (config: GlobalConfig | null, wallet: string | null) =>
      render(parts.ClosedEscrowView, { config, campaign: CAMPAIGN, wallet });
    expect(view(configWith(63), WALLET)).toBe("");
    expect(view(null, WALLET)).toBe("");
    expect(view(configWith(63 | FEATURES.usdc), null)).toBe("");
    expect(view(configWith(63 | FEATURES.usdc), WALLET)).toContain('data-testid="closed-escrow"');
  });

  test("the closed page renders its settled notice, and no owed lines before the config is read", () => {
    const page = render(parts.MissingCampaign, { closed: true, idParam: "7", id: 7n, wallet: WALLET });
    expect(page).toContain("This campaign is settled");
    expect(page).not.toContain("closed-escrow");
  });
});
