/**
 * Purpose: the win card drawn on the server (card-server.tsx; the link preview, 2026-11-16) comes out as a PNG of X's
 *          large card, 1200 × 630, in both themes and both coins, from the fonts and art in app/assets/og. In the app's
 *          tests because the drawing is JSX (the root's typecheck has none).
 * Version: 0.1.0
 * Sprint:  outside the roadmap (the Victory Screen's link preview, 2026-11-16)
 */
import { describe, expect, test } from "bun:test";
import { join } from "node:path";

import type { CardInput } from "./card-layout";
import { renderWinCard } from "./card-server";

const OG = join(import.meta.dir, "../../assets/og");

const input = (coin: "SOL" | "USDC"): CardInput => ({
  ...{ coin, multiple: "13.0×", net: `+6.0318 ${coin}`, entered: `0.50 ${coin}`, usd: null, outcome: "NO" },
  ...{ question: "BONK/USD reaches $0.00000275?", kind: { letter: "$", label: "Price" }, resolvedOn: "Nov 14, 2026" },
  ...{ link: "v5.brot.markets/c/8801770342065791745", devnet: true, line: "called it. not bad." },
});

describe("the win card on the server", () => {
  for (const [coin, theme] of [
    ["SOL", "dark"],
    ["USDC", "light"],
  ] as const)
    test(`${coin}, ${theme}: a 1200 × 630 PNG`, async () => {
      const show = { question: true, amount: true, usd: false, entry: true };
      const png = new Uint8Array(await renderWinCard(input(coin), show, theme, OG).arrayBuffer());
      expect(new TextDecoder().decode(png.subarray(1, 4))).toBe("PNG");
      const view = new DataView(png.buffer, png.byteOffset);
      expect([view.getUint32(16), view.getUint32(20)]).toEqual([1200, 630]);
      expect(png.length).toBeGreaterThan(100_000);
    }, 30_000);
});
