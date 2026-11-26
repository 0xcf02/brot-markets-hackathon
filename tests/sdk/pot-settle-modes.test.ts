/**
 * Purpose: the SDK's settlement mirrors, builders and summary against the binary in every way a pot's money leaves it
 *          (Sprint 50's fix round, diff audit M2): a winner splits, one answer holding the money is `OneSided`, nobody right
 *          is `NobodyRight`, a void by the house's failure and one by an outside cause refund, a pot with no entry is a refund
 *          and a house pot's creator share is Brot's; each in SOL and, for the first four, in USDC. Every instruction is the
 *          SDK's builder, read by the summary first (`ship`), and each mirror (`potTake`, `potOwed`, `potKept`,
 *          `potOpeningReturn`, `potSponsorReturn`, `potVaultHeld`) is held to what the program did. Needs the SBF build.
 *          Filter: `bun test tests/ -t "the settlement modes against the binary"`.
 * Version: 0.1.0
 * Sprint:  50 (lane qw, the fix round)
 */
import { describe, expect, test } from "bun:test";

import * as R from "@brot/sdk/read";

import { cakeResolveIx } from "../brot/questions-cake-flow";
import { joinPot, potAddPrizeIx, potConfirmIx, recordAll } from "../brot/questions-pot-flow";
import { ask, E8, openPot, potWorld, readPot } from "../brot/questions-pot-kit";
import { expectOk, fundedWallet, send, setTime } from "../brot/setup";
import { USD, usdcBaker } from "../brot/usdc-support";
import { walkPot } from "./pot-settle-walk";

type Join = { who: number; answer: number; amount: bigint; turbo?: bigint };
type End = "confirm" | "void-house" | "void-outside";
const FROM = [60_000n * E8, 100n * E8, 3_000n * E8];
/** The measures that make answer `win` rise most (+10%) and the others fall 2%. */
const measures = (win: number) => FROM.map((v, i) => (i === win ? (v * 110n) / 100n : (v * 98n) / 100n));

async function scenario(o: { usdc: boolean; joins: Join[]; win: number; end?: End; house?: boolean }) {
  const w = await potWorld();
  const unit = o.usdc ? 10n * USD : 10n ** 9n;
  const baker = () => (o.usdc ? usdcBaker(w) : fundedWallet(w, 1_000n));
  const bakers = [await baker(), await baker(), await baker(), await baker()];
  const sponsor = await baker();
  const at = await openPot(w, ask(w, { usdc: o.usdc }), o.house ? "house" : "paid");
  expectOk(at.sent);
  const prizes = !o.house;
  if (prizes) {
    expectOk(await send(w, [await potAddPrizeIx(w, sponsor, at, 500n)]));
    expectOk(await send(w, [await potAddPrizeIx(w, w.creator, at, 20n)]));
  }
  const end = o.end ?? "confirm";
  expectOk((await recordAll(w, at, 0, end === "void-outside" ? [0n, ...FROM.slice(1)] : FROM)).sent);
  for (const j of o.joins)
    expectOk(await joinPot(w, bakers[j.who]!, at, j.answer, j.amount * unit, { turbo: (j.turbo ?? 0n) * unit }));
  setTime(w.client, (readPot(w, at.pot).deadline_at as bigint) + 30n);
  // A measure published 61 s late is stale (the house's failure); a baseline of zero is unreadable (an outside cause).
  expectOk((await recordAll(w, at, 1, measures(o.win), end === "void-house" ? 61n : undefined)).sent);
  expectOk(await send(w, [cakeResolveIx(at.cake, at.pot)]));
  expectOk(await send(w, [await potConfirmIx(w.team, at.pot)]));
  const creator = R.decodePot({
    owner: R.PROGRAM_ID,
    data: new Uint8Array(w.client.svm.getAccount(at.pot).data as never),
  }).creator;
  return walkPot({
    w,
    o: at,
    bakers: bakers.map((b) => b.address),
    sponsors: prizes ? [sponsor.address, w.creator.address] : [],
    payer: creator,
    usdc: o.usdc,
  });
}

const SPLIT: Join[] = [
  { who: 0, answer: 0, amount: 1n },
  { who: 1, answer: 1, amount: 2n, turbo: 1n },
  { who: 2, answer: 2, amount: 1n },
  { who: 0, answer: 1, amount: 1n },
];
const ONE: Join[] = [
  { who: 0, answer: 1, amount: 2n },
  { who: 1, answer: 1, amount: 1n, turbo: 1n },
  { who: 2, answer: 1, amount: 1n },
];
const NOBODY: Join[] = [
  { who: 0, answer: 0, amount: 2n },
  { who: 1, answer: 1, amount: 1n, turbo: 1n },
  { who: 2, answer: 1, amount: 1n },
];

describe("the settlement modes against the binary", () => {
  for (const usdc of [false, true]) {
    const name = usdc ? "USDC" : "SOL";
    test(`${name}: a winner splits`, async () => {
      expect((await scenario({ usdc, joins: SPLIT, win: 1 })).mode).toBe(R.PotSettleMode.Split);
    });
    test(`${name}: one answer holding the money is OneSided`, async () => {
      expect((await scenario({ usdc, joins: ONE, win: 1 })).mode).toBe(R.PotSettleMode.OneSided);
    });
    test(`${name}: nobody right returns the money less the fee and the share, the prize back`, async () => {
      const r = await scenario({ usdc, joins: NOBODY, win: 2 });
      expect([r.mode, r.back.prize > 0n]).toEqual([R.PotSettleMode.NobodyRight, true]);
    });
    test(`${name}: a void by the house's failure returns everything, the opening fee included`, async () => {
      const r = await scenario({ usdc, joins: SPLIT, win: 1, end: "void-house" });
      expect([r.mode, r.voidReason, r.back.opening > 0n]).toEqual([
        R.PotSettleMode.Refund,
        R.VoidReason.StaleFeed,
        true,
      ]);
    });
    test(`${name}: a void by an outside cause refunds the entries and Brot keeps the opening fee`, async () => {
      const r = await scenario({ usdc, joins: SPLIT, win: 1, end: "void-outside" });
      expect([r.mode, r.voidReason, r.back.opening]).toEqual([
        R.PotSettleMode.Refund,
        R.VoidReason.UnreadableAccount,
        0n,
      ]);
    });
  }
  test("SOL: a pot with no entry is a refund and the opening prize comes back", async () => {
    const r = await scenario({ usdc: false, joins: [], win: 1 });
    expect([r.mode, r.back.prize > 0n]).toEqual([R.PotSettleMode.Refund, true]);
  });
  test("SOL: a house pot's creator share is Brot's and moves with its fee", async () => {
    const r = await scenario({ usdc: false, joins: SPLIT, win: 1, house: true });
    expect([r.mode, r.kept.houseShare > 0n]).toEqual([R.PotSettleMode.Split, true]);
  });
});
