/**
 * Purpose: the Pyth feeds' logos (2026-11-12, the /open redesign's icons), pure: every listed ticker has its file in
 *          app/public/img/tokens, a 64 x 64 PNG under 16 KiB with its row in SOURCES.md, and no file sits there
 *          unlisted; the path is the site's own (`/img/tokens/<ticker>.png`, never another host) and nothing for an
 *          unknown ticker; every devnet feed has one but sSOL's redemption rate; and the picture is the file only for a
 *          feed (`feed`), never chosen by a token's own ticker, which its creator writes. The large pictures of a card's
 *          mark (2026-11-13): every listed ticker has a 384 x 384 WebP under 32 KiB in app/public/img/token-marks, with
 *          its row in that folder's SOURCES.md, nothing unlisted, at the site's own path; and IslandDAO's palm (a
 *          check-in card's mark) the same, with its row in app/public/img/islanddao/SOURCES.md.
 *          Filter: `bun test tests/ -t "the feeds' logos"`.
 * Version: 0.2.0 (the large pictures; 0.1.0, the 64 px logos)
 * Sprint:  outside the roadmap, 2026-11-12; 2026-11-13
 */
import { describe, expect, test } from "bun:test";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

import { DEVNET_FEEDS, feedLabel } from "../../packages/sdk/src/read";
import { FEED_ICONS, feedIconUrl, feedMarkUrl } from "../../app/features/tokens/feed-icons";

/** The icon is imported by a computed path, so the tests' typecheck does not follow it into the site's TSX. */
const site = (path: string) => `${import.meta.dir}/../../app/${path}`;
const DIR = join(import.meta.dir, "../../app/public/img/tokens");
const MARKS = join(import.meta.dir, "../../app/public/img/token-marks");
const PNG = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];

/** A WebP's canvas size from its first chunk (VP8X, lossy VP8 or lossless VP8L), or null when it is not a WebP. */
function webpSize(b: Buffer): [number, number] | null {
  if (b.toString("latin1", 0, 4) !== "RIFF" || b.toString("latin1", 8, 12) !== "WEBP") return null;
  const chunk = b.toString("latin1", 12, 16);
  if (chunk === "VP8X") return [b.readUIntLE(24, 3) + 1, b.readUIntLE(27, 3) + 1];
  if (chunk === "VP8 ") return [b.readUInt16LE(26) & 0x3fff, b.readUInt16LE(28) & 0x3fff];
  if (chunk === "VP8L") {
    const bits = b.readUInt32LE(21);
    return [(bits & 0x3fff) + 1, ((bits >> 14) & 0x3fff) + 1];
  }
  return null;
}

describe("the feeds' logos", () => {
  test("each listed ticker has a 384 px WebP under 32 KiB for a card's mark, with its source row; nothing unlisted", () => {
    const sources = readFileSync(join(MARKS, "SOURCES.md"), "utf8");
    for (const t of FEED_ICONS) {
      const name = `${t.toLowerCase()}.webp`;
      const bytes = readFileSync(join(MARKS, name));
      expect([t, webpSize(bytes)]).toEqual([t, [384, 384]]);
      expect(bytes.length).toBeLessThan(32 * 1024);
      expect(sources).toContain(`| \`${name}\` |`);
    }
    const files = readdirSync(MARKS).filter((f) => f !== "SOURCES.md");
    expect(files.sort()).toEqual(FEED_ICONS.map((t) => `${t.toLowerCase()}.webp`).sort());
    expect(feedMarkUrl("btc")).toBe("/img/token-marks/btc.webp");
    expect(feedMarkUrl("ACRED")).toBeNull();
    expect(feedMarkUrl("../btc")).toBeNull();
    // IslandDAO's palm, a check-in card's mark: the same size, with its source row.
    const island = join(import.meta.dir, "../../app/public/img/islanddao");
    const islandSources = readFileSync(join(island, "SOURCES.md"), "utf8");
    for (const name of ["logo-light.webp", "logo-dark.webp"]) {
      const bytes = readFileSync(join(island, name));
      expect([name, webpSize(bytes)]).toEqual([name, [384, 384]]);
      expect(bytes.length).toBeLessThan(32 * 1024);
      expect(islandSources).toContain(`| \`${name}\` |`);
    }
  });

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
