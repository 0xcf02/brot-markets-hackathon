/**
 * Purpose: the keeper alone drives question 68, "which of five house DBC curves graduates first" (QUESTION-FORMATS-SPEC
 *          1.0.5 sections 3.4 and 5.1; Sprint 50, lane qs, after lane qp's `cake_record` `what` 2), from the house's opening
 *          to the pot's close, through the binary in LiteSVM, in SOL and USDC, on the real DBC pool bytes: two curves
 *          graduated (the earlier one wins), three not. From the deadline the keeper records each curve's stamp, one record
 *          each, the program refusing the curves that never graduated (a back-off, no more); the Cake is decided only once
 *          the price grace is over, as `cake_resolve` (the earliest stamp wins); then the review window, the tally, every
 *          payment and the close, to the last unit. Needs the SBF build (the devnet one).
 * Version: 0.1.0
 * Sprint:  50 (lane qs: the fix round)
 */
import { expect, test } from "bun:test";
import { generateKeyPairSigner, type Address } from "@solana/kit";
import { Status } from "@brot/sdk/read";

import { later } from "../../../tests/brot/questions-cake-flow";
import { readCake } from "../../../tests/brot/questions-cake-read";
import { joinPot } from "../../../tests/brot/questions-pot-flow";
import { addressBytes, ask, openPot, potWorld, readPot, ZERO } from "../../../tests/brot/questions-pot-kit";
import { gone, total } from "../../../tests/brot/questions-pot-settle-kit";
import { setFixture } from "../../../tests/brot/readers";
import { expectOk, fundedWallet, now, setTime } from "../../../tests/brot/setup";
import { USD, usdcBaker } from "../../../tests/brot/usdc-support";
import { potKeeperOn } from "./kit/pot-keeper";
import { toTheClose } from "./kit/pot-life";

const AT = { migrationProgress: 308, finishCurveTimestamp: 344 } as const;
const GRACE = 90_000n;

for (const usdc of [false, true]) {
  test(`${usdc ? "USDC" : "SOL"}: the keeper stamps the curves that graduated, the earliest wins, closed to the last unit`, async () => {
    const w = await potWorld();
    const k = await potKeeperOn(w, { key: false });
    const list = (
      await Promise.all(Array.from({ length: 5 }, async () => (await generateKeyPairSigner()).address))
    ).sort((a, b) => Buffer.compare(addressBytes(a), addressBytes(b)));
    const curve = (at: Address, stamp?: bigint) =>
      setFixture(w.client, "dbc-pool-stage0", {
        at,
        mutate: (_: Uint8Array, view: DataView) => {
          if (stamp === undefined) return;
          view.setUint8(AT.migrationProgress, 1);
          view.setBigUint64(AT.finishCurveTimestamp, stamp, true);
        },
      });
    for (const at of list) curve(at);
    const operator = (await generateKeyPairSigner()).address;
    const question = ask(w, { curves: list, usdc, operators: [operator, ZERO] });
    const baker = () => (usdc ? usdcBaker(w) : fundedWallet(w, 1_000n));
    const people = [await baker(), await baker(), await baker()];
    const wallets = [w.creator.address, ...people.map((p) => p.address)];
    const before = await total(w, wallets, [], usdc);
    const at = await openPot(w, question, "house", { extra: question.curves });
    expectOk(at.sent);
    const unit = usdc ? 10n * USD : 10n ** 9n;
    for (const [i, answer] of [0, 2, 5].entries()) expectOk(await joinPot(w, people[i]!, at, answer, unit));
    const t = now(w.client);
    curve(list[3]!, t + 500n);
    curve(list[0]!, t + 200n); // the earliest: answer 0 wins
    setTime(w.client, (readPot(w, at.pot).deadline_at as bigint) + 30n);

    const first = await k.cycle();
    expect(first.report.recorded).toBe(2); // the two curves that graduated; the other three have no stamp to record
    expect(k.logs.filter((e) => e.event === "cake-stamp-record")).toHaveLength(3);
    expect(first.report.resolved).toBe(0); // three curves may still graduate: the Cake waits for the grace
    expect(readCake(w, at.cake).recorded).toBe(0b1000_0010);
    expect((await k.cycle()).report.recorded).toBe(0); // recorded once; the refused ones wait out their back-off
    later(w, GRACE);
    expect((await k.cycle()).report.resolved).toBe(1);
    expect(readCake(w, at.cake).winners).toBe(0b000001);
    expect(readPot(w, at.pot).status).toBe(Status.InReview);

    await toTheClose({ w, at, k, people, wallets, before, usdc, accounts: [] } as never);
    for (const account of [at.pot, at.vault, at.cake, at.question]) expect(gone(w, account)).toBe(true);
    expect(await total(w, wallets, [at.pot, at.vault, at.cake, at.question], usdc)).toEqual(before);
    expect(k.alerts.filter((a) => a.startsWith("pot_step_spent"))).toEqual([]);
  }, 180_000);
}
