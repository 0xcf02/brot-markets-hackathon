/**
 * Purpose: what the signed-bytes summary trusts of the typed guess (QUESTION-FORMATS-SPEC 1.0.6 section 6.7; Sprint 52's fix round,
 *          red team H1, M4, L1 and differential M4): the SDK's own opening of question 79 trusted with exactly the feed's live
 *          account (and refused without it, with a look-alike or writable one); `pot_guess_recount`, a join-less `pot_tally` and a
 *          claimed radius trusted ONLY where the program accepts them (the pot read as a guess pot in the right `guessState`, the Cake
 *          and the entry derived, a nonzero claim only on a Cake read as a guess's); a join's guess only on a pot read as a guess pot
 *          with answer 0, and never negative; a zero claim on a guess Cake said. The opening, prepared through the SDK, is `ok`.
 *          Needs no binary except the last test. Filter: `bun test tests/ -t "the typed guess's trust"`.
 * Version: 0.1.0
 * Sprint:  52 (lane qw, fix round)
 */
import { afterEach, describe, expect, test } from "bun:test";
import { AccountRole, createSolanaRpc, generateKeyPairSigner, type Instruction } from "@solana/kit";
import { isFailedTransaction } from "@solana/kit-plugin-litesvm";

import * as R from "@brot/sdk/read";
import { Format, SubjectSource } from "@brot/sdk/read";
import * as T from "@brot/sdk/tx";

import * as P from "../brot/program";
import { guessOpened } from "../brot/questions-guess-kit";
import { potWorld } from "../brot/questions-pot-kit";
import { fundedWallet } from "../brot/setup";
import { startFakeRpc, type FakeRpc } from "./fake-rpc";
import { base } from "./pot-open-both";
import { land, must } from "./pot-f5-support";
import { KEY, potSlots } from "./pot-pairs";

type Ctx = NonNullable<T.SummaryOptions["context"]>;
const one = (ix: Instruction, ctx: Ctx = {}) =>
  T.summarizeInstructions([ix], { context: { cluster: "devnet", ...ctx } }).items[0]!;
const swap = (ix: Instruction, at: number, more: Partial<{ address: string; role: AccountRole }>): Instruction => ({
  ...ix,
  accounts: ix.accounts!.map((m, i) => (i === at ? ({ ...m, ...more } as never) : m)),
});
const E8 = 100_000_000n;
const SOL = R.feedsOf("devnet").findIndex(([, symbol]) => symbol === "Crypto.SOL/USD");
let rpc: FakeRpc | null = null;
afterEach(() => rpc?.close());

describe("the typed guess's trust", () => {
  test("its opening is trusted with the feed's live account, and not without it, with a look-alike or a writable one", async () => {
    const who = await generateKeyPairSigner();
    const other = await generateKeyPairSigner();
    const ask: R.PotAsk = {
      format: Format.Guess,
      answerCount: 0,
      subjects: [{ source: SubjectSource.PythPrice, feedIndex: SOL }],
      deadlineAt: 1_800_000_300n,
      values: [10n * E8, 410n * E8, 1n * E8],
    };
    const key = R.potKeyOf(ask, R.Currency.Sol, 1_799_000_000n, "devnet");
    const ix = await T.buildPotOpen({
      creator: who,
      ask,
      questionKey: key,
      tier: R.Tier.Loaf,
      maxLamports: 9_000_000_000n,
      expectedParamsVersion: 6,
    });
    const last = ix.accounts!.length - 1;
    expect(ix.accounts![last]!.address).toBe(P.SOL_USD_ACCOUNT);
    expect(one(ix).trusted).toBe(true);
    const bare = one({ ...ix, accounts: ix.accounts!.slice(0, last) } as never);
    expect([bare.trusted, bare.text]).toEqual([
      false,
      expect.stringContaining("typed guess question on a price takes"),
    ]);
    expect(one(swap(ix, last, { address: other.address })).trusted).toBe(false);
    expect(one(swap(ix, last, { role: AccountRole.WRITABLE })).trusted).toBe(false);
    // The words say the grid as a grid, and no order.
    expect(one(ix).text).toContain("a grid of guesses from 1000000000 to 41000000000 in steps of 100000000");
    expect(one(ix).text).not.toContain("order most first");
  });

  test("pot_guess_recount: only on a pot read as a guess's whose last pass failed, in review, with the pot's own Cake", async () => {
    const who = await generateKeyPairSigner();
    const other = await generateKeyPairSigner();
    const at = await potSlots(who.address, 0);
    const ix = await T.buildPotGuessRecount({ pot: at.pot, radius: 0n });
    const read = (o: object) => ({ pots: new Map([[at.pot, o as never]]) }) as Ctx;
    const good = { answerCount: 0, guessState: R.QUESTION_CONSTANTS.GUESS_STATE_FAILED, status: R.Status.InReview };
    expect(one(ix).trusted).toBe(false);
    expect(one(ix, read(good)).trusted).toBe(true);
    expect(one(ix, read({ ...good, status: R.Status.Contested })).trusted).toBe(true);
    expect(one(ix, read({ ...good, status: R.Status.Settling })).trusted).toBe(false);
    for (const guessState of [0, 1, 3]) expect(one(ix, read({ ...good, guessState })).trusted).toBe(false);
    expect(one(ix, read({ ...good, answerCount: 3 })).trusted).toBe(false);
    expect(one(swap(ix, 1, { address: other.address }), read(good)).trusted).toBe(false);
    expect(one(swap(ix, 1, { role: AccountRole.WRITABLE }), read(good)).trusted).toBe(false);
    expect(one(swap(ix, 0, { role: AccountRole.READONLY }), read(good)).trusted).toBe(false);
    const more = { ...ix, accounts: [...ix.accounts!, { address: other.address, role: AccountRole.WRITABLE }] };
    expect(one(more as never, read(good)).trusted).toBe(false);
    expect(one(ix, read(good)).text).toContain("if its last pass of the typed guess failed");
    // The backstop is counted from when the question BECAME final, not from its result (coordinator L7; Sprint 52 L4).
    expect(one(ix, read(good)).text).toContain("30 days after its question became final settles every entry whole");
    // Sprint 53 (the pair pass): the call carries a claimed radius, and the summary says it from the bytes.
    const claim = await T.buildPotGuessRecount({ pot: at.pot, radius: 777n });
    expect(one(claim, read(good)).trusted).toBe(true);
    expect(one(claim, read(good)).text).toContain("(777, a distance from the measured value");
    expect(one(ix, read(good)).text).toContain("(0, a distance from the measured value");
    // Fix round (red team I2): a negative claim is no distance: the builder refuses it, and bytes that carry one are not trusted.
    await expect(T.buildPotGuessRecount({ pot: at.pot, radius: -5n })).rejects.toThrow("zero or more");
    const negative = { ...claim, data: Uint8Array.from(claim.data!) };
    new DataView(negative.data.buffer).setBigInt64(negative.data.length - 16, -5n, true);
    new DataView(negative.data.buffer).setBigInt64(negative.data.length - 8, -1n, true);
    const said = one(negative as never, read(good));
    expect([said.trusted, said.text]).toEqual([false, expect.stringContaining("zero or more")]);
  });

  test("a join-less pot_tally: only on a pot read as a guess's with a pass running, and the Cake and entry derived", async () => {
    const who = await generateKeyPairSigner();
    const other = await generateKeyPairSigner();
    const at = await potSlots(who.address, 0);
    const pot = await P.potPda(KEY);
    const ix = await T.buildPotTally({ pot, baker: who.address, answer: 0, from: 0, to: 0, recount: true });
    const read = (o: object) => ({ pots: new Map([[pot, o as never]]) }) as Ctx;
    const running = {
      answerCount: 0,
      guessState: R.QUESTION_CONSTANTS.GUESS_STATE_RUNNING,
      status: R.Status.InReview,
      voidReason: R.VoidReason.None,
      guess: { pass: 2 },
    };
    expect(one(ix).trusted).toBe(false);
    expect(one(ix, read(running)).trusted).toBe(true);
    expect(one(ix, read({ ...running, status: R.Status.Contested })).trusted).toBe(true);
    for (const guessState of [0, 2, 3]) expect(one(ix, read({ ...running, guessState })).trusted).toBe(false);
    expect(one(ix, read({ ...running, answerCount: 3 })).trusted).toBe(false);
    // Sprint 53 (red team M2): a pot the program takes no join-less call on is refused: a void, a settling or settled pot, an open one.
    const refused = (o: object) => one(ix, read({ ...running, ...o }));
    for (const voidReason of [R.VoidReason.MissedWindow, R.VoidReason.TeamHouseFailure])
      expect([voidReason, refused({ voidReason }).trusted]).toEqual([voidReason, false]);
    for (const status of [R.Status.Open, R.Status.Settling, R.Status.Settled])
      expect([status, refused({ status }).trusted]).toEqual([status, false]);
    expect(refused({ status: R.Status.Settled }).text).toContain("in review or in contest");
    // Fix round (red team L4, I3; differential L2): each refusal names the error the program gives, and the FIRST pass is refused (an entry
    // is counted there by the tally that reads its last join, so a call with no join finds it untallied or already counted).
    // Sprint 54 (the Sprint 53 delta red team's L4): a pot already finalized as a refund is EntryAlreadyTallied, not TallyNotReady; both are named.
    expect(refused({ status: R.Status.Settled }).text).toContain(
      "(TallyNotReady, or EntryAlreadyTallied for a pot already finalized as a refund)",
    );
    expect(refused({ voidReason: R.VoidReason.MissedWindow }).text).toContain("(EntryAlreadyTallied)");
    for (const guess of [{ pass: 1 }, { pass: 0 }, undefined]) {
      const first = refused({ guess });
      expect([guess, first.trusted]).toEqual([guess, false]);
      expect(first.text).toContain("second radius pass");
      expect(first.text).toContain("(RecountNotAllowed or JoinAccountsMismatch)");
    }
    expect(one(ix, read({ ...running, guess: { pass: 3 } })).trusted).toBe(true);
    expect(one(ix, read(running)).text).toContain("nothing is paid");
    // The Cake, when the screen read it, is a resolved one.
    const cakeRead = (state: R.CakeState) =>
      ({ ...read(running), cakes: new Map([[at.cake, { state } as never]]) }) as Ctx;
    expect(one(ix, cakeRead(R.CakeState.Resolved)).trusted).toBe(true);
    expect(one(ix, cakeRead(R.CakeState.Open)).trusted).toBe(false);
    expect(one(ix, cakeRead(R.CakeState.Open)).text).toContain("(CakeNotReady)");
    expect(one(ix, cakeRead(R.CakeState.Void)).text).toContain("(EntryAlreadyTallied)");
    // The Cake, the entry and the baker: a look-alike in any is refused (the Cake and the entry are derived).
    for (let i = 1; i <= 3; i++)
      expect([i, one(swap(ix, i, { address: other.address }), read(running)).trusted]).toEqual([i, false]);
  });

  test("cake_resolve: a nonzero claim only on a Cake read as a guess's; a zero claim on a guess Cake is said", async () => {
    const who = await generateKeyPairSigner();
    const at = await potSlots(who.address, 0);
    const cakes = (format: R.Format) => ({ cakes: new Map([[at.cake, { format } as never]]) }) as Ctx;
    const claim = await T.buildCakeResolve({ owner: at.pot, pot: true, radius: 777n });
    expect(one(claim).trusted).toBe(false);
    expect(one(claim, cakes(Format.Guess)).trusted).toBe(true);
    expect(one(claim, cakes(Format.Guess)).text).toContain("claims the radius 777");
    for (const f of [Format.Ranges, Format.Race, Format.When, Format.HowMany, Format.Ranking])
      expect(one(claim, cakes(f)).trusted).toBe(false);
    const zero = await T.buildCakeResolve({ owner: at.pot, pot: true });
    expect(one(zero, cakes(Format.Guess)).text).toContain("claims the radius 0");
    expect(one(zero, cakes(Format.Ranges)).text).not.toContain("claims the radius");
    expect(one(zero).trusted).toBe(true);
    expect(one(await T.buildCakeResolve({ owner: at.pot, radius: 5n })).trusted).toBe(false);
  });

  test("the SDK prepares question 79's opening: its summary and simulation pass, and it lands", async () => {
    const w = await potWorld({ formats: 1 << Format.Guess });
    rpc = startFakeRpc(w);
    const client = createSolanaRpc(rpc.url);
    const ask: R.PotAsk = {
      ...base(w),
      format: Format.Guess,
      answerCount: 0,
      subjects: [{ source: SubjectSource.PythPrice, feedIndex: SOL }],
      values: [10n * E8, 410n * E8, 1n * E8],
    };
    const done = must(await T.preparePotOpening({ rpc: client, opener: w.creator, ask, path: "paid" }));
    expect(done.summary.trusted).toBe(true);
    expect(isFailedTransaction(await land(w, done))).toBe(false);
  });

  test("a prepared guess join says the guess read back from the signed bytes, and nothing on a pot with answers", async () => {
    const { w, at } = await guessOpened(false);
    const baker = await fundedWallet(w, 100n);
    rpc = startFakeRpc(w);
    const client = createSolanaRpc(rpc.url);
    const ready = await T.preparePotJoin({
      rpc: client,
      baker,
      pot: at.pot,
      answer: 0,
      amount: P.SOL,
      guess: 120n * E8,
      expectedEntryTotal: 0n,
    });
    if (!ready.ok) throw new Error(`the join was not prepared: ${ready.stage}`);
    expect(ready.guess).toBe(120n * E8);
    expect(T.guessOfMessage(ready.transaction.messageBytes)).toBe(120n * E8);
    expect(ready.summary.lines.join(" ")).toContain("with the guess 12000000000");
  });
});
