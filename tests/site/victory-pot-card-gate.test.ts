/**
 * Purpose: the pot's share card and link preview answer nothing while the pot is hidden (Sprint 52's fix round, coordinator M1, differential
 *          M2, red team M3 and M6): off devnet, before the config is read, while no pot format is on, and, once the read API names the pot,
 *          while its own format's bit is off or its source is not public, `gatedPotWin` gives `null` (the card route a 404, the preview
 *          the page's usual one), and nothing is asked of the read API before the first three hold; each of these fails if the gate is
 *          removed. The route's function and the metadata go through the same gate; the address printed is the configured one, never
 *          a request header's (`potSiteOf`). Needs the binary only for the config's bytes (LiteSVM, in process).
 *          Filter: `bun test tests/ -t "the pot's share card gate"`.
 * Version: 0.1.0
 * Sprint:  52 (lane qw, fix round)
 */
import { afterAll, beforeAll, describe, expect, spyOn, test } from "bun:test";

import * as R from "@brot/sdk/read";

import { ConfigUnreadable, gatedPotWin } from "../../app/features/victory/pot-card-gate";
import { potCardResponse } from "../../app/features/victory/pot-card-route";
import { forgetSiteWarning, potSiteOf } from "../../app/features/victory/pot-site";
import { potWinMetadata } from "../../app/features/victory/pot-win-meta";
import { sharedPotWinOf, type SharedPotWin } from "../../app/features/victory/shared-pot-win-api";
import * as P from "../brot/program";
import { potWorld } from "../brot/questions-pot-kit";
import { ADDR, summary } from "./pot-list-fixtures";

const SIG = "5".repeat(87);
const KEY = `${SIG}.0.0`;
const config = async (o: { formats?: number; public?: boolean }) => {
  const w = await potWorld(o);
  const a = w.client.svm.getAccount(await P.configPda());
  if (!a.exists) throw new Error("no config");
  return R.decodeGlobalConfig({ owner: a.programAddress, data: new Uint8Array(a.data) });
};
const draw = () => new Response("png", { status: 200 });
const winOf = (more: Record<string, unknown> = {}): SharedPotWin =>
  sharedPotWinOf({
    as_of_slot: "950",
    chain_time: "1800000950",
    key: KEY,
    answer: 2,
    put: { amount: "2000000000", turbo: "0", voucher: "0" },
    back: { amount: "2890000000", turbo: "0" },
    settled_at: "1800700000",
    pot: summary({ phase: "closed", settle_mode: "Split", winners: [2], house_demo: false, ...more }),
  })!;

const ORIGIN = "https://v5.brot.markets";
let saved: string | undefined;
beforeAll(() => {
  saved = process.env.SITE_ORIGIN;
  process.env.SITE_ORIGIN = ORIGIN;
});
afterAll(() => {
  if (saved === undefined) delete process.env.SITE_ORIGIN;
  else process.env.SITE_ORIGIN = saved;
  forgetSiteWarning();
});

describe("the pot's share card gate", () => {
  test("nothing is read off devnet, before the config, or with every format off; a format that is off or a source that is not public shows nothing", async () => {
    const on = await config({ formats: 1 << R.Format.MultipleChoice });
    const other = await config({ formats: 1 << R.Format.Guess });
    const closed = await config({ formats: 1 << R.Format.MultipleChoice, public: false });
    const off = await config({ formats: 0 });
    const calls: string[] = [];
    const deps = (cfg: R.GlobalConfig | null, cluster?: R.FeedCluster) => ({
      config: async () => cfg,
      read: async (key: string) => {
        calls.push(key);
        return winOf();
      },
      ...(cluster ? { cluster } : {}),
    });
    expect(await gatedPotWin(KEY, ADDR, deps(on, "mainnet"))).toBeNull();
    expect(await gatedPotWin(KEY, ADDR, deps(null))).toBeNull();
    expect(await gatedPotWin(KEY, ADDR, deps(off))).toBeNull();
    expect(calls).toEqual([]);
    // The read happens once the surface is open at all, then the pot's own format and source decide.
    expect((await gatedPotWin(KEY, ADDR, deps(on)))?.pot.pot).toBe(ADDR);
    expect(await gatedPotWin(KEY, ADDR, deps(other))).toBeNull();
    expect(await gatedPotWin(KEY, ADDR, deps(closed))).toBeNull();
    expect(await gatedPotWin(KEY, "someOtherPot", deps(on))).toBeNull();
    expect(calls).toEqual([KEY, KEY, KEY, KEY]);
  });

  test("the card route and the link preview go through the gate, and a read that fails is a 503, never a missing win", async () => {
    const off = await config({ formats: 0 });
    const on = await config({ formats: 1 << R.Format.MultipleChoice });
    let asked = 0;
    const read = async () => {
      asked++;
      return winOf();
    };
    const flags = "qa-d.png";
    const refused = await potCardResponse({ pot: ADDR, key: KEY, flags }, { config: async () => off, read }, draw);
    expect([refused.status, refused.headers.get("cache-control"), asked]).toEqual([404, "no-store", 0]);
    const query = { w: KEY, s: "qa-d" };
    expect(await potWinMetadata(ADDR, query, { config: async () => off, read })).toBeNull();
    expect(asked).toBe(0);
    // Open: the preview names the win, with the address from the configuration and no request header anywhere.
    const meta = await potWinMetadata(ADDR, query, { config: async () => on, read });
    expect(meta?.title).toContain("Called it:");
    expect(JSON.stringify(meta?.openGraph?.images)).toContain(`${ORIGIN}/p/${ADDR}/win/${KEY}/qa-d.png`);
    expect(asked).toBe(1);
    const failing = await potCardResponse(
      { pot: ADDR, key: KEY, flags },
      {
        config: async () => on,
        read: async () => {
          throw new Error("down");
        },
      },
      draw,
    );
    expect(failing.status).toBe(503);
    expect(
      (await potCardResponse({ pot: ADDR, key: "nope", flags }, { config: async () => on, read }, draw)).status,
    ).toBe(404);
  });

  test("an unreadable config is a 503 (not a missing win); an account that is not there is a 404", async () => {
    const read = async () => winOf();
    const unreadable = async () => {
      throw new ConfigUnreadable("down");
    };
    const flags = "qa-d.png";
    const failed = await potCardResponse({ pot: ADDR, key: KEY, flags }, { config: unreadable, read }, draw);
    expect([failed.status, failed.headers.get("cache-control")]).toEqual([503, "no-store"]);
    const missing = await potCardResponse({ pot: ADDR, key: KEY, flags }, { config: async () => null, read }, draw);
    expect(missing.status).toBe(404);
    // The preview keeps the page's usual one in both cases.
    expect(await potWinMetadata(ADDR, { w: KEY, s: "qa-d" }, { config: unreadable, read })).toBeNull();
  });

  test("SITE_ORIGIN unset fails closed: no card (a 404) and no preview image, with one fixed line in the log (D21)", async () => {
    const on = await config({ formats: 1 << R.Format.MultipleChoice });
    const warn = spyOn(console, "warn").mockImplementation(() => undefined);
    const keep = process.env.SITE_ORIGIN;
    try {
      delete process.env.SITE_ORIGIN;
      forgetSiteWarning();
      let drawn = 0;
      const read = async () => winOf();
      const card = await potCardResponse(
        { pot: ADDR, key: KEY, flags: "qa-d.png" },
        { config: async () => on, read },
        () => {
          drawn++;
          return draw();
        },
      );
      expect([card.status, card.headers.get("cache-control"), drawn]).toEqual([404, "no-store", 0]);
      expect(await potWinMetadata(ADDR, { w: KEY, s: "qa-d" }, { config: async () => on, read })).toBeNull();
      expect(warn).toHaveBeenCalledTimes(1);
      expect(String(warn.mock.calls[0]![0])).toContain("SITE_ORIGIN is not set");
    } finally {
      process.env.SITE_ORIGIN = keep;
      warn.mockRestore();
      forgetSiteWarning();
    }
  });

  test("the address printed on a card is the configured origin, never a forwarded host; unset or bad is no address", () => {
    const warn = spyOn(console, "warn").mockImplementation(() => undefined);
    try {
      expect(potSiteOf("https://staging.brot.markets")?.origin).toBe("https://staging.brot.markets");
      for (const bad of ["", "   ", "javascript:alert(1)", "not a url", "https://brot.markets/v5"])
        expect([bad, potSiteOf(bad)]).toEqual([bad, null]);
    } finally {
      warn.mockRestore();
      forgetSiteWarning();
    }
  });
});
