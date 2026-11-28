/**
 * Purpose: what a guess pot of 200 guesses costs the keeper from its resolution to its close, COUNTED on LiteSVM (Sprint 52's fix round,
 *          coordinator M2; the brief's item 8, last bullet): every RPC method the keeper called, by name, with its own right claim (one pass)
 *          and after a hostile wrong claim made first by another wallet (the passes after it, recounted), each pot closed to the last unit; the
 *          hostile pot's extra passes are listed ONCE a run, not once a round (red team H1), and fit the bound of a day. The figures are written
 *          to the test's output and pinned loosely here; the log of the session carries them.
 * Version: 0.2.0 (Sprint 53: the recount carries the claim, so a hostile first claim is two passes; the million-point day needs the claim unreadable; 0.1.0)
 * Sprint:  52 (lane qs: the fix round); 53
 */
import { describe, expect, test } from "bun:test";
import { Status } from "@brot/sdk/read";

import * as P from "../../../tests/brot/program";
import { cakeResolveIx } from "../../../tests/brot/questions-cake-flow";
import { joinPot } from "../../../tests/brot/questions-pot-flow";
import { ask, E8, openPot, PotFormat, potWorld, readPot } from "../../../tests/brot/questions-pot-kit";
import { gone, total } from "../../../tests/brot/questions-pot-settle-kit";
import { expectOk, fundedWallet, send, setTime } from "../../../tests/brot/setup";
import { PASS_SENDS_PER_DAY } from "../src/guess-budget";
import { potKeeperOn } from "./kit/pot-keeper";

const FORMATS = 0b1_0000_1111;
const MEASURED = 150n * E8;
const N = 200;
const sendsToday = (k: { chain: { calls: string[] } }) => k.chain.calls.filter((m) => m === "sendTransaction").length;

/** `N` wallets, one guess each on the grid of 101 points (US$100 to US$200), one unit each: the right radius is a few points wide. */
async function opened(step = E8) {
  const w = await potWorld({ formats: FORMATS });
  const k = await potKeeperOn(w, { priceAt: () => MEASURED });
  const people = await Promise.all(Array.from({ length: N }, () => fundedWallet(w, 10n)));
  const wallets = [w.creator.address, ...people.map((p) => p.address)];
  const before = await total(w, wallets, [], false);
  const a = ask(w, { usdc: false, feeds: ["SOL"], format: PotFormat.Guess, answerCount: 0, values: [100n * E8, 200n * E8, step] });
  const at = await openPot(w, a, "paid", { extra: [P.SOL_USD_ACCOUNT] });
  expectOk(at.sent);
  for (const [i, p] of people.entries())
    expectOk(await joinPot(w, p, at, 0, 1_000_000_000n, { guess: (100n + BigInt((i * 37) % 101)) * E8 }));
  return { w, k, at, wallets, before, accounts: [at.pot, at.vault, at.cake, at.question], deadline: readPot(w, at.pot).deadline_at as bigint };
}

/** Every method the keeper called since `from`, counted by name. */
const callsSince = (k: Awaited<ReturnType<typeof opened>>["k"], from: number) => {
  const out: Record<string, number> = {};
  for (const m of k.chain.calls.slice(from)) out[m] = (out[m] ?? 0) + 1;
  return out;
};

async function runToClose(l: Awaited<ReturnType<typeof opened>>, hostile: bigint | null) {
  const { w, k, at } = l;
  setTime(w.client, l.deadline + 30n);
  expect((await k.cycle()).report.recorded).toBe(1);
  if (hostile !== null) expectOk(await send(w, [cakeResolveIx(at.cake, at.pot, hostile)]));
  const from = k.chain.calls.length;
  if (hostile === null) expect((await k.cycle()).report.resolved).toBe(1);
  expect(readPot(w, at.pot).status).toBe(Status.InReview);
  setTime(w.client, (readPot(w, at.pot).review_ends_at as bigint) + 1n);
  let runs = 0;
  while (!gone(w, at.pot) && runs++ < 60) {
    await k.cycle();
    w.client.svm.expireBlockhash();
  }
  return { calls: callsSince(k, from), runs };
}

describe("a guess pot of 200 guesses, from its resolution to its close", () => {
  test("its own right claim: one pass; every call counted; closed to the last unit", async () => {
    const l = await opened();
    const { calls, runs } = await runToClose(l, null);
    console.log("200 guesses, own claim:", JSON.stringify(calls), "runs", runs);
    for (const account of l.accounts) expect(gone(l.w, account)).toBe(true);
    expect(await total(l.w, l.wallets, l.accounts, false)).toEqual(l.before);
    // The claim lists the pot's entries once (one getProgramAccounts since Sprint 53: the joins are not read); the rest are the entries' listings of the pass and the payments.
    // The counted figures, asserted and not only printed (Sprint 53's fix round, coordinator L5): the zero-join tallies it planned for counted entries are gone.
    expect([calls.sendTransaction, calls.getProgramAccounts, calls.getMultipleAccounts, calls.simulateTransaction, runs]).toEqual([69, 22, 31, 69, 4]);
    expect(l.k.alerts.filter((a) => a.startsWith("guess_pass") || a.startsWith("pot_step_spent"))).toEqual([]);
    expect(l.k.logs.filter((x) => x.event === "pot-refused")).toEqual([]); // no step the program refuses (it was 16 `RecountNotAllowed` on this pot: Sprint 53's fix round)
  }, 600_000);

  test("a hostile wrong claim: the recounts list the entries once a run, fit the daily bound, and close to the last unit", async () => {
    const l = await opened();
    const { calls, runs } = await runToClose(l, 40n * E8);
    console.log("200 guesses, hostile claim:", JSON.stringify(calls), "runs", runs);
    for (const account of l.accounts) expect(gone(l.w, account)).toBe(true);
    expect(await total(l.w, l.wallets, l.accounts, false)).toEqual(l.before);
    expect(l.k.alerts.filter((a) => a.startsWith("guess_pass"))).toHaveLength(1); // one extra_pass, not one a pass
    expect(l.k.logs.filter((x) => x.event === "pot-refused")).toEqual([]); // 0 refusals on 200 guesses (it was 16: the next round planned a zero-join tally for each entry a page had counted)
    expect(l.k.alerts.filter((a) => a.includes("daily"))).toEqual([]); // two passes (the recount carries the right claim): 94 sends in all, 21 of them the second pass's
    expect(PASS_SENDS_PER_DAY).toBe(200);
    // 94 sends (199 before the pair pass: a right claim in the recount ends the search at pass 2), the entries listed once a run (24; 43 before), 95 simulations (110 before
    // the fix round: the 16 refused zero-join tallies, one extra simulation each, are gone), 41 reads of the pots, 5 runs.
    expect([calls.sendTransaction, calls.getProgramAccounts, calls.getMultipleAccounts, calls.simulateTransaction, runs]).toEqual([94, 24, 41, 95, 5]);
  }, 900_000);

  test("a grid of a million points, a hostile claim and the keeper's own claim unreadable: the passes from the second on stop at the day's bound, say so once, and finish the next day", async () => {
    const l = await opened(10_000n); // (200 - 100) x 10^8 / 10^4 + 1 = 1,000,001 points: 500,001 distances, 19 passes in all, 18 after the first
    const { w, k, at } = l;
    // The claim's own read is the only `getProgramAccounts` at `confirmed` naming the pot: a node that fails it leaves the recounts to go with the claim 0 after the hour
    // (the machine's clock moves an hour a run), which is not the radius: the median alone bisects, up to the program's bound, the worst case the daily bound is for.
    k.chain.answer("getProgramAccounts", (params: unknown[]) => {
      const o = params[1] as { commitment?: string; minContextSlot?: unknown; filters?: { memcmp?: { bytes?: string } }[] } | undefined;
      if (o?.commitment === "confirmed" && o.minContextSlot !== undefined && o.filters?.some((f) => f.memcmp?.bytes === at.pot)) throw new Error("the node cannot answer the claim's read");
      return undefined;
    });
    setTime(w.client, l.deadline + 30n);
    expect((await k.cycle()).report.recorded).toBe(1);
    expectOk(await send(w, [cakeResolveIx(at.cake, at.pot, 40n * E8)]));
    setTime(w.client, (readPot(w, at.pot).review_ends_at as bigint) + 1n);
    const today = (readPot(w, at.pot).review_ends_at as bigint) / 86_400n;
    for (let run = 0; run < 80 && !gone(w, at.pot) && !k.alerts.some((a) => a.includes(":daily:")); run++) {
      await k.cycle();
      w.client.svm.expireBlockhash();
    }
    expect(k.alerts.filter((a) => a.includes(":daily:"))).toEqual([`guess_pass:${at.pot}:daily:${today}`]);
    const sends = k.chain.calls.filter((m) => m === "sendTransaction").length;
    expect(gone(w, at.pot)).toBe(false);
    for (let run = 0; run < 6; run++) await k.cycle(); // still the same day: nothing more is sent
    expect(k.chain.calls.filter((m) => m === "sendTransaction").length).toBe(sends);
    expect(k.alerts.filter((a) => a.includes(":daily:"))).toHaveLength(1); // said once a day
    // 19 passes of 21 sends is about 400 sends at the worst: two or three days at 200 a day, each said once.
    const start = readPot(w, at.pot).review_ends_at as bigint;
    let days = 0;
    while (!gone(w, at.pot) && days++ < 5) {
      setTime(w.client, start + BigInt(days) * 86_400n + 1n);
      for (let run = 0; run < 120 && !gone(w, at.pot) && sendsToday(k) < PASS_SENDS_PER_DAY * 5; run++) {
        await k.cycle();
        w.client.svm.expireBlockhash();
        if (k.alerts.filter((a) => a.includes(":daily:")).length > days) break; // the bound was met again: wait for the next day
      }
    }
    expect(days).toBeLessThanOrEqual(4);
    for (const account of l.accounts) expect(gone(w, account)).toBe(true);
    expect(await total(w, l.wallets, l.accounts, false)).toEqual(l.before);
  }, 1_200_000);
});
