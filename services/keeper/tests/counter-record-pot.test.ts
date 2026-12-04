/**
 * Purpose: the keeper alone drives question 67, "which pool earned the most" (QUESTION-FORMATS-SPEC 1.0.6 sections 3.4 and 6.4; Sprint 55,
 *          lane qs, after Sprint 54's `cake_record` on counters), from the house's opening of three DAMM v2 pools to the pot's close, through
 *          the binary in LiteSVM, in SOL and USDC, on the captured pool bytes: the baselines are read at birth, nothing is sent before the
 *          deadline (the pot is quiet, not hot), at the deadline the keeper's one record of the three pools lands, the next run's `cake_resolve`
 *          puts the pot in review (the pool with the greatest growth wins), then the tally, every payment and the close, to the last unit.
 *          Needs target/deploy/brot_markets.so.
 * Version: 0.1.0
 * Sprint:  55 (lane qs)
 */
import { expect, test } from "bun:test";
import { generateKeyPairSigner } from "@solana/kit";
import { Status } from "@brot/sdk/read";

import { joinPot } from "../../../tests/brot/questions-pot-flow";
import { readCake } from "../../../tests/brot/questions-cake-read";
import { addresses, setDamm } from "../../../tests/brot/questions-counters-kit";
import { ask, openPot, PotFormat, potWorld, readPot, ZERO } from "../../../tests/brot/questions-pot-kit";
import { gone, total } from "../../../tests/brot/questions-pot-settle-kit";
import { expectOk, fundedWallet, setTime } from "../../../tests/brot/setup";
import { USD, usdcBaker } from "../../../tests/brot/usdc-support";
import { potKeeperOn } from "./kit/pot-keeper";
import { toTheClose } from "./kit/pot-life";

const FORMATS = (1 << PotFormat.MultipleChoice) | (1 << PotFormat.Ranking) | (1 << PotFormat.Guess) | (1 << PotFormat.Ranges);
const sends = (k: { chain: { calls: string[] } }) => k.chain.calls.filter((c) => c === "sendTransaction").length;

for (const usdc of [false, true]) {
  test(`${usdc ? "USDC" : "SOL"}: the keeper records the three pools together, the greatest growth wins, closed to the last unit`, async () => {
    const w = await potWorld({ formats: FORMATS });
    const k = await potKeeperOn(w, { key: false });
    const pools = await addresses(3);
    for (const pool of pools) setDamm(w, pool, { lpA: 1_000n });
    const operator = (await generateKeyPairSigner()).address;
    const question = ask(w, {
      usdc,
      counters: pools.map((pool) => ({ pool })),
      answerCount: 4,
      operators: [operator, ZERO],
    });
    const baker = () => (usdc ? usdcBaker(w) : fundedWallet(w, 1_000n));
    const people = [await baker(), await baker(), await baker()];
    const wallets = [w.creator.address, ...people.map((p) => p.address)];
    const before = await total(w, wallets, [], usdc);
    const at = await openPot(w, question, "house", { extra: pools });
    expectOk(at.sent);
    const unit = usdc ? 10n * USD : 10n ** 9n;
    for (const [i, answer] of [1, 1, 3].entries()) expectOk(await joinPot(w, people[i]!, at, answer, unit));
    expect(readCake(w, at.cake).recorded).toBe(0b010101); // the baselines, at birth
    const deadline = readPot(w, at.pot).deadline_at as bigint;

    // Before the deadline the keeper has nothing to send: it records nothing and sends nothing.
    const early = sends(k);
    expect((await k.cycle()).report).toMatchObject({ recorded: 0, resolved: 0, failed: 0 });
    setTime(w.client, deadline - 1n);
    expect((await k.cycle()).report.recorded).toBe(0);
    expect(sends(k)).toBe(early);

    // At the deadline: pool 1 earned the most (answer 1: pool 1 is the second).
    [10n, 400n, 30n].forEach((growth, i) => setDamm(w, pools[i]!, { lpA: 1_000n + growth }));
    setTime(w.client, deadline);
    const first = await k.cycle();
    expect(first.report).toMatchObject({ recorded: 1, resolved: 0, failed: 0 });
    expect(readCake(w, at.cake).recorded).toBe(0b111111);
    expect((await k.cycle()).report.resolved).toBe(1);
    expect(readCake(w, at.cake).winners).toBe(0b000010);
    expect(readPot(w, at.pot).status).toBe(Status.InReview);

    await toTheClose({ w, at, k, people, wallets, before, usdc, accounts: [] } as never);
    for (const account of [at.pot, at.vault, at.cake, at.question]) expect(gone(w, account)).toBe(true);
    expect(await total(w, wallets, [at.pot, at.vault, at.cake, at.question], usdc)).toEqual(before);
    expect(k.alerts.filter((a) => a.startsWith("pot_step_spent") || a.startsWith("cake_grace_ending"))).toEqual([]);
  }, 180_000);
}
