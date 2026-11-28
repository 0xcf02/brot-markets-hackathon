/**
 * Purpose: the published counting script of a guess pot (scripts/guess-count.ts; Sprint 53, lane qs, red team M2), on LiteSVM with the binary, with the keeper
 *          NOT running: a pot another wallet resolved with a wrong radius is counted by a person's wallet with no daily bound until its radius is
 *          confirmed and `pot_finalize` lands; without `--yes` it simulates one round and sends nothing; it never pays (the keeper does), and a pot that is
 *          not counting is left alone. The fix round (red team L6): a claim that cannot be read sends the claim 0 and SAYS so, `--radius` gives the claim, and
 *          the entries are listed once a pass, not once a round.
 * Version: 0.2.0 (the unreadable claim, `--radius`, the listing kept; 0.1.0)
 * Sprint:  53 (lane qs). Needs target/deploy/brot_markets.so.
 */
import { describe, expect, test } from "bun:test";
import { Status } from "@brot/sdk/read";

import * as P from "../../../tests/brot/program";
import { cakeResolveIx } from "../../../tests/brot/questions-cake-flow";
import { joinPot } from "../../../tests/brot/questions-pot-flow";
import { ask, E8, openPot, PotFormat, potWorld, readPot } from "../../../tests/brot/questions-pot-kit";
import { gone, total } from "../../../tests/brot/questions-pot-settle-kit";
import { expectOk, fundedWallet, send, setTime } from "../../../tests/brot/setup";
import { runCount } from "../scripts/guess-count";
import { potKeeperOn } from "./kit/pot-keeper";

const FORMATS = 0b1_0000_1111;
const GUESSES: [bigint, bigint][] = [[140n, 1n], [150n, 1n], [155n, 1n], [190n, 5n], [100n, 5n]];

/** A pot of five guesses another wallet resolved first with a wrong radius (40), its review over, and a funded helper wallet with the keeper's harness beside it. */
async function hostile() {
  const w = await potWorld({ formats: FORMATS });
  const k = await potKeeperOn(w, { priceAt: () => 150n * E8 });
  const people = await Promise.all(GUESSES.map(() => fundedWallet(w, 1_000n)));
  const wallets = [w.creator.address, ...people.map((p) => p.address)];
  const before = await total(w, wallets, [], false);
  const a = ask(w, { usdc: false, feeds: ["SOL"], format: PotFormat.Guess, answerCount: 0, values: [100n * E8, 200n * E8, E8] });
  const at = await openPot(w, a, "paid", { extra: [P.SOL_USD_ACCOUNT] });
  expectOk(at.sent);
  for (const [i, [g, n]] of GUESSES.entries()) expectOk(await joinPot(w, people[i]!, at, 0, n * P.SOL, { guess: g * E8 }));
  setTime(w.client, BigInt(readPot(w, at.pot).deadline_at) + 30n);
  expect((await k.cycle()).report.recorded).toBe(1);
  expectOk(await send(w, [cakeResolveIx(at.cake, at.pot, 40n * E8)])); // anyone may resolve first, with a wrong radius
  setTime(w.client, BigInt(readPot(w, at.pot).review_ends_at) + 1n);
  const helper = await fundedWallet(w, 10n);
  // LiteSVM drops a transaction whose bytes it has seen (the same blockhash, the same instruction): a cluster's blockhash moves on, so does this.
  k.chain.answer("getLatestBlockhash", () => (w.client.svm.expireBlockhash(), undefined));
  return { w, k, at, wallets, before, helper, timing: { rebroadcastMs: 0, maxWaitMs: 5_000 } };
}

describe("the published counting script", () => {
  test("a person's wallet counts a hostile pot to its confirmed radius and finalizes it; the keeper then pays to the last unit", async () => {
    const { w, k, at, wallets, before, helper, timing } = await hostile();
    const sends = () => k.chain.calls.filter((m) => m === "sendTransaction").length;
    const sentBefore = sends(); // the keeper recorded the measure
    const dry = await runCount({ rpc: k.chain.rpc, payer: helper, pot: at.pot, send: false, timing });
    console.log("dry:", JSON.stringify(dry));
    expect(dry.rounds).toHaveLength(1);
    expect(dry.rounds[0]!.outcomes).toEqual({ wouldSend: 5 }); // the five entries' pages, simulated
    expect(readPot(w, at.pot).guess_state).toBe(1);
    expect(sends()).toBe(sentBefore); // a simulation sends nothing

    const sent = await runCount({ rpc: k.chain.rpc, payer: helper, pot: at.pot, send: true, timing });
    console.log("sent:", JSON.stringify(sent));
    const pot = readPot(w, at.pot);
    expect([pot.status, pot.guess_state]).toEqual([Status.Settling, 3]); // counted, confirmed and finalized by the script
    expect((pot.guess as { pass: number }).pass).toBe(2); // the script's recount carries the claim: the first pass failed (40), the second confirmed it
    expect(sent.rounds.length).toBeGreaterThanOrEqual(2);
    expect(sent.rounds.flatMap((r) => (r.note ? [r.note] : []))).toEqual([]); // the claim was read: nothing to say
    // Not counting any more: a second run does nothing.
    expect((await runCount({ rpc: k.chain.rpc, payer: helper, pot: at.pot, send: true, timing })).rounds).toEqual([]);
    for (let run = 0; run < 16 && !gone(w, at.pot); run++) {
      await k.cycle();
      w.client.svm.expireBlockhash();
    }
    expect(gone(w, at.pot)).toBe(true);
    expect(await total(w, wallets, [at.pot, at.vault, at.cake, at.question], false)).toEqual(before);
  }, 600_000);

  test("a claim that cannot be read sends the claim 0 and says so (the keeper would wait an hour); the pot is still counted to its confirmed radius", async () => {
    const { w, k, at, helper, timing } = await hostile();
    const read = async () => {
      throw new Error("the node cannot answer the claim's read at https://rpc.example.com/?api-key=NOT-A-KEY");
    };
    const sent = await runCount({ rpc: k.chain.rpc, payer: helper, pot: at.pot, send: true, timing, read });
    const notes = sent.rounds.flatMap((r) => (r.note ? [r.note] : []));
    expect(notes.length).toBeGreaterThanOrEqual(1);
    expect(notes[0]).toContain("the claim 0 is sent");
    expect(notes.join(" ")).not.toMatch(/https?:|NOT-A-KEY/); // an error is told by its name and message with every URL cut, never a URL
    expect(sent.rounds.find((r) => r.claim !== undefined)!.claim).toBe("0");
    expect([readPot(w, at.pot).status, readPot(w, at.pot).guess_state]).toEqual([Status.Settling, 3]);
  }, 600_000);

  test("`--radius` gives the claim every recount carries (a wrong one costs passes, never a radius), and the entries are listed once a pass, not once a round", async () => {
    const { w, k, at, helper, timing } = await hostile();
    const listings = () => k.chain.calls.filter((m) => m === "getProgramAccounts").length;
    const before = listings();
    const sent = await runCount({ rpc: k.chain.rpc, payer: helper, pot: at.pot, send: true, timing, radius: 5n * E8 });
    const given = sent.rounds.filter((r) => r.claim !== undefined);
    expect(given.length).toBeGreaterThanOrEqual(1);
    expect(given.every((r) => r.claim === String(5n * E8) && r.note === "the claim was given (--radius)")).toBe(true);
    const pot = readPot(w, at.pot);
    expect([pot.status, pot.guess_state]).toEqual([Status.Settling, 3]);
    // the entries were listed once a pass, whatever the number of rounds (the pot itself is read by `getMultipleAccounts`)
    expect([listings() - before, sent.rounds.length > (pot.guess as { pass: number }).pass]).toEqual([(pot.guess as { pass: number }).pass, true]);
  }, 600_000);
});
