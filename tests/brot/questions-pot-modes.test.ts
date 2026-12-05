/**
 * Purpose: every way a pot's money leaves it (QUESTION-FORMATS-SPEC 1.0.5 sections 7.2 to 7.5, I25, I27), through the
 *          binary in LiteSVM, in SOL and in USDC: a winner (`Split`), one answer holding the money (`OneSided`), nobody
 *          right (`NobodyRight`), a void by the house's failure and by an outside cause, a pot with no entry, a cancelled
 *          pot, and the 30-day backstop with no tally. Each is taken to its close; the books equal the vault after every
 *          instruction and every lamport and unit has a named payee at the end. Needs the SBF build. Filter:
 *          `bun test tests/ -t "pot modes"`.
 * Version: 0.1.0
 * Sprint:  50 (the pot's tally, snapshot, payments and close)
 */
import { describe, expect, test } from "bun:test";

import * as P from "./program";
import { cakeResolveIx, later } from "./questions-cake-flow";
import { joinPot, potAddPrizeIx, potCancelIx, potConfirmIx, recordAll } from "./questions-pot-flow";
import { ask, E8, openPot, potWorld, readPot } from "./questions-pot-kit";
import { gone, potCloseIx, settleAll, stepBooks, total, type Run } from "./questions-pot-settle-kit";
import { expectOk, fundedWallet, send, setTime } from "./setup";
import { USD, usdcBaker } from "./usdc-support";

type End = "confirm" | "lapse" | "void-house" | "void-outside" | "cancel" | "backstop";
type Join = { who: number; answer: number; amount: bigint; turbo?: bigint };

const FROM = [60_000n * E8, 100n * E8, 3_000n * E8];
/** The measures that make answer `win` rise most (+10%) and the others fall 2%. */
const measures = (win: number) => FROM.map((v, i) => (i === win ? (v * 110n) / 100n : (v * 98n) / 100n));

async function run(o: { usdc: boolean; joins: Join[]; win: number; end?: End; prizes?: boolean; page?: number }) {
  const w = await potWorld();
  const unit = o.usdc ? 10n * USD : 10n ** 9n;
  const baker = () => (o.usdc ? usdcBaker(w) : fundedWallet(w, 1_000n));
  const bakers = [await baker(), await baker(), await baker(), await baker()];
  const sponsor = await baker();
  const wallets = [w.creator.address, sponsor.address, ...bakers.map((b) => b.address)];
  const before = await total(w, wallets, [], o.usdc);
  const a = ask(w, { usdc: o.usdc });
  const at = await openPot(w, a);
  expectOk(at.sent);
  const accounts = [at.pot, at.vault, at.cake, at.question];
  const end = o.end ?? "confirm";
  const sponsors = o.prizes ? [sponsor.address, w.creator.address] : [];
  if (o.prizes) {
    expectOk(await send(w, [await potAddPrizeIx(w, sponsor, at, 500n)]));
    expectOk(await send(w, [await potAddPrizeIx(w, w.creator, at, 20n)]));
  }
  if (end === "cancel") {
    expectOk(await send(w, [await potCancelIx(w.creator, at.pot)]));
    const log = await settleAll(w, at, [], { payer: w.creator.address, sponsors, cancelled: true });
    return { w, at, log, before, after: await total(w, wallets, accounts, o.usdc), accounts, pot: undefined };
  }
  const unreadable = end === "void-outside";
  expectOk((await recordAll(w, at, 0, unreadable ? [0n, ...FROM.slice(1)] : FROM)).sent);
  for (const j of o.joins) {
    expectOk(await joinPot(w, bakers[j.who]!, at, j.answer, j.amount * unit, { turbo: (j.turbo ?? 0n) * unit }));
  }
  setTime(w.client, (readPot(w, at.pot).deadline_at as bigint) + 30n);
  // A measure published 61 s late is stale (`StaleFeed`, the house's failure); a baseline of zero is unreadable (an
  // outside cause): the Cake's own automatic voids, which the team confirms.
  expectOk((await recordAll(w, at, 1, measures(o.win), end === "void-house" ? 61n : undefined)).sent);
  expectOk(await send(w, [cakeResolveIx(at.cake, at.pot)]));
  if (end === "lapse") {
    later(w, 12n * 3_600n + 1n);
  } else {
    expectOk(await send(w, [await potConfirmIx(w.team, at.pot)]));
  }
  if (end === "backstop") later(w, 30n * 86_400n + 1n);
  const bakerKeys = bakers.map((b) => b.address);
  const flow = { page: o.page, sponsors, payer: w.creator.address, stopBeforeClose: true };
  const log: Run[] = await settleAll(w, at, bakerKeys, { ...flow, tally: end === "backstop" ? "after" : "before" });
  const pot = readPot(w, at.pot);
  await stepBooks(w, at, "pot_close", await potCloseIx(w, at, w.creator.address), log);
  return { w, at, log, before, after: await total(w, wallets, accounts, o.usdc), accounts, pot };
}

const SPLIT: Join[] = [
  { who: 0, answer: 0, amount: 1n },
  { who: 1, answer: 1, amount: 2n, turbo: 1n },
  { who: 2, answer: 2, amount: 1n },
  { who: 0, answer: 1, amount: 1n },
];

/** The closed pot: every account gone, every lamport and unit at a named payee. */
function closed(r: Awaited<ReturnType<typeof run>>, usdc: boolean) {
  for (const account of r.accounts) expect(gone(r.w, account)).toBe(true);
  if (usdc) expect(gone(r.w, r.at.tokenVault)).toBe(true);
  expect(r.after).toEqual(r.before);
}

describe("pot modes", () => {
  for (const usdc of [false, true]) {
    const name = usdc ? "USDC" : "SOL";
    test(`${name}: a winner splits, with every prize`, async () => {
      const r = await run({ usdc, joins: SPLIT, win: 1, prizes: true });
      expect([r.pot!.settle_mode, r.pot!.void_reason, r.pot!.backstop, r.pot!.winners]).toEqual([0, 0, 0, 0b010]);
      closed(r, usdc);
    });
    test(`${name}: one answer holding the money is OneSided, the prize and the sponsors' parts back`, async () => {
      const joins: Join[] = [
        { who: 0, answer: 1, amount: 2n },
        { who: 1, answer: 1, amount: 1n, turbo: 1n },
        { who: 2, answer: 1, amount: 1n },
      ];
      const r = await run({ usdc, joins, win: 1, prizes: true });
      expect(r.pot!.settle_mode).toBe(1);
      expect((r.pot!.one_sided_fees as bigint) > 0n).toBe(true);
      closed(r, usdc);
    });
    test(`${name}: nobody right returns the money less the fee and the share, the prize back`, async () => {
      const joins: Join[] = [
        { who: 0, answer: 0, amount: 2n },
        { who: 1, answer: 1, amount: 1n, turbo: 1n },
        { who: 2, answer: 1, amount: 1n },
      ];
      const r = await run({ usdc, joins, win: 2, prizes: true });
      expect([r.pot!.settle_mode, r.pot!.winners]).toEqual([2, 0b100]);
      // Brot's fee is 10% of every early entry, uncapped (section 7.4).
      expect(r.pot!.snapshot.fee).toBe(((r.pot!.snapshot.early_wrong as bigint) * 1_000n + 9_999n) / 10_000n);
      closed(r, usdc);
    });
    test(`${name}: a void by the house's failure returns everything, the opening fee included`, async () => {
      const r = await run({ usdc, joins: SPLIT, win: 1, end: "void-house", prizes: true });
      expect([r.pot!.settle_mode, r.pot!.void_reason]).toEqual([3, P.VoidReason.StaleFeed]);
      closed(r, usdc);
    });
    test(`${name}: a void by an outside cause refunds the entries and Brot keeps the opening fee`, async () => {
      const r = await run({ usdc, joins: SPLIT, win: 1, end: "void-outside", prizes: true });
      expect([r.pot!.settle_mode, r.pot!.void_reason]).toEqual([3, P.VoidReason.UnreadableAccount]);
      closed(r, usdc);
    });
    test(`${name}: a pot with no entry returns the prize and keeps the opening fee`, async () => {
      const r = await run({ usdc, joins: [], win: 1, prizes: true });
      expect([r.pot!.settle_mode, r.pot!.status, r.pot!.entry_count]).toEqual([3, P.Status.Settled, 0]);
      closed(r, usdc);
    });
    test(`${name}: a cancelled pot settles from Settled and closes its question marker`, async () => {
      const r = await run({ usdc, joins: [], win: 0, end: "cancel", prizes: true });
      closed(r, usdc);
      // The same question can be opened again once its marker is gone.
      const again = await openPot(r.w, ask(r.w, { usdc }), "paid", { at: r.at });
      expectOk(again.sent);
    });
    test(`${name}: the 30-day backstop refunds everything with no tally, the joins close for their rent after`, async () => {
      const r = await run({ usdc, joins: SPLIT, win: 1, end: "backstop", prizes: true, page: 1 });
      expect([r.pot!.settle_mode, r.pot!.void_reason, r.pot!.backstop]).toEqual([3, P.VoidReason.MissedWindow, 1]);
      const finalized = r.log.find((l) => l.label === "pot_finalize")!.sent.events[0]!;
      expect([finalized.data.backstop, finalized.data.winners]).toEqual([true, 0]);
      closed(r, usdc);
    });
    test(`${name}: a question nobody finalized is tallied for a winner, then the lapse takes the result`, async () => {
      const r = await run({ usdc, joins: SPLIT, win: 1, end: "lapse", prizes: false });
      expect([r.pot!.settle_mode, r.pot!.backstop]).toEqual([0, 0]);
      closed(r, usdc);
    });
  }
});
