/**
 * Purpose: the shared win's link and its picture on the server (2026-11-16, the Victory Screen's link preview): the
 *          link names the settlement by its event key and the chips and theme as flags, both read back exactly and
 *          anything else refused; the read API's answer becomes the screen's own win; a 404 is no win, any other
 *          failure a throw, and a bad key is never asked for; the card's fonts are measured from their own tables.
 *          The drawing itself is tested in the app (features/victory/card-server.test.ts: JSX).
 *          Filter: `bun test tests/ -t "victory share link"`.
 * Version: 0.1.0
 * Sprint:  outside the roadmap (the Victory Screen's link preview, 2026-11-16)
 */
import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";

import { cardFonts, metricsOf } from "../../app/features/victory/og-font";
import { readSharedWin, sharedWinOf } from "../../app/features/victory/shared-win-api";
import {
  cardPathOf,
  flagsOf,
  isShareKey,
  readFlags,
  shareKeyOf,
  shareUrlOf,
} from "../../app/features/victory/share-link";

const OG = join(import.meta.dir, "../../app/assets/og");
const SIG = "5".repeat(87);
const SHOW = { question: true, amount: true, usd: false, entry: false };
const ANSWER = {
  as_of_slot: "9",
  chain_time: "1800000020",
  key: `${SIG}.0.1`,
  put: { yes: "0", no: "500000000", turbo: "0", voucher: "0" },
  back: { amount: "6531805991", turbo: "0" },
  settled_at: "1800000014",
  campaign: {
    ...{
      campaign: "GX3Mq8edPY8kLjXEZVqTyRPtk6B39TQRgGHdy6nM7zC7",
      opening: 1,
      id: "8801770342065791745",
      state: "paid",
    },
    ...{ kind: "PriceTouch", direction: "Above", feed_id: "ab".repeat(32), target: "275" },
    metric_account: "11111111111111111111111111111112",
    ...{ price_exponent: -8, currency: "Sol", origin: "Paid", creator: "11111111111111111111111111111113" },
    ...{ creator_is_team: false, outcome: "No", void_reason: null, settle_mode: "Split", cancelled: false },
    ...{ pool_yes: "600000000", pool_no: "500000000", prize_lamports: "5500000000", sponsor_prize_lamports: "0" },
    ...{ entries_count: 2, paid_total: "6542805991", paid_bakers: "6531805991", fee_bps: 1000 },
    ...{ one_sided_fee_bps: 100, creator_share_bps: 100, opens_at: "1800000000", entries_close_at: "1800000005" },
    ...{ deadline_at: "1800000010", review_ends_at: "1800000012", closed_at: "1800000016", closed_slot: "16" },
  },
};

describe("victory share link", () => {
  test("the link names the settlement and the choices, read back exactly; anything else is refused", () => {
    const key = { signature: SIG, ix: 0, inner: 1 };
    const win = { put: { yes: 0n, no: 1n, turbo: 0n, voucher: 0n }, back: { amount: 3n, turbo: 0n }, settledAt: null };
    expect(shareKeyOf({ ...win, key })).toBe(`${SIG}.0.1`);
    expect(shareKeyOf(win)).toBeNull();
    expect(isShareKey(`${SIG}.0.1`)).toBe(true);
    for (const bad of [SIG, `${SIG}.0`, `${SIG}.0.1.2`, `${"0".repeat(87)}.0.1`, `${SIG}.1000.0`, null, ""])
      expect(isShareKey(bad)).toBe(false);
    expect(flagsOf(SHOW, "dark")).toBe("qa-d");
    expect(flagsOf({ question: false, amount: false, usd: true, entry: true }, "light")).toBe("ue-l");
    expect(readFlags("qa-d")).toEqual({ show: SHOW, theme: "dark" });
    expect(readFlags("-l")).toEqual({
      show: { question: false, amount: false, usd: false, entry: false },
      theme: "light",
    });
    for (const bad of ["aq-d", "qa", "qa-x", "qaz-d", "qa-d.png", null]) expect(readFlags(bad)).toBeNull();
    expect(shareUrlOf("https://v5.brot.markets/c/7", `${SIG}.0.1`, "qa-d")).toBe(
      `https://v5.brot.markets/c/7?w=${SIG}.0.1&s=qa-d`,
    );
    expect(cardPathOf("7", `${SIG}.0.1`, "qa-d")).toBe(`/c/7/win/${SIG}.0.1/qa-d.png`);
  });

  test("the read API's answer is the screen's win; a 404 is none, a failure throws, a bad key is never asked", async () => {
    const shared = sharedWinOf(ANSWER);
    expect(shared.win).toEqual({
      put: { yes: 0n, no: 500_000_000n, turbo: 0n, voucher: 0n },
      back: { amount: 6_531_805_991n, turbo: 0n },
      settledAt: 1_800_000_014n,
      key: { signature: SIG, ix: 0, inner: 1 },
    });
    expect(shared.item.id).toBe("8801770342065791745");
    const asked: string[] = [];
    const answer = (status: number, body: unknown) =>
      (async (url: string | URL | Request) => {
        asked.push(String(url));
        return new Response(JSON.stringify(body), { status });
      }) as typeof fetch;
    expect((await readSharedWin(`${SIG}.0.1`, answer(200, ANSWER)))?.win.back.amount).toBe(6_531_805_991n);
    expect(asked.at(-1)).toEndWith(`/api/v1/wins/${SIG}.0.1`);
    expect(await readSharedWin(`${SIG}.0.1`, answer(404, { error: {} }))).toBeNull();
    await expect(readSharedWin(`${SIG}.0.1`, answer(500, { error: {} }))).rejects.toThrow();
    const before = asked.length;
    expect(await readSharedWin("not-a-key", answer(200, ANSWER))).toBeNull();
    expect(asked.length).toBe(before);
  });

  test("the card's fonts are measured from their own tables", () => {
    const barlow = metricsOf(readFileSync(`${OG}/BarlowCondensed-700.ttf`));
    expect(barlow.upm).toBeGreaterThan(0);
    expect(barlow.ascent).toBeGreaterThan(0);
    expect(barlow.descent).toBeLessThan(0);
    expect(barlow.advance("M".codePointAt(0)!)).toBeGreaterThan(barlow.advance("i".codePointAt(0)!));
    const fonts = cardFonts(OG);
    const wide = fonts.measure("13.0×", 200, "display", 700);
    expect(wide).toBeGreaterThan(300);
    expect(wide).toBeLessThan(600);
    expect(fonts.measure("13.0×", 100, "display", 700)).toBeCloseTo(wide / 2, 5);
    expect(fonts.measure("my entry", 20, "body", 600)).toBeGreaterThan(fonts.measure("my entry", 20, "display", 700));
    expect(fonts.og.map((f) => `${f.name} ${f.weight}`)).toContain("Pixelify Sans 600");
  });
});
