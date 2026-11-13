/**
 * Purpose: the Pyth feeds' logos (2026-11-12, the /open redesign's icons), pure: every listed ticker has its file in
 *          app/public/img/tokens, a 64 x 64 PNG under 16 KiB with its row in SOURCES.md, and no file sits there
 *          unlisted; the path is the site's own (`/img/tokens/<ticker>.png`, never another host) and nothing for an
 *          unknown ticker; every devnet feed has one but sSOL's redemption rate; and the picture is the file only for a
 *          feed (`feed`), never chosen by a token's own ticker, which its creator writes.
 *          Filter: `bun test tests/ -t "the feeds' logos"`.
 * Version: 0.1.0
 * Sprint:  outside the roadmap, 2026-11-12
 */
import { describe, expect, test } from "bun:test";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

import { DEVNET_FEEDS, feedLabel } from "../../packages/sdk/src/read";
import { FEED_ICONS, feedIconUrl } from "../../app/features/tokens/feed-icons";

/** The icon is imported by a computed path, so the tests' typecheck does not follow it into the site's TSX. */
const site = (path: string) => `${import.meta.dir}/../../app/${path}`;
const DIR = join(import.meta.dir, "../../app/public/img/tokens");
const PNG = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];

describe("the feeds' logos", () => {
  test("each listed ticker has a 64 px PNG under 16 KiB with its source row; nothing unlisted", () => {
    const sources = readFileSync(join(DIR, "SOURCES.md"), "utf8");
    for (const t of FEED_ICONS) {
      const name = `${t.toLowerCase()}.png`;
      const bytes = readFileSync(join(DIR, name));
      expect([...bytes.subarray(0, 8)]).toEqual(PNG);
      const view = new DataView(bytes.buffer, bytes.byteOffset);
      expect([view.getUint32(16), view.getUint32(20)]).toEqual([64, 64]);
      expect(bytes.length).toBeLessThan(16 * 1024);
      expect(sources).toContain(`| \`${name}\` |`);
    }
    const files = readdirSync(DIR).filter((f) => f !== "SOURCES.md");
    expect(files.sort()).toEqual(FEED_ICONS.map((t) => `${t.toLowerCase()}.png`).sort());
  });

  test("the path is the site's own, in any case; an unknown ticker has none", () => {
    expect(feedIconUrl("BTC")).toBe("/img/tokens/btc.png");
    expect(feedIconUrl("jitosol")).toBe("/img/tokens/jitosol.png");
    expect(feedIconUrl("ACRED")).toBeNull();
    expect(feedIconUrl("../btc")).toBeNull();
    expect(feedIconUrl(null)).toBeNull();
  });

  test("every devnet feed has a logo but sSOL's redemption rate", () => {
    const missing = DEVNET_FEEDS.map(([, symbol]) => feedLabel(symbol).split("/")[0]).filter((t) => !feedIconUrl(t));
    expect(missing).toEqual(["SSOL"]);
  });

  test("the file only for a feed: a token named BONK by its creator gets the icon service's picture, not ours", async () => {
    const react = await import(site("node_modules/react/index.js"));
    const server = await import(site("node_modules/react-dom/server.node.js"));
    const { TokenIcon } = await import(site("features/tokens/token-icon.tsx"));
    const html = (props: Record<string, unknown>): string =>
      server.renderToStaticMarkup(react.createElement(TokenIcon, props));
    expect(html({ feed: true, mint: "", ticker: "BONK" })).toContain('src="/img/tokens/bonk.png"');
    const token = html({ mint: "6PW26Tqsuc6qeNK6Cp7mWj1KuM1X7NUCG97x6MJHBAGS", ticker: "BONK" });
    expect(token).not.toContain("/img/tokens/");
    expect(token).toContain("/api/v1/icons/6PW26Tqsuc6qeNK6Cp7mWj1KuM1X7NUCG97x6MJHBAGS");
    expect(html({ mint: "", ticker: "BONK" })).not.toContain("<img");
  });
});
