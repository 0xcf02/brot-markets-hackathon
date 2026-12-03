/**
 * Purpose: the builders and the signed-bytes summary of the counter subjects (QUESTION-FORMATS-SPEC 1.0.6 sections 3.2, 3.4 and 5.1; Sprint 54's
 *          questions 56, 61, 62, 67, 70, 81 and 100, on the client in Sprint 55): `buildCakeCreate` passes each counter subject's pool or vault
 *          after the listed slots with its field, `buildCounterRecord` records every subject in one `cake_record` with one pool or vault each,
 *          and `buildHousePotOpen` passes them first after the listed slots, byte for byte as the test kit's own encoders do (the kit is the
 *          independent oracle). The summary trusts exactly ONE read-only extra account per counter subject, for those instructions only, says
 *          the counter in words, and refuses a missing, extra or writable account, a record that leaves a subject out and a counter's
 *          second baseline. Needs the SBF build only for the world the pot's kit ask is made in. Filter: `bun test tests/ -t "counter subjects"`.
 * Version: 0.1.0
 * Sprint:  55 (lane qw)
 */
import { describe, expect, test } from "bun:test";
import { AccountRole, generateKeyPairSigner, type Address, type Instruction } from "@solana/kit";

import * as R from "@brot/sdk/read";
import { Format, SubjectSource } from "@brot/sdk/read";
import * as T from "@brot/sdk/tx";

import * as P from "../brot/program";
import { cakeRecordIx } from "../brot/questions-cake-flow";
import { cakeCreateIx, Format as KitFormat, Source, type CakeAsk } from "../brot/questions-cake-kit";
import { ask, potAddresses, potOpenIx, PotFormat, potWorld, ZERO } from "../brot/questions-pot-kit";
import { now } from "../brot/setup";
import { shape } from "./cake-pairs";

const DEADLINE = 1_800_000_000n;
const devnet = (ixs: Instruction[], extra: Partial<T.SummaryContext> = {}) =>
  T.summarizeInstructions(ixs, { context: { cluster: "devnet", ...extra } });
const addr = async () => (await generateKeyPairSigner()).address;
const withExtra = (ix: Instruction, ...extra: { address: Address; role: AccountRole }[]): Instruction => ({
  ...ix,
  accounts: [...(ix.accounts ?? []), ...extra],
});

async function duel() {
  const who = await generateKeyPairSigner();
  const [a, b, c] = [await addr(), await addr(), await addr()];
  const campaign = await P.campaignPda(55n);
  const sdk: T.CakeAsk = {
    format: Format.Duel,
    subjects: [
      { source: SubjectSource.DammV2Fees, group: 0, field: 2, pool: a },
      { source: SubjectSource.ClmmFees, group: 1, field: 1, pool: b },
      { source: SubjectSource.KaminoVaultFees, group: 1, field: 2, pool: c },
    ],
    deadlineAt: DEADLINE,
    mint: "So11111111111111111111111111111111111111112" as Address,
  };
  const kit: CakeAsk = {
    format: KitFormat.Duel,
    subjects: [
      { source: Source.DammV2Fees, group: 0, field: 2, pool: a },
      { source: Source.ClmmFees, group: 1, field: 1, pool: b },
      { source: Source.KaminoVaultFees, group: 1, field: 2, pool: c },
    ],
    deadlineAt: DEADLINE,
    mint: sdk.mint,
    operators: [who.address],
  };
  return { who, pools: [a, b, c], campaign, sdk, kit };
}

describe("counter subjects: the builders", () => {
  test("cake_create passes each counter subject's pool or vault after the listed slots, with its field, as the kit does", async () => {
    const d = await duel();
    const built = await T.buildCakeCreate({
      payer: d.who,
      campaign: d.campaign,
      ask: d.sdk,
      operators: [d.who.address],
    });
    expect(shape(built)).toEqual(shape(await cakeCreateIx(d.who, d.campaign, d.kit)));
    expect(built.accounts!.slice(-3).map((m) => [m.address, m.role])).toEqual(
      d.pools.map((p) => [p, AccountRole.READONLY]),
    );
  });

  test("a counter subject names its pool, a price names none", async () => {
    const d = await duel();
    const bare = { ...d.sdk, subjects: [{ source: SubjectSource.DammV2Fees, group: 0 }, d.sdk.subjects[1]!] };
    await expect(T.buildCakeCreate({ payer: d.who, campaign: d.campaign, ask: bare })).rejects.toThrow(
      "names its pool",
    );
  });

  test("the counters' record names every subject: the cake_record the kit builds, for a campaign's Cake and a pot's", async () => {
    const d = await duel();
    const cake = await P.cakePda(d.campaign);
    const record = await T.buildCounterRecord({ owner: d.campaign, pools: d.pools });
    expect(shape(record)).toEqual(shape(cakeRecordIx(cake, d.campaign, 1, 0b111, d.pools)));
    const pot = await T.buildCounterRecord({ owner: d.campaign, pot: true, pools: d.pools.slice(0, 2) });
    expect(shape(pot)).toEqual(
      shape(cakeRecordIx(await P.potCakePda(d.campaign), d.campaign, 1, 0b11, d.pools.slice(0, 2))),
    );
  });

  test("house_pot_open passes the pools first after the listed slots, byte for byte as the kit's; a pool is named on a counter question only", async () => {
    const w = await potWorld({ formats: 1 << PotFormat.MultipleChoice });
    const pools = [await addr(), await addr(), await addr()].sort();
    const operator = await addr();
    const sdk: T.PotAsk = {
      format: Format.MultipleChoice,
      answerCount: 4,
      subjects: pools.map((account) => ({ source: SubjectSource.DammV2Fees, field: 0, account })),
      deadlineAt: ask(w).deadlineAt,
    };
    const kit = ask(w, {
      answerCount: 4,
      operators: [operator, ZERO],
      counters: pools.map((pool) => ({ pool })),
    });
    const at = await potAddresses(kit, now(w.client));
    const opener = w.opener;
    const built = await T.buildHousePotOpen({
      opener,
      ask: sdk,
      questionKey: at.key,
      expectedParamsVersion: 1,
      operators: [operator],
    });
    const oracle = await potOpenIx(w, { ...kit }, "house", { at, extra: pools, version: 1 });
    expect(shape(built)).toEqual(shape(oracle));
    const named = { ...sdk, subjects: sdk.subjects.map((s) => ({ ...s, account: undefined })) };
    await expect(
      T.buildHousePotOpen({ opener, ask: named, questionKey: at.key, expectedParamsVersion: 1 }),
    ).rejects.toThrow("names each pool or vault");
    const stray = { ...sdk, format: Format.Race, subjects: [{ source: SubjectSource.PythPrice, account: pools[0] }] };
    await expect(
      T.buildHousePotOpen({ opener, ask: stray, questionKey: at.key, expectedParamsVersion: 1 }),
    ).rejects.toThrow("only a question on DBC curves or on counters");
    expect(PotFormat.Guess).toBe(8);
  });
});

describe("counter subjects: the signed-bytes summary", () => {
  test("a creation takes exactly one read-only pool or vault a counter subject, and says the counters in words", async () => {
    const d = await duel();
    const built = await T.buildCakeCreate({
      payer: d.who,
      campaign: d.campaign,
      ask: d.sdk,
      operators: [d.who.address],
    });
    const said = devnet([built]);
    expect(said.trusted).toBe(true);
    expect(said.items[0]!.text).toContain(
      `protocol fees on token A, counted from the opening of ${d.pools[0]} (side A)`,
    );
    expect(said.items[0]!.text).toContain(`total fees on token 1, counted from the opening of ${d.pools[1]} (side B)`);
    expect(said.items[0]!.text).toContain(`earned interest, counted from the opening of ${d.pools[2]} (side B)`);
    const short = { ...built, accounts: built.accounts!.slice(0, -1) };
    const extra = withExtra(built, { address: d.pools[0]!, role: AccountRole.READONLY });
    const writable = {
      ...built,
      accounts: built.accounts!.map((m, i, all) => (i === all.length - 1 ? { ...m, role: AccountRole.WRITABLE } : m)),
    };
    for (const bad of [short, extra, writable]) expect(devnet([bad]).trusted).toBe(false);
  });

  test("a record trusts one pool a subject named; on a counter Cake the screen read, every subject and no second baseline", async () => {
    const d = await duel();
    const cakeAt = await P.cakePda(d.campaign);
    const record = await T.buildCounterRecord({ owner: d.campaign, pools: d.pools });
    expect(devnet([record]).trusted).toBe(true);
    const cakes = new Map([
      [
        cakeAt,
        { format: Format.Duel, subjectCount: 3, subjects: d.sdk.subjects.map((s) => ({ source: s.source })) } as never,
      ],
    ]);
    expect(devnet([record], { cakes }).trusted).toBe(true);
    const partial = await T.buildCakeRecord({
      owner: d.campaign,
      what: "measure",
      subjects: [0, 1],
      accounts: d.pools.slice(0, 2),
    });
    const said = devnet([partial], { cakes });
    expect(said.trusted).toBe(false);
    expect(said.lines.join(" ")).toContain("RecordIncomplete");
    const baseline = await T.buildCakeRecord({
      owner: d.campaign,
      what: "baseline",
      subjects: [0, 1, 2],
      accounts: d.pools,
    });
    const again = devnet([baseline], { cakes });
    expect(again.trusted).toBe(false);
    expect(again.lines.join(" ")).toContain("RecordAlreadyMade");
  });

  test("an opening of a pot on counters trusts the pools first after the listed accounts; a pool short, extra or writable is not trusted", async () => {
    const w = await potWorld({ formats: 1 << PotFormat.MultipleChoice });
    const pools = [await addr(), await addr(), await addr()].sort();
    const sdk: T.PotAsk = {
      format: Format.MultipleChoice,
      answerCount: 4,
      subjects: pools.map((account) => ({ source: SubjectSource.KaminoVaultFees, field: 1, account })),
      deadlineAt: ask(w).deadlineAt,
    };
    const key = R.potKeyOf(sdk, 0, now(w.client), "devnet");
    const built = await T.buildHousePotOpen({
      opener: w.opener,
      ask: sdk,
      questionKey: key,
      expectedParamsVersion: 1,
      operators: [await addr()],
    });
    const said = devnet([built]);
    expect(said.trusted).toBe(true);
    expect(said.items[0]!.text).toContain(
      `0: KaminoVaultFees of the management fees of the pool or vault passed as read-only account 1 after the listed ones, counted from the opening`,
    );
    const short = { ...built, accounts: built.accounts!.slice(0, -1) };
    const extra = withExtra(built, { address: pools[0]!, role: AccountRole.READONLY });
    const dup = {
      ...built,
      accounts: [
        ...built.accounts!.slice(0, -3),
        built.accounts!.at(-3)!,
        built.accounts!.at(-3)!,
        built.accounts!.at(-1)!,
      ],
    };
    for (const bad of [short, extra, dup]) expect(devnet([bad]).trusted).toBe(false);
  });
});
