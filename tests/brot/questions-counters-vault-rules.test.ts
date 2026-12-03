/**
 * Purpose: what the vault counters' tests left out (QUESTION-FORMATS-SPEC 1.0.6 sections 3.2, 3.4, 6.3 and 6.7; Sprint 54's fix
 *          round, the differential's L9 and the coordinator's fix 8), through the binary in LiteSVM: the vault's mint at byte 80
 *          read from the two UNEDITED mainnet captures (wrapped SOL and USDC); the verdict on a vault's management (field 1) and
 *          earned-interest (field 2) counters; a vault and a DAMM v2 pool in one duel when both count in one mint; and a typed
 *          guess on a vault (F7), whose measured value is the vault's growth. Needs the SBF build. Filter:
 *          `bun test tests/ -t "vault rules"`.
 * Version: 0.1.0
 * Sprint:  54 (the fix round)
 */
import { describe, expect, test } from "bun:test";
import { generateKeyPairSigner } from "@solana/kit";

import { cakeRecordIx, cakeResolveIx, later, openCake } from "./questions-cake-flow";
import { CakeState, Format, onGrid, Source, type CakeAsk } from "./questions-cake-kit";
import { readCake } from "./questions-cake-read";
import { addresses, counterWorld, OPERATORS, setDamm, setVault, USDC_MAINNET, WSOL } from "./questions-counters-kit";
import { ask, openPot, PotFormat, potWorld, readPot, ZERO } from "./questions-pot-kit";
import { setFixture } from "./readers";
import { expectError, expectOk, now, send, setTime } from "./setup";

const WEEK = 7n * 86_400n;
type Address = import("@solana/kit").Address;

const duelOf = (
  w: Awaited<ReturnType<typeof counterWorld>>,
  subjects: CakeAsk["subjects"],
  over: Partial<CakeAsk> = {},
): CakeAsk => ({
  format: Format.Duel,
  subjects,
  deadlineAt: onGrid(now(w.client) + WEEK),
  mint: WSOL,
  operators: OPERATORS,
  ...over,
});

describe("vault rules: the mint at byte 80, on the captures as mainnet wrote them", () => {
  test("the SOL vault counts in wrapped SOL and the USDC vault in USDC: both open on UNEDITED bytes, the wrong mint is refused", async () => {
    // Vault b charges no management fee (management_fee_bps 0, a zero total), so its management counter is refused at birth since
    // Sprint 55 (AnswerImpossibleAtBirth) and its earned-interest counter, held to neither fee, is the one that opens.
    for (const [fixture, mint, wrong, field] of [
      ["house-kamino-vault-mainnet-a", WSOL, USDC_MAINNET, 1],
      ["house-kamino-vault-mainnet-b", USDC_MAINNET, WSOL, 2],
    ] as const) {
      const w = await counterWorld();
      const [a, b] = await addresses(2);
      for (const at of [a!, b!]) setFixture(w.client, fixture, { at }); // no byte edited
      // A vault that charges no performance fee still counts these two.
      const subjects = [a!, b!].map((pool, g) => ({ source: Source.KaminoVaultFees, field, group: g, pool }));
      expectError((await openCake(w, duelOf(w, subjects, { mint: wrong }), "house")).sent, "SubjectsNotComparable");
      expectOk((await openCake(w, duelOf(w, subjects, { mint }), "house")).sent);
    }
  });
});

describe("vault rules: the verdict on fields 1 and 2, and a vault beside a pool", () => {
  for (const field of [1, 2]) {
    test(`field ${field} (${field === 1 ? "management fees" : "earned interest"}): the vault that grew more wins`, async () => {
      const w = await counterWorld();
      const [a, b] = await addresses(2);
      const put = (x: Address, base: bigint) =>
        setVault(w, x, { mint: WSOL, perfBps: 0n, mgmt: field === 1 ? base : 5n, interest: field === 2 ? base : 7n });
      put(a!, 1_000n);
      put(b!, 2_000n);
      const ask = duelOf(
        w,
        [a!, b!].map((pool, g) => ({ source: Source.KaminoVaultFees, field, group: g, pool })),
      );
      const o = await openCake(w, ask, "house");
      expectOk(o.sent);
      later(w, ask.deadlineAt + 10n - now(w.client));
      put(a!, 1_050n);
      put(b!, 2_020n);
      expectOk(await send(w, [cakeRecordIx(o.cake, o.campaign, 1, 0b11, [a!, b!])]));
      expectOk(await send(w, [cakeResolveIx(o.cake, o.campaign)]));
      const done = readCake(w, o.cake);
      expect([done.state, done.winners]).toEqual([CakeState.Resolved, 1]); // +50 against +20
    });
  }

  test("a vault and a DAMM v2 pool in one duel, one mint: opens, records, the growth decides", async () => {
    const w = await counterWorld();
    const [a, b] = await addresses(2);
    setVault(w, a!, { mint: WSOL, perfBps: 1_000n, perf: 1_000n });
    setDamm(w, b!, { lpA: 2_000n });
    const ask = duelOf(w, [
      { source: Source.KaminoVaultFees, field: 0, group: 0, pool: a },
      { source: Source.DammV2Fees, field: 0, group: 1, pool: b },
    ]);
    const o = await openCake(w, ask, "house");
    expectOk(o.sent);
    later(w, ask.deadlineAt + 10n - now(w.client));
    setVault(w, a!, { perf: 1_100n });
    setDamm(w, b!, { lpA: 2_300n });
    expectOk(await send(w, [cakeRecordIx(o.cake, o.campaign, 1, 0b11, [a!, b!])]));
    expectOk(await send(w, [cakeResolveIx(o.cake, o.campaign)]));
    expect(readCake(w, o.cake).winners).toBe(2); // +100 against +300: NO
  });
});

describe("vault rules: a typed guess on a vault (F7)", () => {
  test("opens as a house demonstration; the measured value the radius pass centres on is the vault's growth", async () => {
    const w = await potWorld({ formats: 0b1_0000_1111 });
    const [pool] = await addresses(1);
    setVault(w, pool!, { mint: WSOL, perfBps: 1_000n, perf: 1_000n });
    const operator = (await generateKeyPairSigner()).address;
    const a = ask(w, {
      format: PotFormat.Guess,
      answerCount: 0,
      counters: [{ pool: pool!, source: Source.KaminoVaultFees }],
      values: [0n, 1_000n, 10n],
      operators: [operator, ZERO],
    });
    expectError(
      (await openPot(w, { ...a, operators: undefined }, "house", { extra: [pool!] })).sent,
      "CakeContentInvalid",
    );
    const at = await openPot(w, a, "house", { extra: [pool!] });
    expectOk(at.sent);
    setTime(w.client, (readPot(w, at.pot).deadline_at as bigint) + 30n);
    setVault(w, pool!, { perf: 1_335n });
    expectOk(await send(w, [cakeRecordIx(at.cake, at.pot, 1, 0b1, [pool!])]));
    expectOk(await send(w, [cakeResolveIx(at.cake, at.pot, 330n)]));
    expect(readCake(w, at.cake).measured).toBe(335n);
  });
});
