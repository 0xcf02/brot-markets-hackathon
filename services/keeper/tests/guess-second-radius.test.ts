/**
 * Purpose: a guess pot whose pass's SECOND radius confirms, served as the program holds it (Sprint 53, the pair pass; coordinator H1 and the
 *          check of the ranking point, M4), on LiteSVM with the binary. Four wallets that count and one that does not, on the grid US$100 to US$200
 *          in steps of US$1 read at US$150 (51 distances, 0 to 50, the program's median 25): the counting ones sit at 25, 25, 40 and 50, the dust
 *          (the pot's minimum entry, under the counting minimum) at 20. The right radius is 25 (the nearest counting wallets, a tenth of four
 *          is one: the two at 25 are within and none inside). Another wallet resolves first claiming 40, which is too large; the program's median,
 *          25, is the pass's second radius and confirms it IN THE FIRST PASS (`B_CONFIRMED`), while the event of the last count still names
 *          the claim, 40. The indexer's route must serve the radius the program confirmed, 25, and its winners (the three inside it, the dust
 *          included, which never counted), and the ranking point must go to those three; the pot closes to the last unit.
 * Version: 0.1.0
 * Sprint:  53 (lane qs). Needs target/deploy/brot_markets.so.
 */
import { describe, expect, test } from "bun:test";
import { chainEvents } from "../../indexer/src/points";
import { potContext } from "../../indexer/src/pot-context";
import { potPointsRows } from "../../indexer/src/pot-points";
import * as P from "../../../tests/brot/program";
import { cakeResolveIx } from "../../../tests/brot/questions-cake-flow";
import { entriesOfGuess, tallyAll } from "../../../tests/brot/questions-guess-kit";
import { joinPot } from "../../../tests/brot/questions-pot-flow";
import { ask, E8, openPot, PotFormat, potWorld, readPot } from "../../../tests/brot/questions-pot-kit";
import { gone, total } from "../../../tests/brot/questions-pot-settle-kit";
import { expectOk, fundedWallet, send, setTime } from "../../../tests/brot/setup";
import { potKeeperOn } from "./kit/pot-keeper";
import { indexedOn, served } from "./kit/served";

const FORMATS = 0b1_0000_1111;
const FLAG_B_CONFIRMED = 4;
/** The guesses (distance from US$150): [guess, stake in SOL; 0 is the pot's minimum entry, which does not count]. */
const GUESSES: [bigint, bigint][] = [
  [175n * E8, 1n], // 25
  [125n * E8, 1n], // 25
  [190n * E8, 1n], // 40
  [100n * E8, 1n], // 50
  [170n * E8, 0n], // 20, the dust: inside the radius, wins without having counted
];

async function pair() {
  const w = await potWorld({ formats: FORMATS });
  const k = await potKeeperOn(w, { priceAt: () => 150n * E8 });
  const people = await Promise.all(GUESSES.map(() => fundedWallet(w, 1_000n)));
  const wallets = [w.creator.address, ...people.map((p) => p.address)];
  const before = await total(w, wallets, [], false);
  const a = ask(w, { usdc: false, feeds: ["SOL"], format: PotFormat.Guess, answerCount: 0, values: [100n * E8, 200n * E8, E8] });
  const at = await openPot(w, a, "paid", { extra: [P.SOL_USD_ACCOUNT] });
  expectOk(at.sent);
  const dust = readPot(w, at.pot).min_entry_lamports as bigint;
  for (const [i, [guess, n]] of GUESSES.entries()) expectOk(await joinPot(w, people[i]!, at, 0, n === 0n ? dust : n * P.SOL, { guess }));
  const accounts = [at.pot, at.vault, at.cake, at.question];
  return { w, k, at, people, wallets, before, accounts };
}

describe("the pass's second radius confirms", () => {
  test("a claim of 40 is too large, the median 25 confirms in the first pass; the route serves 25 and its three winners, the points go to them", async () => {
    const l = await pair();
    const { w, k, at } = l;
    setTime(w.client, BigInt(readPot(w, at.pot).deadline_at) + 30n);
    expect((await k.cycle()).report.recorded).toBe(1);
    expectOk(await send(w, [cakeResolveIx(at.cake, at.pot, 40n * E8)])); // another wallet claims first, wrongly
    setTime(w.client, BigInt(readPot(w, at.pot).review_ends_at) + 1n);
    // The first pass's counts by hand (the keeper would finish the whole pot inside one cycle), so the pot is read before it is paid and closed.
    await tallyAll(w, at, await entriesOfGuess(w, at, l.people.map((p) => p.address)));
    const program = readPot(w, at.pot);
    expect([program.guess_state, BigInt(program.guess.radius_confirmed)]).toEqual([3, 25n * E8]); // the program's own word
    expect((program.guess_flags as number) & FLAG_B_CONFIRMED).toBe(FLAG_B_CONFIRMED);
    expect(program.guess.pass).toBe(1);
    for (let run = 0; run < 16 && !gone(w, at.pot); run++) {
      await k.cycle();
      w.client.svm.expireBlockhash();
    }
    expect(gone(w, at.pot)).toBe(true);
    expect(await total(w, l.wallets, l.accounts, false)).toEqual(l.before);
    const { view } = await served(k, w, at.pot, "closed");
    // The event of the last count names the claim (40): the route does not serve it as the confirmed radius.
    expect(view).toMatchObject({ state: "confirmed", pass_count: 1, claimed_radius: String(40n * E8), confirmed_radius: String(25n * E8), winners: 3 });
    // The confirming pass lists the claim it tried first AND the radius it confirmed (D24: the event's `radius` stays the claim).
    expect(view.passes).toEqual([{ pass: 1, radius: String(40n * E8), confirmed_radius: String(25n * E8) }]);
    // The page the old reader served as the result (the delta red team's L3: 50.5 and 13 winners where the program pays 3): on the confirming page the event's
    // `radius` is the failed claim and the counts beside it are the CONFIRMED radius's (B's, copied): the route and the ranking point judge them as B's.
    const store = await indexedOn(k);
    const last = chainEvents(store).flatMap((e) => (e.name === "PotTallied" && e.data.pot === at.pot ? [e.data] : [])).at(-1)!;
    expect([last.pass, last.radius, last.radiusB]).toEqual([1, 40n * E8, 25n * E8]);
    expect([last.countWithin, last.countInside]).toEqual([last.countWithinB, last.countInsideB]); // A's counts are B's: read as A's they would confirm the claim
    expect([last.countWithin, last.countInside, last.countTotal]).toEqual([2, 0, 4]);
    // The ranking point (M4): the three inside the confirmed radius, the dust included; the far two score nothing.
    const rows = potPointsRows(chainEvents(store), potContext(store));
    const points = l.people.map((p) => rows.find((r) => r.wallet === p.address)?.points ?? 0);
    expect(points).toEqual([1, 1, 0, 0, 1]);
  }, 600_000);
});
