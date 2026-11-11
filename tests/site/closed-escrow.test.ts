/**
 * Purpose: a closed campaign's own page shows the wallet's USDC still owed, as My entries does, whatever the USDC
 *          switch says (Sprint 37 lane s37c and its fix round [FD 2026-10-31, Ronaldo: owed USDC is always shown];
 *          app/features/campaign-page/closed-escrow.tsx, missing-page.tsx): with a wallet connected the view renders the
 *          owed lines (escrow-lines.tsx, which render nothing until an escrow is found) and no switch is read; with no
 *          wallet, nothing; the closed page renders its settled notice. Filter: `bun test tests/ -t "closed campaign's
 *          USDC"`.
 * Version: 0.2.0 (the fix round: shown with USDC off)
 * Sprint:  37 (V1 switch-on), lane s37c
 *
 * The components are imported by a computed path, so the tests' typecheck does not follow them into the site's TSX.
 */
import { beforeAll, describe, expect, test } from "bun:test";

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
  parts.UsdcOwedLines = (await import(site("features/usdc/escrow-lines.tsx"))).UsdcOwedLines;
});

const WALLET = "8dCZPE6AkzS3k6eWnJh8MgGrDCbsYBqXukvXKPejqzmm";
const CAMPAIGN = "42pr1LLptV4VSRhgK3TVLGE9M8rwyEc9tvAyvnyWhyxA";

describe("a closed campaign's USDC still owed", () => {
  test("looked for with any wallet connected, whatever the switch: the view takes no config at all", () => {
    expect(parts.closedOwedShown(WALLET)).toBe(true);
    expect(parts.closedOwedShown(null)).toBe(false);
    expect(parts.ClosedEscrowView.length).toBe(1);
  });

  test("with USDC off the view still renders the owed lines for the wallet, and nothing without one", () => {
    const view = (wallet: string | null) =>
      parts.ClosedEscrowView({ campaign: CAMPAIGN, wallet, round: 0, onSent: () => {} });
    const lines = view(WALLET);
    expect(lines.type).toBe(parts.UsdcOwedLines);
    expect(lines.props).toMatchObject({ campaign: CAMPAIGN, wallet: WALLET, owed: false });
    expect(view(null)).toBeNull();
    // Before an escrow is found the lines render nothing: no empty box on a page with nothing owed.
    expect(render(parts.UsdcOwedLines, lines.props)).toBe("");
  });

  test("the closed page renders its settled notice", () => {
    const page = render(parts.MissingCampaign, { closed: true, idParam: "7", id: 7n, wallet: WALLET });
    expect(page).toContain("This campaign is settled");
  });
});
