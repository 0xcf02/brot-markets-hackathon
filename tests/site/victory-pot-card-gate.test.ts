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
import { describe, expect, test } from "bun:test";

import * as R from "@brot/sdk/read";

import { gatedPotWin } from "../../app/features/victory/pot-card-gate";
import { potCardResponse } from "../../app/features/victory/pot-card-route";
import { potSiteOf } from "../../app/features/victory/pot-site";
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
    expect(JSON.stringify(meta?.openGraph?.images)).toContain(`${potSiteOf().origin}/p/${ADDR}/win/${KEY}/qa-d.png`);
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

  test("the address printed on a card is the configured origin, never a forwarded host", () => {
    expect(potSiteOf(undefined)).toEqual({ host: "brot.markets", origin: "https://brot.markets" });
    expect(potSiteOf("https://staging.brot.markets").origin).toBe("https://staging.brot.markets");
    expect(potSiteOf("javascript:alert(1)").origin).toBe("https://brot.markets");
    expect(potSiteOf("not a url").host).toBe("brot.markets");
  });
});
