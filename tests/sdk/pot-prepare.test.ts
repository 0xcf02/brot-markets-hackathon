/**
 * Purpose: a pot through the SDK's A-3 (QUESTION-FORMATS-SPEC 1.0.5 sections 4.2, 4.3, 5.1, 7.1 and 8.2):
 *          `preparePotOpening` builds the one instruction, its summary trusted and its bound the opening's, its
 *          simulation passing and its size within 1,232 bytes, in SOL, in USDC, with a credit and as a house pot, and it
 *          lands in LiteSVM at the SDK's own key; a question the program refuses stops at the check with the program's
 *          error; within 60 s of a 300 s boundary it is not prepared (try again in a minute); `preparePotJoin` joins an
 *          answer, a first join and a later one, in SOL and in USDC, with its Turbo, a retry against the saved entry
 *          total refusing `EntryTotalMismatch`. Needs the SBF build. Filter: `bun test tests/ -t "a pot through the SDK"`.
 * Version: 0.1.0
 * Sprint:  49 (lane qw)
 */
import { afterEach, describe, expect, test } from "bun:test";
import { createSolanaRpc, signTransactionMessageWithSigners } from "@solana/kit";
import { isFailedTransaction } from "@solana/kit-plugin-litesvm";

import * as R from "@brot/sdk/read";
import { Format, SubjectSource } from "@brot/sdk/read";
import {
  CAKE_TRY_AGAIN,
  preparePotJoin,
  preparePotOpening,
  type PreparedPotJoin,
  type PreparedPotOpening,
} from "@brot/sdk/tx";

import * as P from "../brot/program";
import { ask, potWorld } from "../brot/questions-pot-kit";
import { fundedWallet, now, setPriceAccount, setTime, type World } from "../brot/setup";
import { usdcBaker, USD } from "../brot/usdc-support";
import { startFakeRpc, type FakeRpc } from "./fake-rpc";

let rpc: FakeRpc | null = null;
afterEach(() => rpc?.close());

const price = (feedIndex: number): R.PotSubjectAsk => ({ source: SubjectSource.PythPrice, feedIndex });
const askOf = (w: World, over: Partial<R.PotAsk> = {}): R.PotAsk => ({
  format: Format.MultipleChoice,
  answerCount: 3,
  subjects: [price(0), price(3), price(1)],
  deadlineAt: ask(w).deadlineAt,
  ...over,
});
const must = <T extends PreparedPotOpening | PreparedPotJoin>(p: T): Extract<T, { ok: true }> => {
  if (p.ok) return p as Extract<T, { ok: true }>;
  throw new Error(`not ready, stopped at the ${p.stage}: ${p.stage === "check" ? p.check.refusal.errorName : p.stage}`);
};
const land = async (w: World, done: { message: Parameters<typeof signTransactionMessageWithSigners>[0] }) =>
  w.client.svm.sendTransaction(await signTransactionMessageWithSigners(done.message));
const failed = (r: Parameters<typeof isFailedTransaction>[0]) => isFailedTransaction(r);

describe("a pot through the SDK", () => {
  test("opens in SOL, with a credit, as a house pot and in USDC: said, simulated, within 1,232 bytes, landed", async () => {
    const w = await potWorld();
    rpc = startFakeRpc(w);
    const client = createSolanaRpc(rpc.url);
    const t = now(w.client);
    const base = askOf(w);
    const runs = [
      { opener: w.creator, path: "paid" as const, ask: base },
      { opener: w.kol, path: "credit" as const, ask: askOf(w, { orderDesc: true }) },
      { opener: w.opener, path: "house" as const, ask: askOf(w, { deadlineAt: base.deadlineAt + 300n }) },
      { opener: w.creator, path: "paid" as const, ask: askOf(w, { deadlineAt: base.deadlineAt + 600n }), usdc: true },
      // A credit and a house opening of a USDC pot take a token tail of three, not four (red team M1, coordinator H1).
      { opener: w.kol, path: "credit" as const, ask: askOf(w, { deadlineAt: base.deadlineAt + 900n }), usdc: true },
      { opener: w.opener, path: "house" as const, ask: askOf(w, { deadlineAt: base.deadlineAt + 1_200n }), usdc: true },
    ];
    for (const r of runs) {
      const currency = r.usdc ? R.Currency.Usdc : R.Currency.Sol;
      const done = must(await preparePotOpening({ rpc: client, opener: r.opener, ask: r.ask, path: r.path, currency }));
      expect(done.summary.trusted).toBe(true);
      expect(done.summary.items.map((i) => i.name)).toContain(r.path === "house" ? "HousePotOpen" : "PotOpen");
      expect(done.transaction.messageBytes.length + 1 + 64).toBeLessThanOrEqual(1_232);
      expect(failed(await land(w, done))).toBe(false);
      const key = R.potKeyOf(r.ask, currency, t, "devnet");
      expect(done.check.questionKey).toEqual(key);
      const potAt = await R.potAddress(key);
      expect(done.check.pot).toBe(potAt);
      const a = w.client.svm.getAccount(potAt);
      const pot = R.decodePot({
        owner: a.exists ? (a.programAddress as string) : "",
        data: new Uint8Array(a.exists ? a.data : []),
      });
      expect([pot.creator, pot.currency, pot.answerCount]).toEqual([r.opener.address, currency, 3]);
      const paid = r.path === "paid";
      expect(done.check.payment.paid > 0n).toBe(paid);
      expect(done.maxLamports > 0n).toBe(paid);
      expect(done.debit.total > 0n).toBe(true);
      expect(Boolean(done.debit.usdc)).toBe(Boolean(r.usdc));
    }
  });

  test("a question the program refuses stops at the check; near a 300 s boundary it is not prepared", async () => {
    const w = await potWorld();
    rpc = startFakeRpc(w);
    const client = createSolanaRpc(rpc.url);
    const refused = await preparePotOpening({
      rpc: client,
      opener: w.creator,
      ask: askOf(w, { subjects: [price(0), price(3), price(6)] }),
    });
    expect(refused.ok ? "ok" : refused.stage === "check" ? refused.check.refusal.errorName : refused.stage).toBe(
      "FeedNotOnList",
    );
    const team = await preparePotOpening({ rpc: client, opener: w.team, ask: askOf(w) });
    expect(team.ok ? "ok" : team.stage === "check" ? team.check.refusal.errorName : team.stage).toBe(
      "TeamKeyOpensHouse",
    );
    const boundary = now(w.client) - (now(w.client) % 300n) + 300n;
    setTime(w.client, boundary - 20n);
    setPriceAccount(w.client, P.SOL_USD_ACCOUNT, "pyth-sol-usd-devnet", { publishTime: boundary - 25n });
    for (const currency of [R.Currency.Sol, R.Currency.Usdc]) {
      const p = await preparePotOpening({
        rpc: client,
        opener: w.creator,
        ask: askOf(w, { deadlineAt: boundary + 7n * P.DAY }),
        currency,
      });
      expect([p.stage, p.ok ? "" : "retry" in p ? p.retry : ""]).toEqual(["timing", CAKE_TRY_AGAIN]);
    }
  });

  test("joins an answer: a first join and a later one, the retry's entry total, in SOL and in USDC with its Turbo", async () => {
    const w = await potWorld();
    rpc = startFakeRpc(w);
    const client = createSolanaRpc(rpc.url);
    const sol = must(await preparePotOpening({ rpc: client, opener: w.creator, ask: askOf(w) }));
    await land(w, sol);
    const usdc = must(
      await preparePotOpening({
        rpc: client,
        opener: w.creator,
        ask: askOf(w, { orderDesc: true }),
        currency: R.Currency.Usdc,
      }),
    );
    await land(w, usdc);
    const baker = await fundedWallet(w);
    const first = must(
      await preparePotJoin({ rpc: client, baker, pot: sol.check.pot as never, answer: 1, amount: P.SOL }),
    );
    expect([first.expectedEntryTotal, first.check.joinIndex, first.check.isFirst]).toEqual([0n, 0, true]);
    expect(first.summary.trusted).toBe(true);
    expect(first.debit.total).toBe(P.SOL + first.debit.rents + first.debit.networkFee);
    expect(failed(await land(w, first))).toBe(false);
    // The retry of a join that landed: signed against the total the first attempt saved.
    const retry = await preparePotJoin({
      rpc: client,
      baker,
      pot: sol.check.pot as never,
      answer: 1,
      amount: P.SOL,
      expectedEntryTotal: 0n,
    });
    expect(retry.ok ? "ok" : retry.stage === "check" ? retry.check.refusal.errorName : retry.stage).toBe(
      "EntryTotalMismatch",
    );
    const later = must(
      await preparePotJoin({ rpc: client, baker, pot: sol.check.pot as never, answer: 1, amount: P.SOL, turbo: true }),
    );
    expect([later.expectedEntryTotal, later.check.joinIndex, later.check.turbo > 0n]).toEqual([P.SOL, 1, true]);
    expect(later.debit.turbo).toBe(later.check.turbo);
    const wrong = await preparePotJoin({ rpc: client, baker, pot: sol.check.pot as never, answer: 3, amount: P.SOL });
    expect(wrong.ok ? "ok" : wrong.stage === "check" ? wrong.check.refusal.errorName : wrong.stage).toBe(
      "AnswerOutOfRange",
    );
    const unit = await usdcBaker(w);
    const u = must(
      await preparePotJoin({
        rpc: client,
        baker: unit,
        pot: usdc.check.pot as never,
        answer: 0,
        amount: 40n * USD,
        turbo: true,
      }),
    );
    expect([u.debit.amount, u.debit.turbo, u.debit.usdc?.amount, u.debit.usdc?.units]).toEqual([
      0n,
      0n,
      40n * USD,
      40n * USD + u.check.turbo,
    ]);
    expect(failed(await land(w, u))).toBe(false);
  });
});
