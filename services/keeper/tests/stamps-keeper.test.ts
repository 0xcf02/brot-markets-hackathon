/**
 * Purpose: the keeper alone drives the three house demonstrations on Meteora DBC curves (questions 87, 91 and 95; Sprint 51, lane
 *          qs; QUESTION-FORMATS-SPEC 1.0.5 sections 3.2, 3.4 and 6.8 to 6.10) on LiteSVM and the real pool bytes, against lane
 *          qp's program, in SOL: from the deadline it stamps each curve that graduated (a curve that did not is refused by the
 *          program and tried again with a back-off, never alerted), a race decides on its earliest stamp once its book closes
 *          (a later stamp is refused by the book and changes nothing), a period is the day the stamp lies in, a count is the
 *          number of curves stamped by the deadline; each pot is closed to the last unit. A stamp is the curve's own time.
 * Version: 0.1.0
 * Sprint:  51 (lane qs)
 */
import { beforeEach, describe, expect, test } from "bun:test";
import { generateKeyPairSigner, type Address } from "@solana/kit";

import { cakeRecordIx } from "../../../tests/brot/questions-cake-flow";
import { book } from "../../../tests/brot/questions-new-kit";
import { readCake } from "../../../tests/brot/questions-cake-read";
import { joinPot } from "../../../tests/brot/questions-pot-flow";
import { addressBytes, ask, openPot, PotFormat, potWorld, readPot, ZERO } from "../../../tests/brot/questions-pot-kit";
import { gone, total } from "../../../tests/brot/questions-pot-settle-kit";
import { setFixture } from "../../../tests/brot/readers";
import { expectOk, fundedWallet, now, send, setTime } from "../../../tests/brot/setup";
import { USD, usdcBaker } from "../../../tests/brot/usdc-support";
import { potKeeperOn } from "./kit/pot-keeper";
import { served } from "./kit/served";

const FORMATS = (1 << 2) | (1 << PotFormat.Race) | (1 << PotFormat.When) | (1 << PotFormat.HowMany);
const AT = { migrationProgress: 308, finishCurveTimestamp: 344 } as const;
const DAY = 86_400n;
type World = Awaited<ReturnType<typeof potWorld>>;
/** The currency of the run: set by the describe below, read by `life`. */
let USDC = false;

/** A DBC curve at `at`: on its way, or graduated with `stamp` (the captured pool's stage and `finish_curve_timestamp`). */
function curve(w: World, at: Address, stamp?: bigint) {
  setFixture(w.client, "dbc-pool-stage0", {
    at,
    mutate: (_: Uint8Array, view: DataView) => {
      if (stamp === undefined) return;
      view.setUint8(AT.migrationProgress, 1);
      view.setBigUint64(AT.finishCurveTimestamp, stamp, true);
    },
  });
}

/** `n` curves in the ascending address order a canonical question wants, a house demonstration over them, and the keeper. */
async function life(shape: (curves: Address[], t: bigint) => Record<string, unknown>, n: number, answers: number[]) {
  const w = await potWorld({ formats: FORMATS });
  const k = await potKeeperOn(w, { key: false });
  const list = (await Promise.all(Array.from({ length: n }, async () => (await generateKeyPairSigner()).address))).sort(
    (a, b) => Buffer.compare(addressBytes(a), addressBytes(b)),
  );
  for (const at of list) curve(w, at);
  const operator = (await generateKeyPairSigner()).address;
  const t = now(w.client);
  const people = await Promise.all(answers.map(() => (USDC ? usdcBaker(w) : fundedWallet(w, 1_000n))));
  const wallets = [w.creator.address, ...people.map((p) => p.address)];
  const before = await total(w, wallets, [], USDC);
  const at = await openPot(
    w,
    ask(w, { curves: list, usdc: USDC, operators: [operator, ZERO], ...shape(list, t) } as never),
    "house",
    {
      extra: list,
    },
  );
  expectOk(at.sent);
  for (const [i, answer] of answers.entries())
    expectOk(await joinPot(w, people[i]!, at, answer, USDC ? 10n * USD : 1_000_000_000n));
  return { w, k, at, list, t, wallets, before, usdc: USDC, accounts: [at.pot, at.vault, at.cake, at.question] };
}
type Life = Awaited<ReturnType<typeof life>>;

/** From `to`: the keeper's runs until the pot is gone (the review window over first). */
async function close(l: Life) {
  const { w, at, k } = l;
  setTime(w.client, (readPot(w, at.pot).review_ends_at as bigint) + 1n);
  for (let run = 0; run < 8 && !gone(w, at.pot); run++) await k.cycle();
  for (const account of l.accounts) expect(gone(w, account)).toBe(true);
  expect(await total(w, l.wallets, l.accounts, l.usdc)).toEqual(l.before);
  expect(k.alerts.filter((a) => a.startsWith("pot_step_spent") || a.startsWith("race_scan_behind"))).toEqual([]);
}

for (const usdc of [false, true])
  describe(`the keeper drives the demonstrations on curves in ${usdc ? "USDC" : "SOL"}`, () => {
    beforeEach(() => void (USDC = usdc));
    test("87, a race of two curves: the earliest stamp wins at its book's close, the later stamp is refused and changes nothing", async () => {
      const l = await life(
        (list) => ({ format: PotFormat.Race, answerCount: 3, marks: list.map(() => ({ field: 0 })) }),
        2,
        [0, 1],
      );
      const { w, at, k, list, t } = l;
      curve(w, list[1]!, t + 500n);
      curve(w, list[0]!, t + 200n); // the earliest
      setTime(w.client, t + 600n); // well before the deadline: the stamps are sent as the curves graduate (fix round)
      await k.cycle(); // curve 0's stamp lands (the earliest); curve 1's, later than it, is never sent
      const held = book(w, at);
      expect(held.info).toBe(t + 200n);
      const stamped = await served(k, w, at.pot, "open");
      expect(stamped.view).toMatchObject({ kind: "race", first_touch_minute: String(t + 200n) });
      expect([stamped.view.subjects[0].touch.minute, stamped.view.subjects[1].touch]).toEqual([String(t + 200n), null]);
      expect(readCake(w, at.cake).recorded).toBe(0b10); // subject 0's measure bit alone: curve 1 was never stamped
      expect((await k.cycle()).report.resolved).toBe(0); // the book is open
      setTime(w.client, held.closes);
      expect((await k.cycle()).report.resolved).toBe(1);
      expect(readCake(w, at.cake).winners).toBe(0b001);
      await close(l);
    }, 120_000);

    test("87, another wallet records the LATER curve's stamp first: the keeper still stamps the earlier one while the book is open", async () => {
      const l = await life(
        (list) => ({ format: PotFormat.Race, answerCount: 3, marks: list.map(() => ({ field: 0 })) }),
        2,
        [0, 1],
      );
      const { w, at, k, list, t } = l;
      curve(w, list[0]!, t + 200n); // the earlier curve, not stamped by anyone yet
      curve(w, list[1]!, t + 500n);
      setTime(w.client, t + 600n);
      expectOk(await send(w, [cakeRecordIx(at.cake, at.pot, 2, 1 << 1, [list[1]!])])); // a third party, the later curve
      expect(book(w, at).info).toBe(t + 500n);
      await k.cycle(); // the book now closes at the third party's record plus the hold, long before the deadline
      const held = book(w, at);
      expect(held.info).toBe(t + 200n); // the earlier stamp was taken while the book was open
      setTime(w.client, held.closes);
      expect((await k.cycle()).report.resolved).toBe(1);
      expect(readCake(w, at.cake).winners).toBe(0b001); // the earlier curve wins, not the one the third party stamped
      expect(k.alerts.filter((a) => a.startsWith("race_scan_behind"))).toEqual([]);
      await close(l);
    }, 120_000);

    test("91, the day a curve graduates: the period of its stamp wins", async () => {
      const l = await life(
        (_, t) => ({
          format: PotFormat.When,
          answerCount: 4,
          values: [t + 2n * DAY, t + 4n * DAY],
          marks: [{ field: 0 }],
        }),
        1,
        [1],
      );
      const { w, at, k, list, t } = l;
      curve(w, list[0]!, t + 3n * DAY); // the second day
      setTime(w.client, (readPot(w, at.pot).deadline_at as bigint) + 30n);
      await k.cycle(); // the stamp
      expect((await k.cycle()).report.resolved).toBe(1);
      expect(readCake(w, at.cake).winners).toBe(0b0010);
      await close(l);
    }, 120_000);

    test("95, how many of four graduate: the count of stamps by the deadline, the unstamped ones waiting out the grace", async () => {
      const l = await life((_, t) => ({ format: PotFormat.HowMany, answerCount: 3, values: [1n, 3n] }), 4, [1]);
      const { w, at, k, list, t } = l;
      curve(w, list[0]!, t + 100n);
      curve(w, list[3]!, t + 900n); // two graduated: the range {1 or 2}
      const deadline = readPot(w, at.pot).deadline_at as bigint;
      setTime(w.client, deadline + 30n);
      expect((await k.cycle()).report.recorded).toBe(2);
      expect((await k.cycle()).report.resolved).toBe(0); // two curves may still be stamped inside the grace
      setTime(w.client, deadline + 90_001n);
      expect((await k.cycle()).report.resolved).toBe(1);
      expect(readCake(w, at.cake).winners).toBe(0b010);
      await close(l);
    }, 120_000);
  });
