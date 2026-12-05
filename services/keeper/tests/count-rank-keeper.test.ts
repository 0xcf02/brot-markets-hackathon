/**
 * Purpose: the keeper alone drives F10 "how many" and F11 "the ranking" (questions 97 and 98's shape on BTC, SOL and ETH) from an
 *          opened pot with joins to a closed one, on LiteSVM, in SOL and in USDC, against lane qp's program (Sprint 51, lane
 *          qs; QUESTION-FORMATS-SPEC 1.0.5 sections 6.10 and 6.11): the baselines at the opening, the measures at the deadline,
 *          `cake_resolve`, then the pot's own duties to its close, every lamport and unit at a named payee. Nothing of these
 *          formats needed a rule of its own in the keeper: they ride the records of Sprint 47 and 50, and this holds that they do.
 * Version: 0.1.0
 * Sprint:  51 (lane qs)
 */
import { describe, expect, test } from "bun:test";
import { Status } from "@brot/sdk/read";

import { later, minuteOf } from "../../../tests/brot/questions-cake-flow";
import { readCake } from "../../../tests/brot/questions-cake-read";
import { joinPot } from "../../../tests/brot/questions-pot-flow";
import { ask, E8, openPot, PotFormat, potWorld, readPot } from "../../../tests/brot/questions-pot-kit";
import { gone, total } from "../../../tests/brot/questions-pot-settle-kit";
import { expectOk, fundedWallet, setTime } from "../../../tests/brot/setup";
import { USD, usdcBaker } from "../../../tests/brot/usdc-support";
import { potKeeperOn } from "./kit/pot-keeper";
import { served } from "./kit/served";

const FORMATS = (1 << 2) | (1 << PotFormat.HowMany) | (1 << PotFormat.Ranking);
/** Question 97's shape: ranges {0}, {1}, {2 or 3}; the minimum change M = 0; the higher. */
const countAsk = (w: Parameters<typeof ask>[0], usdc: boolean) =>
  ask(w, {
    ...{ format: PotFormat.HowMany, answerCount: 3, orderDesc: 0, usdc },
    values: [1n, 2n, 0n, 0n, 0n, 0n, 0n, 0n],
  });
const rankAsk = (w: Parameters<typeof ask>[0], usdc: boolean) =>
  ask(w, { format: PotFormat.Ranking, answerCount: 6, usdc });

/** BTC, SOL and ETH start at US$100 and end at `ends`. */
async function life(
  usdc: boolean,
  make: (w: Parameters<typeof ask>[0], usdc: boolean) => ReturnType<typeof ask>,
  ends: bigint[],
) {
  const w = await potWorld({ formats: FORMATS });
  const state = { opens: 0n };
  const k = await potKeeperOn(w, {
    what: (t) => (t === state.opens ? 0 : 1),
    prices: {
      "pyth-btc-usd-devnet": [100n * E8, ends[0]! * E8],
      "pyth-sol-usd-devnet": [100n * E8, ends[1]! * E8],
      "pyth-eth-usd-devnet": [100n * E8, ends[2]! * E8],
    } as never,
  });
  const unit = usdc ? 10n * USD : 1_000_000_000n;
  const people = [];
  for (let i = 0; i < 3; i++) people.push(usdc ? await usdcBaker(w) : await fundedWallet(w, 1_000n));
  const wallets = [w.creator.address, ...people.map((p) => p.address)];
  const before = await total(w, wallets, [], usdc);
  const at = await openPot(w, make(w, usdc), "paid");
  expectOk(at.sent);
  state.opens = minuteOf(readPot(w, at.pot).opens_at as bigint);
  for (const [i, p] of people.entries()) expectOk(await joinPot(w, p, at, i, BigInt(i + 1) * unit));
  return { w, k, at, wallets, before, usdc, accounts: [at.pot, at.vault, at.cake, at.question] };
}

/** The keeper's runs to the pot's close: baselines, measures, `cake_resolve`, the review window, the settlement. */
async function drive(l: Awaited<ReturnType<typeof life>>) {
  const { w, at, k } = l;
  later(w, 10n);
  expect((await k.cycle()).report.recorded).toBe(3);
  setTime(w.client, (readPot(w, at.pot).deadline_at as bigint) + 30n);
  expect((await k.cycle()).report.recorded).toBe(3);
  // As served from the program's own events, once recorded: the baselines and measures, no verdict yet (`final` only after the result).
  const recorded = await served(k, w, at.pot, "open");
  expect(["count", "rank"]).toContain(recorded.view.kind);
  expect(recorded.view.subjects.every((s: { baseline: string | null }) => s.baseline !== null)).toBe(true);
  expect(recorded.view.subjects.every((s: { met?: boolean | null }) => s.met === null || s.met === undefined)).toBe(
    true,
  );
  expect(recorded.winners).toBeNull();
  expect((await k.cycle()).report.resolved).toBe(1);
  expect(readPot(w, at.pot).status).toBe(Status.InReview);
  const winners = readCake(w, at.cake).winners;
  const review = await served(k, w, at.pot, "in_review");
  expect(review.winners).toEqual(
    Array.from({ length: 6 }, (_, i) => i).filter((i) => Math.floor(winners / 2 ** i) % 2 === 1),
  );
  setTime(w.client, (readPot(w, at.pot).review_ends_at as bigint) + 1n);
  for (let run = 0; run < 8 && !gone(w, at.pot); run++) await k.cycle();
  for (const account of l.accounts) expect(gone(w, account)).toBe(true);
  expect((await served(k, w, at.pot, "closed")).settle_mode).toBe("Split");
  expect(await total(w, l.wallets, l.accounts, l.usdc)).toEqual(l.before);
  expect(k.alerts.filter((a) => a.startsWith("pot_step_spent"))).toEqual([]);
  expect(k.logs.filter((e) => e.event === "pot-error")).toEqual([]);
  return winners;
}

describe("the keeper drives F10 and F11", () => {
  for (const usdc of [false, true]) {
    test(`${usdc ? "USDC" : "SOL"}: how many of three end higher (two do): the range {2 or 3} wins and the pot closes to the last unit`, async () => {
      expect(await drive(await life(usdc, countAsk, [110n, 120n, 90n]))).toBe(0b100);
    }, 120_000);

    test(`${usdc ? "USDC" : "SOL"}: the order of three by their change: the biggest first wins and the pot closes to the last unit`, async () => {
      // BTC +3%, SOL +10%, ETH -10%: SOL, BTC, ETH is the order [1, 0, 2], the third of the six (index 2).
      expect(await drive(await life(usdc, rankAsk, [103n, 110n, 90n]))).toBe(0b000100);
    }, 120_000);
  }
});
