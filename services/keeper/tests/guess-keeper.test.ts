/**
 * Purpose: the keeper alone drives a typed guess (question 79's shape: the SOL/USD price at the deadline, guesses on a grid of US$100 to US$200
 *          in steps of US$1) from an opened pot with guesses to a closed one on LiteSVM, in SOL and in USDC (Sprint 52, lane qs;
 *          QUESTION-FORMATS-SPEC 1.0.5 section 6.7; lane qp's interface), against lane qp's program and lane qw's SDK: the keeper records the
 *          measure at the deadline, claims the radius it computes from the public joins in `cake_resolve` (ONE pass confirms it, Sprint 53: rule CN), tallies every
 *          entry once the question is final, finalizes, pays and closes to the last unit; the guesses inside the radius are paid and the
 *          others lose. With a HOSTILE wrong claim made first by another wallet, the pass fails and the keeper recounts (`pot_guess_recount`,
 *          then each entry tallied with zero joins) until the program confirms a radius, within its bound, and the pot closes to the last unit
 *          with the same winners. The indexer and the route serve each step (the claim, the passes, the confirmed radius, the winners).
 *          A pot nobody guessed in is finalized with no tally. Needs the SBF build (the devnet one).
 * Version: 0.1.0
 * Sprint:  52 (lane qs)
 */
import { describe, expect, test } from "bun:test";
import { Status, VoidReason } from "@brot/sdk/read";

import * as P from "../../../tests/brot/program";
import { cakeResolveIx } from "../../../tests/brot/questions-cake-flow";
import { joinPot } from "../../../tests/brot/questions-pot-flow";
import { ask, E8, openPot, PotFormat, potWorld, readPot } from "../../../tests/brot/questions-pot-kit";
import { gone, total } from "../../../tests/brot/questions-pot-settle-kit";
import { readCake } from "../../../tests/brot/questions-cake-read";
import { expectOk, fundedWallet, send, setTime } from "../../../tests/brot/setup";
import { USD, usdcBaker } from "../../../tests/brot/usdc-support";
import { potKeeperOn } from "./kit/pot-keeper";
import { served } from "./kit/served";

const FORMATS = 0b1_0000_1111; // the guess kit's: the formats the world switches on
const MEASURED = 150n * E8;
/**
 * Five guesses and their stakes, in units of the pot's unit (rule CN, Sprint 53): the band is a tenth of the COUNTING wallets, so ONE wallet. The
 * guess ON the value stakes the pot's minimum entry, which is under the counting minimum (ten times it): it does not count, so the band is the
 * nearest counting wallet (distance 5) and the radius 5, as the weighted band's was; the dust inside it wins without having counted.
 */
const DUST = 0n; // the pot's own minimum entry, read at the opening
const GUESSES: [bigint, bigint][] = [
  [140n * E8, 1n], // distance 10
  [150n * E8, DUST], // distance 0, a stake below the counting minimum
  [155n * E8, 1n], // distance 5
  [190n * E8, 5n], // distance 40
  [100n * E8, 5n], // distance 50
];

async function opened(usdc: boolean, o: { guessers?: boolean; measured?: bigint } = {}) {
  const w = await potWorld({ formats: FORMATS });
  const k = await potKeeperOn(w, { priceAt: () => o.measured ?? MEASURED });
  const baker = () => (usdc ? usdcBaker(w) : fundedWallet(w, 1_000n));
  const people = await Promise.all(GUESSES.map(() => baker()));
  const wallets = [w.creator.address, ...people.map((p) => p.address)];
  const before = await total(w, wallets, [], usdc);
  const a = ask(w, { usdc, feeds: ["SOL"], format: PotFormat.Guess, answerCount: 0, values: [100n * E8, 200n * E8, E8] });
  const at = await openPot(w, a, "paid", { extra: [P.SOL_USD_ACCOUNT] });
  expectOk(at.sent);
  const unit = usdc ? 10n * USD : 1_000_000_000n;
  const dust = readPot(w, at.pot).min_entry_lamports as bigint;
  if (o.guessers !== false)
    for (const [i, [guess, n]] of GUESSES.entries())
      expectOk(await joinPot(w, people[i]!, at, 0, n === DUST ? dust : n * unit, { guess }));
  const accounts = [at.pot, at.vault, at.cake, at.question];
  return { w, k, at, people, wallets, before, usdc, accounts, deadline: readPot(w, at.pot).deadline_at as bigint };
}

/** The keeper's runs to the review: the measure at the deadline, then `cake_resolve` with its claim. */
async function toResolve(l: Awaited<ReturnType<typeof opened>>, hostile?: bigint) {
  const { w, k, at } = l;
  const gpa = () => k.chain.calls.filter((m) => m === "getProgramAccounts").length;
  setTime(w.client, l.deadline + 30n);
  const a = gpa();
  expect((await k.cycle()).report.recorded).toBe(1);
  const record = gpa() - a; // what a cycle reads with the pot known: the same each cycle
  // Another wallet resolves first with a wrong radius (anyone may): the program takes it as the claim of the first pass.
  if (hostile !== undefined) expectOk(await send(w, [cakeResolveIx(at.cake, at.pot, hostile)]));
  else {
    const b = gpa();
    expect((await k.cycle()).report.resolved).toBe(1);
    // The claim lists the pot's entries ONCE (one getProgramAccounts; Sprint 53: it was two, the joins' too, but a tally closes the joins and a recount
    // needs the claim as well), whatever the number of guesses: a 200-guess pot is the same call (filtered by the pot's own address), and a retry sends the cached claim.
    expect(gpa() - b - record).toBe(1);
  }
  expect(readPot(w, at.pot).status).toBe(Status.InReview);
}

async function toClose(l: Awaited<ReturnType<typeof opened>>, max = 16) {
  const { w, k, at } = l;
  setTime(w.client, (readPot(w, at.pot).review_ends_at as bigint) + 1n);
  let runs = 0;
  while (!gone(w, at.pot) && runs++ < max) {
    await k.cycle();
    // A later pass sends bytes an earlier one sent (the recount, a tally of zero joins): on a cluster a new slot makes them a new
    // transaction; here the kept blockhash would make them duplicates the fake RPC drops, so each run starts on a new one.
    w.client.svm.expireBlockhash();
  }
}

describe("the keeper drives a typed guess", () => {
  for (const usdc of [false, true]) {
    test(`79 in ${usdc ? "USDC" : "SOL"}: its own right claim confirms in one pass; every pot closes to the last unit`, async () => {
      const l = await opened(usdc);
      await toResolve(l);
      const cake = readCake(l.w, l.at.cake);
      expect(cake.measured).toBe(MEASURED);
      expect(cake.radius).toBe(5n * E8); // the nearest counting wallet (5) is a tenth of the four that count; the dust at 0 is inside it and wins
      expect(readPot(l.w, l.at.pot)).toMatchObject({ guess_state: 1, guess_radius: 5n * E8 });
      const open = await served(l.k, l.w, l.at.pot, "in_review");
      expect(open.view).toMatchObject({ kind: "guess", final: true, claimed_radius: String(5n * E8), measured: String(MEASURED) });
      await toClose(l);
      for (const account of l.accounts) expect(gone(l.w, account)).toBe(true);
      expect(await total(l.w, l.wallets, l.accounts, usdc)).toEqual(l.before);
      const closed = await served(l.k, l.w, l.at.pot, "closed");
      expect(closed.view).toMatchObject({ state: "confirmed", pass_count: 1, confirmed_radius: String(5n * E8), winners: 2 });
      // The guesses are served as VALUES only (decision 9): ascending, no wallet, no amount, no time, no distance, no flag.
      const values = GUESSES.map(([g]) => String(g)).sort((a, b) => (BigInt(a) < BigInt(b) ? -1 : 1));
      expect([closed.view.guess_count, closed.view.guesses]).toEqual([5, values]);
      const text = JSON.stringify(closed.view);
      for (const person of l.people) expect(text).not.toContain(person.address);
      for (const field of ["baker", "joined_at", "distance", "within"]) expect(text).not.toContain(field);
      expect(l.k.alerts.filter((a) => a.startsWith("pot_step_spent") || a.startsWith("guess_pass"))).toEqual([]);
      expect(l.k.logs.filter((e) => e.event === "pot-error" || e.event === "guess-claim")).toEqual([]);
    }, 240_000);
  }

  test("a hostile wrong claim made first by another wallet is recounted until the program confirms the right radius", async () => {
    const l = await opened(false);
    await toResolve(l, 40n * E8); // a radius that holds far more than a tenth: the first pass says too large
    expect(readCake(l.w, l.at.cake).radius).toBe(40n * E8);
    await toClose(l);
    for (const account of l.accounts) expect(gone(l.w, account)).toBe(true);
    expect(await total(l.w, l.wallets, l.accounts, false)).toEqual(l.before);
    const closed = await served(l.k, l.w, l.at.pot, "closed");
    // Sprint 53: the recount carries the keeper's own right claim (5) beside the program's median, so the second pass confirms it: two passes in all (the
    // test said `> 1`, any number). The median alone would bisect the 51 distances for several passes.
    expect(closed.view.pass_count).toBe(2);
    expect(closed.view).toMatchObject({ state: "confirmed", confirmed_radius: String(5n * E8), winners: 2 });
    expect(closed.view.passes[0]).toEqual({ pass: 1, radius: String(40n * E8) });
    expect(closed.view.passes[1]).toEqual({ pass: 2, radius: String(5n * E8), confirmed_radius: String(5n * E8) }); // the claim of the recount: the right radius, and the pass names what it confirmed
    expect(l.k.alerts.filter((a) => a.startsWith("pot_step_spent"))).toEqual([]);
    // A recount that finishes inside one run is still heard of (coordinator M1): one `extra_pass` a pot a day, whatever the passes.
    expect(l.k.alerts.filter((a) => a.startsWith("guess_pass"))).toHaveLength(1);
  }, 240_000);

  test("a measure at or below zero: the keeper reads no join and claims nothing, the program voids StaleFeed, everything comes back", async () => {
    const l = await opened(false, { measured: 0n });
    const { w, k, at } = l;
    setTime(w.client, l.deadline + 30n);
    const gpa = () => k.chain.calls.filter((m) => m === "getProgramAccounts").length;
    const start = gpa();
    expect((await k.cycle()).report.recorded).toBe(1);
    const cycle = gpa() - start; // what a cycle lists with the pot known: the same each cycle
    const before = gpa();
    expect((await k.cycle()).report.resolved).toBe(1);
    expect(gpa() - before).toBe(cycle); // nothing more: the claim of a right price costs one more (guess-keeper's first test)
    expect(k.logs.filter((e) => e.event === "guess-claim")).toEqual([]);
    expect(readPot(w, at.pot)).toMatchObject({ status: Status.InReview, void_reason: VoidReason.StaleFeed });
    const view = await served(k, w, at.pot, "in_review");
    expect(view.view).toMatchObject({ kind: "guess", state: "refunded", final: false, measured: null, claimed_radius: null, confirmed_radius: null });
    await toClose(l);
    for (const account of l.accounts) expect(gone(w, account)).toBe(true);
    expect(await total(w, l.wallets, l.accounts, false)).toEqual(l.before); // every wallet whole, the opening fee included
  }, 240_000);

  test("a pot nobody guessed in is finalized with no tally and closes", async () => {
    const l = await opened(false, { guessers: false });
    await toResolve(l);
    await toClose(l);
    for (const account of l.accounts) expect(gone(l.w, account)).toBe(true);
    expect(await total(l.w, l.wallets, l.accounts, false)).toEqual(l.before);
    // Nothing was counted: the page says so, never "confirmed" with no radius.
    const closed = await served(l.k, l.w, l.at.pot, "closed");
    expect(closed.view).toMatchObject({ state: "empty", guess_count: 0, guesses: [], confirmed_radius: null, winners: null });
  }, 120_000);
});
