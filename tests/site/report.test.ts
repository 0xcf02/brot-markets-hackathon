/**
 * Purpose: "Report this campaign" (C-10, Sprint 13 DoD): the link goes where reports go, the same place as L-13 (since
 *          2026-11-17, Ronaldo: #report-campaign on Brot's Discord through one permanent invite, replacing the founder's
 *          answer 5a, a direct message on X), as a plain link, and no word of it or of L-13 sends anyone to X; the
 *          remedy is unlisting, and the campaign stays on-chain with its entries, result and payouts unchanged;
 *          content/unlisted.json is checked as strictly as the void log (a bad entry fails the build, a reason may hold
 *          no personal data, each entry names one opening); and the site finds content/ or refuses to build.
 *          Filter: `bun test tests/ -t "report this campaign"`.
 * Version: 0.3.0 (2026-11-17: the Discord channel; 0.2.0, the Sprint 13 reviews: the opening time, no "pays", a list
 *          that parses rather than an empty one)
 * Sprint:  13 (site: ranking, notices and copy)
 */
import { beforeAll, describe, expect, test } from "bun:test";
import { join } from "node:path";

import { contentDir } from "../../app/lib/content";
import { REPORT } from "../../app/features/campaign-page/copy-states";
import { REPORT_CAMPAIGN } from "../../app/features/report/copy";
import { loadUnlisted, parseUnlisted } from "../../app/features/report/unlisted";

const site = (path: string) => `${import.meta.dir}/../../app/${path}`;
let render: (props: Record<string, unknown>) => string;

beforeAll(async () => {
  const react = await import(site("node_modules/react/index.js"));
  const server = await import(site("node_modules/react-dom/server.node.js"));
  const { ReportCampaign } = await import(site("features/report/report-campaign.tsx"));
  render = (props) => server.renderToStaticMarkup(react.createElement(ReportCampaign, props));
});

const entry = (more: Record<string, unknown> = {}) => ({
  id: "42",
  opensAt: "1800000000",
  reason: "Misleading name.",
  at: "2026-10-10T18:00:00Z",
  ...more,
});

describe("report this campaign", () => {
  test("a plain link to #report-campaign's invite, as a wrong result's, with the campaign's number and the remedy", () => {
    expect(REPORT_CAMPAIGN.url).toBe("https://discord.gg/MdbtVShjN7");
    expect(REPORT_CAMPAIGN.url).toBe(REPORT.url);
    expect(REPORT).toEqual({
      url: "https://discord.gg/MdbtVShjN7",
      text: "Think a result is wrong? Tell us on Discord:",
      link: "#report-campaign",
    });
    const html = render({ id: "42", unlisted: null });
    expect(html).toContain('href="https://discord.gg/MdbtVShjN7"');
    expect(html).toContain('rel="noopener noreferrer"');
    expect(html).toContain("Report this campaign");
    expect(html).toContain(
      "in #report-campaign on our Discord: paste this page&#x27;s link (campaign 42) and say what&#x27;s wrong.",
    );
    expect(html).toContain("New there? Verify first; the pinned guide shows how.");
    for (const words of [html, REPORT.text, REPORT.link]) expect(words).not.toMatch(/x\.com|\bon X\b|direct message/);
    expect(html).toContain("its entries, result and payouts do not change");
    expect(html).not.toMatch(/pays as usual|resolves and pays/);
    expect(html).not.toContain("<script");
  });

  test("an unlisted campaign says so, with the team's reason; nothing about it changes on-chain", () => {
    const html = render({ id: "42", unlisted: entry() });
    expect(html).toContain("The team unlisted this campaign from the home page");
    expect(html).toContain("Reason: Misleading name.");
  });

  test("the committed list parses; a bad entry or personal data in a reason is refused, never skipped", () => {
    expect(Array.isArray(loadUnlisted(join(contentDir(), "unlisted.json")))).toBe(true); // parses, whatever it holds
    expect(parseUnlisted(JSON.stringify([entry()]))).toEqual([entry()]);
    for (const bad of [
      {},
      [entry({ id: 42 })],
      [entry({ id: "-1" })],
      [entry({ id: "18446744073709551616" })],
      [entry({ reason: "" })],
      [entry({ reason: "Reported by @someone" })],
      [entry({ reason: "See brot.markets" })],
      [entry({ at: "yesterday" })],
      [entry({ opensAt: undefined })],
      [entry({ opensAt: "soon" })],
      [entry({ extra: 1 })],
    ])
      expect(() => parseUnlisted(JSON.stringify(bad))).toThrow();
  });

  test("the site finds content/ from app/ or the root, and refuses to build without it", () => {
    expect(contentDir(join(process.cwd(), "app"))).toBe(join(process.cwd(), "content"));
    expect(contentDir(process.cwd())).toBe(join(process.cwd(), "content"));
    expect(() => contentDir(join(process.cwd(), "packages", "sdk"))).toThrow("content/ was not found");
  });
});
