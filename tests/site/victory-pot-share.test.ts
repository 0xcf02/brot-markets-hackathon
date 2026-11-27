/**
 * Purpose: the Victory Screen's dialog and share image for a pot (Sprint 52, carried from 51): a wallet's own paid win on a pot's page is
 *          the campaigns' screen with the answers it held for its sides, the winning answers for the result, the pot's own tile and
 *          its page (`/p/<pot>?opening=<n>`); a settlement is shareable by link only with one settled entry in the pot; the link joins the
 *          page's own query; the shared win's read API shape (a split that is no demonstration, more back than in) and its URL carry
 *          no wallet; and **nothing is read, from the chain or from Brot, with no wallet, before the config, off the cluster, while the
 *          format is off or for a public wallet whose source is not public**, and a settlement outside this opening's life is no win
 *          of it. Needs the binary only for the config's bytes (LiteSVM, in process).
 *          Filter: `bun test tests/ -t "the Victory Screen for a pot"`.
 * Version: 0.1.0
 * Sprint:  52 (lane qw)
 */
import { beforeEach, describe, expect, test } from "bun:test";

import * as R from "@brot/sdk/read";
import { PotAnswerSchema, PotSummarySchema } from "@brot/sdk/schemas";

import { answerNames } from "../../app/features/pot/list-model";
import { multipleOf } from "../../app/features/victory/model";
import { winView } from "../../app/features/victory/present";
import { potPageWin } from "../../app/features/victory/pot-page-win";
import { potWinScreen, settledInOpening } from "../../app/features/victory/pot-win-view";
import { forgetNoWins, potSeenId, potWinOf, type PotPaid } from "../../app/features/victory/pot-wins";
import { readSharedPotWin, sharedPotWinOf } from "../../app/features/victory/shared-pot-win-api";
import { cardPathOf, potCardPathOf, shareUrlOf } from "../../app/features/victory/share-link";
import * as P from "../brot/program";
import { potWorld } from "../brot/questions-pot-kit";
import { ADDR, summary } from "./pot-list-fixtures";

const WALLET = "BakerWa11et1111111111111111111111111111111111";
const SIG = "5".repeat(87);
const pot = (more: Record<string, unknown> = {}) =>
  PotSummarySchema.parse(summary({ phase: "closed", settle_mode: "Split", winners: [2], house_demo: false, ...more }));
let n = 0;
const paid = (answer: number, back: bigint, net: bigint, at = 1_800_700_000n): PotPaid => ({
  id: `entry-${n++}`,
  pot: ADDR,
  answer,
  back,
  net,
  slot: 90n,
  blockTime: at,
  key: { signature: SIG, ix: n, inner: 0 },
});

beforeEach(forgetNoWins);

async function configOf(o: { public?: boolean; formats?: number } = {}) {
  const w = await potWorld(o);
  const a = w.client.svm.getAccount(await P.configPda());
  if (!a.exists) throw new Error("no config");
  return R.decodeGlobalConfig({ owner: a.programAddress, data: new Uint8Array(a.data) });
}

describe("the Victory Screen for a pot", () => {
  test("the campaigns' screen with the held answers for its sides, the winning ones for the result, the pot's own tile and page", () => {
    const p = pot();
    const entries = [paid(2, 2_890_000_000n, 890_000_000n)];
    const win = potWinOf(entries, p)!;
    const screen = potWinScreen(win, p, entries);
    const names = answerNames(p.names, p.pools.length);
    expect([screen.page, screen.seenId]).toEqual([`/p/${ADDR}?opening=1`, potSeenId(ADDR, 1)]);
    // What went in is what came back less the net; nothing is invented for a Turbo the events did not split.
    expect([screen.win.put.yes, screen.win.back.amount, screen.win.settledAt]).toEqual([
      2_000_000_000n,
      2_890_000_000n,
      1_800_700_000n,
    ]);
    expect(multipleOf(screen.win)).toBe("1.4×");
    const view = screen.refine(
      winView(screen.campaign, screen.win, screen.question, null, `brot.markets${screen.page}`, true),
    );
    expect([view.sides, view.outcomeWord, view.card.outcomeWord]).toEqual([names[2], names[2], names[2]]);
    expect([view.tile, view.card.kind]).toEqual([
      { letter: "Q", label: "Question" },
      { letter: "Q", label: "Question" },
    ]);
    expect([view.net, view.money, view.card.link]).toEqual(["+0.89 SOL", "SOL", `brot.markets/p/${ADDR}?opening=1`]);
    // The pot's size is the pools and the opening prize.
    expect(view.pot).toContain("SOL");
  });

  test("one settled entry is shareable by its settlement; several are not (the link would show one entry's money)", () => {
    const p = pot({ winners: [1, 2] });
    const one = [paid(2, 3_000_000_000n, 1_000_000_000n)];
    expect(potWinScreen(potWinOf(one, p)!, p, one).win.key).toEqual(one[0]!.key);
    const two = [paid(1, 1_500_000_000n, 500_000_000n), paid(2, 1_500_000_000n, 500_000_000n)];
    const screen = potWinScreen(potWinOf(two, p)!, p, two);
    expect(screen.win.key).toBeUndefined();
    expect([screen.win.put.yes, screen.win.back.amount]).toEqual([2_000_000_000n, 3_000_000_000n]);
    const view = screen.refine(winView(screen.campaign, screen.win, screen.question, null, "x", true));
    expect(view.shareKey).toBeNull();
    expect(view.sides).toContain(" and ");
  });

  test("the link joins the page's own query, and the picture is the pot's address and the settlement, never a wallet", () => {
    expect(shareUrlOf(`https://brot.markets/p/${ADDR}?opening=2`, "sig.0.0", "qa-d")).toBe(
      `https://brot.markets/p/${ADDR}?opening=2&w=sig.0.0&s=qa-d`,
    );
    // A campaign's own link is what it was.
    expect(shareUrlOf("https://brot.markets/c/12", "sig.0.0", "qa-d")).toBe(
      "https://brot.markets/c/12?w=sig.0.0&s=qa-d",
    );
    expect(potCardPathOf(ADDR, "sig.0.0", "qa-d")).toBe(`/p/${ADDR}/win/sig.0.0/qa-d.png`);
    expect(cardPathOf("12", "sig.0.0", "qa-d")).toBe("/c/12/win/sig.0.0/qa-d.png");
  });

  test("a settlement belongs to the opening it fell in, never to another or to none", () => {
    const p = { opens_at: "1800000000", closed_at: "1800800000" };
    expect([1_800_000_000n, 1_800_500_000n, 1_800_800_000n].map((t) => settledInOpening({ blockTime: t }, p))).toEqual([
      true,
      true,
      true,
    ]);
    expect([1_799_999_999n, 1_800_800_001n, null].map((t) => settledInOpening({ blockTime: t }, p))).toEqual([
      false,
      false,
      false,
    ]);
    expect(settledInOpening({ blockTime: 1_900_000_000n }, { opens_at: "1800000000", closed_at: null })).toBe(true);
  });

  test("the shared win's shape: a split that is no demonstration with more back than in; its URL names a settlement and no wallet", async () => {
    // The body is the route's own shape (services/indexer/src/api/pot-shapes-detail.ts `PotWin`, its header example), never one invented here.
    const body = (over: Record<string, unknown> = {}, pot = {}) => ({
      as_of_slot: "950",
      chain_time: "1800000950",
      key: `${SIG}.0.0`,
      answer: 2,
      put: { amount: "2000000000", turbo: "0", voucher: "0" },
      back: { amount: "2890000000", turbo: "0" },
      settled_at: "1800700000",
      pot: summary({ phase: "closed", settle_mode: "Split", winners: [2], house_demo: false, ...pot }),
      ...over,
    });
    const got = sharedPotWinOf(body());
    expect(got?.win).toMatchObject({
      pot: ADDR,
      opening: 1,
      answers: [2],
      back: 2_890_000_000n,
      net: 890_000_000n,
      usdc: false,
    });
    expect(got?.win.question).toContain("Which rises most by");
    // A demonstration, one the route cannot tell about, a one-sided or voided pot, and a loss are none of them a win.
    for (const [name, more] of [
      ["a demonstration", { house_demo: true }],
      ["a pot it cannot tell about", { house_demo: null }],
      ["one answer only", { settle_mode: "OneSided" }],
      ["a void", { void_reason: "MissedWindow" }],
      ["a cancelled pot", { cancelled: true }],
      ["no winner", { winners: [] }],
    ] as const)
      expect([name, sharedPotWinOf(body({}, more))]).toEqual([name, null]);
    expect(sharedPotWinOf(body({ put: { amount: "2890000000", turbo: "0", voucher: "0" } }))).toBeNull();
    // The wallet's own money is the answer's amount and its Turbo; a voucher's part is not its own money.
    expect(sharedPotWinOf(body({ put: { amount: "1000000000", turbo: "0", voucher: "1000000000" } }))?.win.net).toBe(
      1_890_000_000n,
    );
    expect(sharedPotWinOf(body({ put: { amount: "1000000000", turbo: "1890000000", voucher: "0" } }))).toBeNull();
    // The card names the ENTRY's answer, never every winner of a tie.
    expect(sharedPotWinOf(body({ answer: 1 }, { winners: [1, 2] }))?.win.answers).toEqual([1]);
    // The URL carries the settlement only, a 404 is no win, anything else throws.
    const urls: string[] = [];
    const answer = (status: number) => async (url: string) => {
      urls.push(url);
      return new Response(JSON.stringify(body()), { status });
    };
    expect((await readSharedPotWin(`${SIG}.0.0`, answer(200) as never))?.win.net).toBe(890_000_000n);
    expect(await readSharedPotWin(`${SIG}.0.0`, answer(404) as never)).toBeNull();
    await expect(readSharedPotWin(`${SIG}.0.0`, answer(500) as never)).rejects.toThrow("500");
    expect(await readSharedPotWin("not-a-key", answer(200) as never)).toBeNull();
    for (const url of urls) {
      expect(url).toMatch(/\/api\/v1\/pot-wins\/[1-9A-HJ-NP-Za-km-z]{64,88}\.\d{1,3}\.\d{1,3}$/);
      expect(url).not.toContain(WALLET);
    }
  });

  test("nothing is read, from the chain or from Brot, with no wallet, before the config, off the cluster, with the format off or its source closed", async () => {
    const calls: string[] = [];
    const rpc = new Proxy(
      {},
      { get: (_, name) => (calls.push(String(name)), () => ({ send: async () => [] })) },
    ) as never;
    const on = await configOf({ formats: 1 << R.Format.MultipleChoice });
    const off = await configOf({ formats: 0 });
    const closed = await configOf({ formats: 1 << R.Format.MultipleChoice, public: false });
    const p = pot();
    const look = (config: R.GlobalConfig | null | undefined, wallet: string | null, cluster?: "mainnet") =>
      potPageWin({ rpc, wallet, config, pot: p, cluster, listed: async () => [] });
    expect(await look(on, null)).toBeNull();
    expect(await look(undefined, WALLET)).toBeNull();
    expect(await look(null, WALLET)).toBeNull();
    expect(await look(off, WALLET)).toBeNull();
    expect(await look(closed, WALLET)).toBeNull();
    expect(await look(on, WALLET, "mainnet")).toBeNull();
    expect(calls).toEqual([]);
    // The gate open: the wallet's own signatures are asked (the listing is stubbed empty), and no entry means no win.
    expect(await look(on, WALLET)).toBeNull();
    // A pot that is a house demonstration is no win, however the chain reads.
    expect(potWinOf([paid(2, 2_890_000_000n, 890_000_000n)], pot({ house_demo: true }))).toBeNull();
  });
});
