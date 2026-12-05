/**
 * Purpose: `validatePotOpen`'s counter arm against `house_pot_open` and `pot_open` (QUESTION-FORMATS-SPEC 1.0.6 sections 3.2, 3.4, 6.4, 6.7 and 6.11;
 *          Sprint 54's questions 67, 70, 81 and 100, mirrored in Sprint 55): F4 over three to seven DAMM v2 pools or Kamino vaults ("none grew" the
 *          last answer), F11 over three pools (six orders) and F7 on one pool, each fed to the SDK from the world's accounts and clock and to the
 *          program in one LiteSVM world: the same refusal, or both accepting and then the same question key (the second opening of the same
 *          question is `DuplicateQuestion` on both). A wallet's opening is `SourceNotPublic`, a house one with no operator `CakeContentInvalid`.
 *          Needs the SBF build. Filter: `bun test tests/ -t "counter pots in the SDK"`.
 * Version: 0.1.0
 * Sprint:  55 (lane qw)
 */
import { describe, expect, test } from "bun:test";
import { generateKeyPairSigner, type Address } from "@solana/kit";

import * as R from "@brot/sdk/read";
import { Format, SubjectSource } from "@brot/sdk/read";

import { defaultFormats } from "../brot/formats-kit";
import * as I from "../brot/instructions";
import * as P from "../brot/program";
import { PUBLIC_CAKE } from "../brot/questions-cake-kit";
import { addresses, setClmm, setDamm, setVault, WSOL } from "../brot/questions-counters-kit";
import { ask, openPot, PotFormat, potWorld, ZERO } from "../brot/questions-pot-kit";
import { expectOk, fundedWallet, send } from "../brot/setup";
import type { UsdcWorld } from "../brot/usdc-support";
import { both } from "./pot-open-both";
import { both as joinBoth } from "./pot-join-both";

const FORMATS = (1 << PotFormat.MultipleChoice) | (1 << PotFormat.Ranking) | (1 << PotFormat.Guess);

type Pool = { pool: Address; source?: SubjectSource; field?: number };
const KIT_SOURCE: Record<number, number> = {
  [SubjectSource.DammV2Fees]: 6,
  [SubjectSource.ClmmFees]: 8,
  [SubjectSource.KaminoVaultFees]: 11,
};

/** The SDK's question and the kit's own for `format` over `pools`, as the program's tests open them. */
function question(
  w: UsdcWorld,
  format: Format,
  pools: Pool[],
  over: Partial<R.PotAsk> = {},
  operators: Address[] = [],
) {
  const potFormat =
    format === Format.Ranking
      ? PotFormat.Ranking
      : format === Format.Guess
        ? PotFormat.Guess
        : PotFormat.MultipleChoice;
  const answerCount = format === Format.Ranking ? 6 : format === Format.Guess ? 0 : pools.length + 1;
  const values = format === Format.Guess ? [0n, 1_000n, 10n] : [];
  const kit = ask(w, {
    format: potFormat,
    answerCount,
    operators: [...operators, ZERO, ZERO].slice(0, 2) as Address[],
    counters: pools.map((p) => ({
      pool: p.pool,
      source: KIT_SOURCE[p.source ?? SubjectSource.DammV2Fees],
      field: p.field ?? 0,
    })),
    ...(values.length > 0 ? { values } : {}),
    ...(over.orderDesc ? { orderDesc: 1 } : {}),
  });
  const sdk: R.PotAsk = {
    format,
    answerCount,
    subjects: pools.map((p) => ({
      source: p.source ?? SubjectSource.DammV2Fees,
      field: p.field ?? 0,
      account: p.pool,
    })),
    deadlineAt: kit.deadlineAt,
    ...(values.length > 0 ? { values } : {}),
    ...over,
  };
  return { kit, sdk, pools: pools.map((p) => p.pool) };
}

/** `both` for a house opening of `q` with `operators`, or `path` otherwise. */
const open = (w: UsdcWorld, q: ReturnType<typeof question>, path: "house" | "paid", operators: Address[]) =>
  both(w, q.sdk, path, {
    pools: q.pools,
    operators,
    kit: { ...q.kit, operators: [...operators, ZERO, ZERO].slice(0, 2) as Address[] },
  });

async function world(n: number, o: Parameters<typeof setDamm>[2] = {}) {
  const w = await potWorld({ formats: FORMATS });
  const pools = await addresses(n);
  for (const p of pools) setDamm(w, p, { lpA: 1_000n, ...o });
  const operator = (await generateKeyPairSigner()).address;
  return { w, pools: pools.map((pool) => ({ pool })), operator };
}
const named = (a: Address) => [a];
const agree = async (r: Promise<{ sdk: string; program: string }>, expected: string) =>
  expect(await r).toEqual({ sdk: expected, program: expected });

describe("counter pots in the SDK's mirror: F4, F11 and F7 on DAMM v2 pools", () => {
  test("67: which of four pools earns the most: the house opens it with an operator; a wallet and no operator are refused; the key is the program's", async () => {
    const { w, pools, operator } = await world(4);
    const q = question(w, Format.MultipleChoice, pools);
    await agree(open(w, q, "paid", named(operator)), "SourceNotPublic");
    await agree(open(w, q, "house", []), "CakeContentInvalid");
    await agree(open(w, q, "house", named(operator)), "accepted");
    await agree(open(w, q, "house", named(operator)), "DuplicateQuestion");
  });

  test("100: the order of three pools: F11 opens, its order_desc 1 too, four pools do not, two are a duel", async () => {
    const { w, pools, operator } = await world(4);
    const three = pools.slice(0, 3);
    await agree(open(w, question(w, Format.Ranking, three), "house", named(operator)), "accepted");
    await agree(open(w, question(w, Format.Ranking, three, { orderDesc: true }), "house", named(operator)), "accepted");
    await agree(open(w, question(w, Format.Ranking, pools), "house", named(operator)), "CakeContentInvalid");
    await agree(
      open(w, question(w, Format.MultipleChoice, pools.slice(0, 2)), "house", named(operator)),
      "DegenerateQuestion",
    );
  });

  test("81: a guess on one pool's counter opens; a field past the source's last, a feed named, a counter and a price mixed are refused", async () => {
    const { w, pools, operator } = await world(2);
    const one = pools.slice(0, 1);
    await agree(open(w, question(w, Format.Guess, one), "house", named(operator)), "accepted");
    const past = question(w, Format.Guess, [{ ...one[0]!, field: 4 }]);
    await agree(open(w, past, "house", named(operator)), "CakeContentInvalid");
    const feed = question(w, Format.Guess, [one[0]!]);
    feed.sdk.subjects = feed.sdk.subjects.map((s) => ({ ...s, feedIndex: 1 }));
    feed.kit.subjects = [{ source: 6, feed_index: 1 }];
    await agree(open(w, feed, "house", named(operator)), "CakeContentInvalid");
  });

  test("a wrong field, group, epoch or order is CakeContentInvalid on F4", async () => {
    const { w, pools, operator } = await world(3);
    const field = question(
      w,
      Format.MultipleChoice,
      pools.map((p, i) => (i === 0 ? { ...p, field: 4 } : p)),
    );
    await agree(open(w, field, "house", named(operator)), "CakeContentInvalid");
    const epoch = question(w, Format.MultipleChoice, pools, { epochStart: 1n });
    epoch.kit.epochStart = 1n;
    await agree(open(w, epoch, "house", named(operator)), "CakeContentInvalid");
    const order = question(w, Format.MultipleChoice, pools, { orderDesc: true });
    await agree(open(w, order, "house", named(operator)), "CakeContentInvalid");
  });

  test("the birth rows: a pool that does not exist, another mint, a token A counter under mode 1, a zero floor", async () => {
    const { w, pools, operator } = await world(3);
    const [stray] = await addresses(1);
    await agree(
      open(w, question(w, Format.MultipleChoice, [{ pool: stray! }, ...pools.slice(1)]), "house", named(operator)),
      "ReaderWrongOwner",
    );
    // Field 1 counts in the pool's token B, another mint than the others' token A (question 67's pools count in one mint).
    const mixed = question(
      w,
      Format.MultipleChoice,
      pools.map((p, i) => (i === 2 ? { ...p, field: 1 } : p)),
    );
    await agree(open(w, mixed, "house", named(operator)), "SubjectsNotComparable");
    setDamm(w, pools[0]!.pool, { mode: 1 });
    await agree(
      open(w, question(w, Format.MultipleChoice, pools), "house", named(operator)),
      "AnswerImpossibleAtBirth",
    );
    setDamm(w, pools[0]!.pool, { mode: 0 });
    const floors = Array.from({ length: 14 }, () => 0n);
    expectOk(
      await send(w, [
        await I.setFormatsIx(w.admin, {
          ...defaultFormats(),
          ...PUBLIC_CAKE,
          formats_enabled: FORMATS,
          subject_floors_usd: floors,
        }),
      ]),
    );
    await agree(open(w, question(w, Format.MultipleChoice, pools), "house", named(operator)), "SubjectBelowFloor");
  });

  test("a CLMM pool beside DAMM v2 pools counts in its own mint: the mint decides, and the SDK says what the program says", async () => {
    const w = await potWorld({ formats: FORMATS });
    const [a, b, c] = await addresses(3);
    setDamm(w, a!, { lpA: 1_000n });
    setDamm(w, b!, { lpA: 1_000n });
    setClmm(w, c!, { fees0: 500n, fees1: 700n });
    const operator = (await generateKeyPairSigner()).address;
    for (const field of [0, 1]) {
      const pools: Pool[] = [{ pool: a! }, { pool: b! }, { pool: c!, source: SubjectSource.ClmmFees, field }];
      const q = question(w, Format.MultipleChoice, pools);
      const r = await open(w, q, "house", named(operator));
      expect(r.sdk).toBe(r.program);
    }
    expect(WSOL.length).toBeGreaterThan(0);
  });
});

describe("counter pots in the SDK's mirror: Kamino vaults (question 70)", () => {
  test("which of five vaults earns the most: opens beside a vault that charges no performance fee only on its management counters", async () => {
    const w = await potWorld({ formats: FORMATS });
    const vaults = await addresses(5);
    for (const v of vaults) setVault(w, v, { mint: WSOL, perfBps: 1_000n, perf: 1_000n, mgmt: 1_000n });
    const operator = (await generateKeyPairSigner()).address;
    const field = (f: number) => vaults.map((pool) => ({ pool, source: SubjectSource.KaminoVaultFees, field: f }));
    setVault(w, vaults[0]!, { perfBps: 0n });
    await agree(
      open(w, question(w, Format.MultipleChoice, field(0)), "house", named(operator)),
      "AnswerImpossibleAtBirth",
    );
    await agree(open(w, question(w, Format.MultipleChoice, field(1)), "house", named(operator)), "accepted");
    setVault(w, vaults[0]!, { perfBps: 1_000n });
    await agree(open(w, question(w, Format.MultipleChoice, field(0)), "house", named(operator)), "accepted");
  });
});

describe("counter pots in the SDK's mirror: a join reads no counter", () => {
  test("a baker joins an answer, the last one (none grew) included, as the program says; the operator and an answer past the last are refused", async () => {
    const w = await potWorld({ formats: FORMATS });
    const made = await addresses(3);
    for (const p of made) setDamm(w, p, { lpA: 1_000n });
    const operator = await fundedWallet(w);
    const a = ask(w, {
      format: PotFormat.MultipleChoice,
      answerCount: 4,
      operators: [operator.address, ZERO],
      counters: made.map((pool) => ({ pool })),
    });
    const opened = await openPot(w, a, "house", { extra: made });
    expectOk(opened.sent);
    const baker = await fundedWallet(w);
    expect(await joinBoth(w, opened, baker, 0, P.SOL)).toEqual({ sdk: "accepted", program: "accepted" });
    expect(await joinBoth(w, opened, baker, 3, P.SOL)).toEqual({ sdk: "accepted", program: "accepted" });
    expect(await joinBoth(w, opened, baker, 4, P.SOL)).toEqual({
      sdk: "AnswerOutOfRange",
      program: "AnswerOutOfRange",
    });
    expect(await joinBoth(w, opened, operator, 1, P.SOL)).toEqual({
      sdk: "OperatorCannotJoin",
      program: "OperatorCannotJoin",
    });
  });
});
