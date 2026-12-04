/**
 * Purpose: R3's builders and signed-bytes summaries (QUESTION-FORMATS-SPEC 1.0.8 sections 4.4, 5.1 and 8.3; Sprint 55, Part B): `buildAdminSetLedger` (79),
 *          `buildLedgerPost` (62), the deadline's Clock record and an R3 `buildCakeCreate` (LedgerRules first, then each by-program subject's program)
 *          byte for byte against the test kit's own builders; the four role builders with and without `LedgerRules` [PROP 4]; each instruction said in
 *          words from its bytes and trusted only where the program accepts it (the devnet build, the PDA in its slot, no other account); and the
 *          post's arguments from a count's `summary.json`. Needs no binary.
 * Version: 0.1.0
 * Sprint:  55 (lane qw, Part B)
 */
import { describe, expect, test } from "bun:test";
import { AccountRole, generateKeyPairSigner, type Address, type Instruction } from "@solana/kit";

import * as R from "@brot/sdk/read";
import * as T from "@brot/sdk/tx";

import { acceptAdminIx, setRolesIx, setTeamIx, transferAdminIx } from "../brot/instructions";
import * as P from "../brot/program";
import { cakeRecordIx } from "../brot/questions-cake-flow";
import { cakeCreateIx, Format, Source, type CakeAsk } from "../brot/questions-cake-kit";
import { adminSetLedgerIx, DATA_HASH, HASHES, ledgerPostIx, RULE } from "../brot/questions-ledger-kit";
import { shape } from "./cake-pairs";

const devnet = (ixs: Instruction[]) => T.summarizeInstructions(ixs, { context: { cluster: "devnet" } });
const extra = (ix: Instruction, ...more: { address: Address; role: AccountRole }[]): Instruction => ({
  ...ix,
  accounts: [...(ix.accounts ?? []), ...more],
});
const PROGRAM_A = "11111111111111111111111111111112" as Address;
const PROGRAM_B = "11111111111111111111111111111113" as Address;
const DEADLINE = 1_800_000_000n;
const post = (over: Partial<R.LedgerPostArgs> = {}): R.LedgerPostArgs => ({
  ruleHash: HASHES[0],
  fromSlot: 10n,
  toSlot: 20n,
  totals: [5n, 0n],
  crossed: false,
  crossingSlot: 0n,
  crossingTime: 0n,
  dataHash: DATA_HASH,
  ...over,
});

async function setUp() {
  const who = await generateKeyPairSigner();
  const poster = await generateKeyPairSigner();
  const campaign = await P.campaignPda(55n);
  return { who, poster, campaign, cake: await P.cakePda(campaign) };
}

describe("R3's builders against the test kit", () => {
  test("admin_set_ledger and ledger_post: the same bytes and slots", async () => {
    const s = await setUp();
    const hashes = [...HASHES];
    expect(shape(await T.buildAdminSetLedger({ admin: s.who, poster: s.poster.address, allowlist: hashes }))).toEqual(
      shape(await adminSetLedgerIx(s.who, s.poster.address, hashes)),
    );
    // An empty allowlist and no poster: zero hashes, the zero key (which unsets the poster).
    expect(shape(await T.buildAdminSetLedger({ admin: s.who, allowlist: [] }))).toEqual(
      shape(await adminSetLedgerIx(s.who, "11111111111111111111111111111111" as Address, [])),
    );
    const args = post({ totals: [1_000n, 989n], crossed: true, crossingSlot: 15n, crossingTime: 1_800_000_100n });
    const sdk = await T.buildLedgerPost({ poster: s.poster, owner: s.campaign, args });
    const kit = await ledgerPostIx(s.poster, s.cake, s.campaign, {
      rule_hash: args.ruleHash,
      from_slot: args.fromSlot,
      to_slot: args.toSlot,
      totals: [1_000n, 989n],
      crossed: true,
      crossing_slot: 15n,
      crossing_time: 1_800_000_100n,
      data_hash: args.dataHash,
    });
    expect(shape(sdk)).toEqual(shape(kit));
    expect(sdk.data!.length).toBe(1 + 129);
  });

  test("the deadline's Clock record names every subject and takes no account", async () => {
    const s = await setUp();
    for (const n of [1, 2]) {
      const sdk = await T.buildLedgerClockRecord({ owner: s.campaign, subjectCount: n });
      expect(shape(sdk)).toEqual(shape(cakeRecordIx(s.cake, s.campaign, 1, (1 << n) - 1, [])));
    }
    await expect(T.buildLedgerClockRecord({ owner: s.campaign, subjectCount: 0 })).rejects.toThrow(RangeError);
    await expect(T.buildLedgerClockRecord({ owner: s.campaign, subjectCount: 11 })).rejects.toThrow(RangeError);
  });

  test("an R3 Cake's creation: LedgerRules first, then each by-program subject's program", async () => {
    const s = await setUp();
    const hash = R.ledgerRuleHash(RULE.byProgram);
    const duel: T.CakeAsk = {
      format: Format.Duel,
      subjects: [
        { source: R.SubjectSource.Ledger, group: 0, field: RULE.byProgram, pool: PROGRAM_A },
        { source: R.SubjectSource.Ledger, group: 1, field: RULE.byProgram, pool: PROGRAM_B },
      ],
      deadlineAt: DEADLINE,
      minGap: 10n,
      ruleHash: hash,
    };
    const kitDuel: CakeAsk = {
      format: Format.Duel,
      subjects: duel.subjects.map((x) => ({ source: Source.Ledger, group: x.group, field: x.field, pool: x.pool })),
      deadlineAt: DEADLINE,
      minGap: 10n,
      ruleHash: hash,
      tail: [await P.ledgerRulesPda()],
    };
    expect(shape(await T.buildCakeCreate({ payer: s.who, campaign: s.campaign, ask: duel }))).toEqual(
      shape(await cakeCreateIx(s.who, s.campaign, kitDuel)),
    );
    // A sum names no program: LedgerRules is the only account after the listed ones.
    const line: T.CakeAsk = {
      format: Format.OverUnder,
      subjects: [{ source: R.SubjectSource.Ledger, field: RULE.burnedFees }],
      deadlineAt: DEADLINE,
      line: 1_000_000n,
      ruleHash: R.ledgerRuleHash(RULE.burnedFees),
    };
    const ix = await T.buildCakeCreate({ payer: s.who, campaign: s.campaign, ask: line });
    expect(ix.accounts!.slice(-1).map((a) => [a.address, a.role])).toEqual([
      [await R.ledgerRulesAddress(), AccountRole.READONLY],
    ]);
    // Only a by-program rule names a program; a program for a sum, or none for a by-program rule, is the builder's refusal.
    const stray = { ...line, subjects: [{ ...line.subjects[0]!, pool: PROGRAM_A }] };
    await expect(T.buildCakeCreate({ payer: s.who, campaign: s.campaign, ask: stray })).rejects.toThrow(RangeError);
    const bare = { ...duel, subjects: duel.subjects.map((x) => ({ ...x, pool: undefined })) };
    await expect(T.buildCakeCreate({ payer: s.who, campaign: s.campaign, ask: bare })).rejects.toThrow(RangeError);
  });

  test("the four role builders: the kit's four accounts for mainnet, LedgerRules read-only after them on devnet", async () => {
    const s = await setUp();
    const rules = [await R.ledgerRulesAddress(), AccountRole.READONLY];
    const none = "11111111111111111111111111111111" as Address;
    const roles = { creditsAuthority: none, houseOpener: none, voucherAuthority: none };
    const built = {
      roles: (cluster: R.Cluster) => T.buildSetRoles({ admin: s.who, roles, cluster }),
      team: (cluster: R.Cluster) => T.buildSetTeam({ admin: s.who, team: [s.poster.address], cluster }),
      transfer: (cluster: R.Cluster) => T.buildTransferAdmin({ admin: s.who, newAdmin: s.poster.address, cluster }),
      accept: (cluster: R.Cluster) => T.buildAcceptAdmin({ newAdmin: s.who, cluster }),
    };
    const kit = {
      roles: await setRolesIx(s.who, { credits_authority: none, house_opener: none, voucher_authority: none }),
      team: await setTeamIx(s.who, [s.poster.address]),
      transfer: await transferAdminIx(s.who, s.poster.address),
      accept: await acceptAdminIx(s.who),
    };
    for (const name of ["roles", "team", "transfer", "accept"] as const) {
      expect(shape(await built[name]("mainnet"))).toEqual(shape(kit[name]));
      const devnetIx = await built[name]("devnet");
      expect(devnetIx.accounts!.slice(-1).map((a) => [a.address, a.role])).toEqual([rules]);
      expect(devnetIx.accounts!.length).toBe(kit[name].accounts!.length + 1);
      expect(devnetIx.data).toEqual(kit[name].data);
    }
  });
});

describe("R3's signed-bytes summaries", () => {
  test("each is trusted on devnet, said from its bytes, and not on mainnet or with no cluster", async () => {
    const s = await setUp();
    const set = await T.buildAdminSetLedger({ admin: s.who, poster: s.poster.address, allowlist: HASHES });
    const posted = await T.buildLedgerPost({
      poster: s.poster,
      owner: s.campaign,
      args: post({ totals: [9n, 0n], crossed: true, crossingSlot: 12n, crossingTime: 1_800_000_000n }),
    });
    const clock = await T.buildLedgerClockRecord({ owner: s.campaign, subjectCount: 1 });
    const said = T.summarizeInstructions([set, posted], { context: { cluster: "devnet" } });
    expect(said.trusted).toBe(true);
    expect(said.items[0]!.lamportsAtMost).toBe(2_227_200n);
    const [setText, postText] = said.items.map((i) => i.text);
    expect(setText).toContain(`the poster ${s.poster.address}`);
    expect(setText).toContain("slot 1 burned_fees_by_program");
    expect(setText).toContain("with no delay");
    expect(postText).toContain("rule 7a5fde11621a4fa23efa0a23cb731a4ff10e5fc2774c6ffa15a2229fde27b792 (burned_fees)");
    expect(postText).toContain("over slots 10 to 20");
    expect(postText).toContain("totals in the Cake's subject order (subject 0: 9, subject 1: 0)");
    expect(postText).toContain("the running total reached the line at slot 12");
    expect(postText).toContain("anyone to check by running Brot's published count again");
    expect(said.items[1]!.lamportsAtMost).toBe(0n);
    for (const ix of [set, posted, clock]) {
      expect(T.summarizeInstructions([ix], { context: { cluster: "mainnet" } }).trusted).toBe(false);
      expect(T.summarizeInstructions([ix]).trusted).toBe(false);
    }
    // The record is trusted only on a Cake the screen read as an R3 question's: the bytes alone cannot say.
    expect(devnet([clock]).trusted).toBe(false);
  });

  test("no other account, no other PDA, no other seat is trusted", async () => {
    const s = await setUp();
    const set = await T.buildAdminSetLedger({ admin: s.who, poster: s.poster.address, allowlist: HASHES });
    const posted = await T.buildLedgerPost({ poster: s.poster, owner: s.campaign, args: post() });
    const ro = { address: s.who.address, role: AccountRole.READONLY };
    for (const ix of [set, posted]) {
      expect(devnet([extra(ix, ro)]).trusted).toBe(false);
    }
    const wrongRules = (ix: Instruction): Instruction => ({
      ...ix,
      accounts: (ix.accounts ?? []).map((a, i) => (i === (ix === set ? 2 : 1) ? { ...a, address: s.who.address } : a)),
    });
    expect(devnet([wrongRules(set)]).lines.join()).toContain("PdaMismatch");
    expect(devnet([wrongRules(posted)]).trusted).toBe(false);
    // A Cake that is not the campaign's own (`["cake", owner]`) is no R3 Cake's seat.
    const wrongSeat: Instruction = {
      ...posted,
      accounts: (posted.accounts ?? []).map((a, i) => (i === 2 ? { ...a, address: s.who.address } : a)),
    };
    expect(devnet([wrongSeat]).trusted).toBe(false);
    // A flag byte past 1 is no boolean: the program refuses the arguments.
    const data = Uint8Array.from(posted.data ?? []);
    data[1 + 32 + 8 + 8 + 32] = 2;
    expect(devnet([{ ...posted, data }]).trusted).toBe(false);
    // A zero rows hash binds the post to no file: the program refuses it as well.
    const unhashed = Uint8Array.from(posted.data ?? []);
    unhashed.fill(0, 1 + 32 + 8 + 8 + 32 + 1 + 8 + 8);
    expect(devnet([{ ...posted, data: unhashed }]).trusted).toBe(false);
  });

  test("the role instructions accept exactly the one read-only LedgerRules, on devnet only", async () => {
    const s = await setUp();
    const roles = { creditsAuthority: s.who.address, houseOpener: s.who.address, voucherAuthority: s.who.address };
    for (const ix of [
      await T.buildSetRoles({ cluster: "mainnet", admin: s.who, roles }),
      await T.buildSetTeam({ cluster: "mainnet", admin: s.who, team: [s.poster.address] }),
      await T.buildTransferAdmin({ cluster: "mainnet", admin: s.who, newAdmin: s.poster.address }),
      await T.buildAcceptAdmin({ cluster: "mainnet", newAdmin: s.who }),
    ]) {
      // the bare form (the four accounts of mainnet's build, built here for "mainnet"): trusted only where the summary is told mainnet; on devnet, whose program REQUIRES the fifth account, and with no cluster told, it is not
      expect(devnet([ix]).trusted).toBe(false);
      expect(devnet([ix]).lines.join()).toContain("a devnet build requires");
      expect(T.summarizeInstructions([ix], { context: { cluster: "mainnet" } }).trusted).toBe(true);
      expect(T.summarizeInstructions([ix]).trusted).toBe(false);
      const rules = { address: await R.ledgerRulesAddress(), role: AccountRole.READONLY };
      const with1 = extra(ix, rules);
      const said = devnet([with1]);
      expect(said.trusted).toBe(true);
      expect(said.items[0]!.text).toContain("also reads the ledger rules, read-only");
      expect(T.summarizeInstructions([with1], { context: { cluster: "mainnet" } }).trusted).toBe(false);
      expect(T.summarizeInstructions([with1]).trusted).toBe(false);
      expect(devnet([extra(with1, rules)]).trusted).toBe(false);
      expect(devnet([extra(ix, { ...rules, role: AccountRole.WRITABLE })]).trusted).toBe(false);
      expect(devnet([extra(ix, { ...rules, address: s.who.address })]).trusted).toBe(false);
    }
  });

  test("an R3 creation says what each subject counts, the rule's hash, and who posts", async () => {
    const s = await setUp();
    const ask: T.CakeAsk = {
      format: Format.Duel,
      subjects: [
        { source: R.SubjectSource.Ledger, group: 0, field: RULE.byProgram, pool: PROGRAM_A },
        { source: R.SubjectSource.Ledger, group: 1, field: RULE.byProgram, pool: PROGRAM_B },
      ],
      deadlineAt: DEADLINE,
      minGap: 10n,
      ruleHash: R.ledgerRuleHash(RULE.byProgram),
    };
    const create = await T.buildCakeCreate({ payer: s.who, campaign: s.campaign, ask });
    const said = devnet([create]);
    expect(said.trusted).toBe(true);
    const text = said.items[0]!.text;
    expect(text).toContain(`credited to ${PROGRAM_A} (side A)`);
    expect(text).toContain(`credited to ${PROGRAM_B} (side B)`);
    expect(text).toContain("YES when side A is ahead of side B by at least 10 lamports (a tie or a short lead is NO)");
    expect(text).toContain(
      `counted by Brot by the published rule burned_fees_by_program (hash ${R.LEDGER_RULE_HASHES[1]})`,
    );
    expect(text).toContain("which anyone can run again");
    expect(text).toContain(
      "the review window is at least 24 hours (a team key may end it earlier by confirming the result)",
    );
    expect(text).not.toContain("the review lasts");
    // LedgerRules missing, in the wrong place or writable: untrusted.
    const [rules, ...programs] = create.accounts!.slice(7);
    const swapped = { ...create, accounts: [...create.accounts!.slice(0, 7), ...programs, rules!] };
    const missing = { ...create, accounts: create.accounts!.slice(0, 7).concat(programs) };
    const writable = {
      ...create,
      accounts: [...create.accounts!.slice(0, 7), { ...rules!, role: AccountRole.WRITABLE }, ...programs],
    };
    for (const ix of [swapped, missing, writable]) expect(devnet([ix]).trusted).toBe(false);
    // The program's two refusals the bytes carry: a forbidden word is none of the text's.
    for (const word of ["market", "bet", "devnet", "odds", "race"])
      expect(text.toLowerCase()).not.toMatch(new RegExp(`\\b${word}\\b`));
  });

  test("a join on an R3 campaign the screen read takes LedgerRules first, read-only, and on devnet only; any other join takes none", async () => {
    const s = await setUp();
    const metric = PROGRAM_A;
    const join = {
      baker: s.who,
      campaign: s.campaign,
      metricAccount: metric,
      side: P.Side.Yes,
      amount: 1_000n,
      minReturnBps: 0,
    };
    const terms = { expectedEntryTotal: 0n, joinIndex: 0 };
    const plain = await T.buildJoinCampaign({ ...join, ...terms });
    const r3 = await T.buildJoinCampaign({ ...join, ...terms, r3: true });
    const read = (flags: number, kind = R.ReaderKind.CakeAnswer) => ({
      campaigns: new Map([
        [
          s.campaign as string,
          new Proxy(
            { kind, metricAccount: metric, currency: 0 },
            { get: (t, k) => (k in t ? (t as never)[k] : 0n) },
          ) as never,
        ],
      ]),
      cakes: new Map([[metric as string, { flags } as never]]),
    });
    const said = (ix: Instruction, context: object) =>
      T.summarizeInstructions([ix], { context, feePayer: s.who.address });
    const R3 = read(2);
    expect(said(r3, { cluster: "devnet", ...R3 }).trusted).toBe(true);
    expect(said(r3, { cluster: "devnet", ...R3 }).trusted).toBe(true);
    // missing, writable, or not the PDA: not trusted; and not on mainnet or with no cluster told
    expect(said(plain, { cluster: "devnet", ...R3 }).trusted).toBe(false);
    expect(said(plain, { cluster: "devnet", ...R3 }).lines.join()).toContain("takes the ledger rules");
    const rules = { address: await R.ledgerRulesAddress(), role: AccountRole.READONLY };
    expect(said(extra(plain, { ...rules, role: AccountRole.WRITABLE }), { cluster: "devnet", ...R3 }).trusted).toBe(
      false,
    );
    expect(said(extra(plain, { ...rules, address: s.who.address }), { cluster: "devnet", ...R3 }).trusted).toBe(false);
    expect(said(r3, { cluster: "mainnet", ...R3 }).trusted).toBe(false);
    expect(said(r3, R3).trusted).toBe(false);
    // a campaign that is not R3 (no ledger flag, or another kind, or one the screen did not read) takes no extra account
    expect(said(plain, { cluster: "devnet", ...read(0) }).trusted).toBe(true);
    expect(said(r3, { cluster: "devnet", ...read(0) }).trusted).toBe(false);
    expect(said(r3, { cluster: "devnet", ...read(2, R.ReaderKind.PriceTouch) }).trusted).toBe(false);
    expect(said(r3, { cluster: "devnet" }).trusted).toBe(false);
  });

  test("a rule hash the SDK does not know is told as unknown, never under a known rule's name", async () => {
    const s = await setUp();
    const ask: T.CakeAsk = {
      format: Format.OverUnder,
      subjects: [{ source: R.SubjectSource.Ledger, field: RULE.burnedFees }],
      deadlineAt: DEADLINE,
      line: 1_000_000n,
      ruleHash: new Uint8Array(32).fill(7),
    };
    const text = devnet([await T.buildCakeCreate({ payer: s.who, campaign: s.campaign, ask })]).items[0]!.text;
    expect(text).toContain(`counted by Brot by ${"07".repeat(32)} (a rule this SDK does not know)`);
    expect(text).not.toContain("published rule");
    expect(text).not.toContain("burned_fees");
  });

  test("a Cake's operator keys are told by slot, as a house opening's are (no role, no name)", async () => {
    const s = await setUp();
    const ask: T.CakeAsk = {
      format: Format.OverUnder,
      subjects: [{ source: R.SubjectSource.Ledger, field: RULE.burnedFees }],
      deadlineAt: DEADLINE,
      line: 1_000_000n,
      ruleHash: R.ledgerRuleHash(RULE.burnedFees),
    };
    const said = async (operators: Address[]) =>
      devnet([await T.buildCakeCreate({ payer: s.who, campaign: s.campaign, ask, operators })]).items[0]!.text;
    const ZERO = "11111111111111111111111111111111" as Address;
    expect(await said([PROGRAM_A, PROGRAM_B])).toContain(
      `a house demonstration whose operator 1 ${PROGRAM_A} and operator 2 ${PROGRAM_B} may not join`,
    );
    expect(await said([ZERO, PROGRAM_B])).toContain(`a house demonstration whose operator 2 ${PROGRAM_B} may not join`);
    expect(await said([])).not.toContain("a house demonstration");
  });

  test("a post's totals are named by program on a Cake the screen read, so a swapped pair shows", async () => {
    const s = await setUp();
    const cake = {
      format: Format.Duel,
      subjectCount: 2,
      subjects: [
        { source: R.SubjectSource.Ledger, field: RULE.byProgram, group: 0, account: PROGRAM_A },
        { source: R.SubjectSource.Ledger, field: RULE.byProgram, group: 1, account: PROGRAM_B },
      ],
    } as never;
    const swapped = await T.buildLedgerPost({ poster: s.poster, owner: s.campaign, args: post({ totals: [4n, 9n] }) });
    const said = T.summarizeInstructions([swapped], {
      context: { cluster: "devnet", cakes: new Map([[swapped.accounts![2]!.address, cake]]) },
    });
    expect(said.items[0]!.text).toContain(`(subject 0 (${PROGRAM_A}): 4, subject 1 (${PROGRAM_B}): 9)`);
    // a sum's total belongs to no program; a screen that has not read the Cake says the subject alone
    expect(devnet([swapped]).items[0]!.text).toContain("(subject 0: 4, subject 1: 9)");
  });

  test("a Clock record that names no subject is refused (the program's 6021), and says so with or without the Cake", async () => {
    const s = await setUp();
    const clock = await T.buildLedgerClockRecord({ owner: s.campaign, subjectCount: 1 });
    const data = Uint8Array.from(clock.data ?? []);
    data[2] = 0;
    data[3] = 0;
    const zero = { ...clock, data };
    const cake = { format: Format.OverUnder, subjectCount: 1, subjects: [{ source: R.SubjectSource.Ledger }] } as never;
    for (const context of [
      { cluster: "devnet" as const },
      { cluster: "devnet" as const, cakes: new Map([[s.cake, cake]]) },
    ]) {
      const said = T.summarizeInstructions([zero], { context });
      expect(said.trusted).toBe(false);
      expect(said.lines.join()).toContain("a mask of zero");
    }
    // the same record with its subject named is trusted on the Cake the screen read, and its sentence is the R3 one only there
    const ok = T.summarizeInstructions([clock], { context: { cluster: "devnet", cakes: new Map([[s.cake, cake]]) } });
    expect(ok.trusted).toBe(true);
    expect(ok.items[0]!.text).toContain("Record the deadline's own slot and time");
  });

  test("a Clock record is trusted on an R3 Cake the screen read, with no account", async () => {
    const s = await setUp();
    const clock = await T.buildLedgerClockRecord({ owner: s.campaign, subjectCount: 2 });
    const cake = {
      format: Format.Duel,
      subjectCount: 2,
      subjects: [{ source: R.SubjectSource.Ledger }, { source: R.SubjectSource.Ledger }],
    } as never;
    const said = T.summarizeInstructions([clock], { context: { cluster: "devnet", cakes: new Map([[s.cake, cake]]) } });
    expect(said.trusted).toBe(true);
    expect(said.items[0]!.text).toContain("Record the deadline's own slot and time");
    const one = await T.buildLedgerClockRecord({ owner: s.campaign, subjectCount: 1 });
    const partial = T.summarizeInstructions([one], {
      context: { cluster: "devnet", cakes: new Map([[s.cake, cake]]) },
    });
    expect(partial.trusted).toBe(false);
    expect(partial.lines.join()).toContain("RecordIncomplete");
    const baseline = Uint8Array.from(clock.data ?? []);
    baseline[1] = 0;
    const again = T.summarizeInstructions([{ ...clock, data: baseline }], {
      context: { cluster: "devnet", cakes: new Map([[s.cake, cake]]) },
    });
    expect(again.lines.join()).toContain("RecordAlreadyMade");
  });
});

describe("the post's arguments from a count's summary.json", () => {
  const cake = (slot: number, accounts: string[]) =>
    ({
      subjectCount: accounts.length,
      subjects: accounts.map((account, group) => ({ source: R.SubjectSource.Ledger, field: slot, group, account })),
      content: { ruleHash: R.ledgerRuleHash(slot), line: 5_000n },
      createdSlot: 100n,
      records: [{ measureSlot: 200n }],
    }) as never;
  const summary = (over: Partial<R.LedgerCountSummary> = {}): R.LedgerCountSummary => ({
    rule: "burned_fees",
    rule_hash: R.LEDGER_RULE_HASHES[0]!,
    from_slot: 100,
    to_slot: 200,
    line: "5000",
    total: "7500",
    program_totals: null,
    crossing: { slot: 150, running: "5000" },
    rows_sha256: "11".repeat(32),
    ...over,
  });

  test("a sum with a crossing: the total, the crossing's slot, the side file's time, the rows' hash", () => {
    const args = R.ledgerPostArgsOf(cake(0, ["11111111111111111111111111111111"]), summary(), 1_800_000_050n);
    expect(args.totals).toEqual([7_500n, 0n]);
    expect([args.crossed, args.crossingSlot, args.crossingTime]).toEqual([true, 150n, 1_800_000_050n]);
    expect(R.bytesToHex(args.dataHash)).toBe("11".repeat(32));
    expect([args.fromSlot, args.toSlot]).toEqual([100n, 200n]);
    expect(R.bytesToHex(args.ruleHash)).toBe(R.LEDGER_RULE_HASHES[0]!);
  });

  test("a duel: each total in the Cake's subject order, never A and B by address", () => {
    const [x, y] = ["Aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa", "Bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb"];
    const s = summary({
      rule: "burned_fees_by_program",
      rule_hash: R.LEDGER_RULE_HASHES[1]!,
      line: null,
      crossing: null,
      program_totals: [
        { program: y!, total: "30" },
        { program: x!, total: "20" },
      ],
    });
    const args = R.ledgerPostArgsOf(cake(1, [x!, y!]), s, null);
    expect(args.totals).toEqual([20n, 30n]);
    expect([args.crossed, args.crossingSlot, args.crossingTime]).toEqual([false, 0n, 0n]);
  });

  test("it refuses a summary that is not the Cake's, and a crossing with no time", () => {
    const one = cake(0, ["11111111111111111111111111111111"]);
    expect(() => R.ledgerPostArgsOf(one, summary({ rule: "transactions" }), 5n)).toThrow(RangeError);
    expect(() => R.ledgerPostArgsOf(one, summary({ rule_hash: "00".repeat(32) }), 5n)).toThrow(RangeError);
    expect(() => R.ledgerPostArgsOf(one, summary({ from_slot: 101 }), 5n)).toThrow(RangeError);
    expect(() => R.ledgerPostArgsOf(one, summary({ to_slot: 201 }), 5n)).toThrow(RangeError);
    expect(() => R.ledgerPostArgsOf(one, summary(), null)).toThrow(RangeError);
    expect(() => R.ledgerPostArgsOf(one, summary({ total: "1.5" }), 5n)).toThrow(RangeError);
    const [x] = ["Aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa"];
    const by = cake(1, [x!, "Bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb"]);
    const s = summary({
      rule: "burned_fees_by_program",
      rule_hash: R.LEDGER_RULE_HASHES[1]!,
      line: null,
      crossing: null,
    });
    expect(() => R.ledgerPostArgsOf(by, { ...s, program_totals: [{ program: x!, total: "1" }] }, null)).toThrow(
      RangeError,
    );
  });
  test("the line the count ran with is the Cake's: another line, higher or lower, is refused (it would move the crossing)", () => {
    const one = cake(0, ["11111111111111111111111111111111"]);
    expect(R.ledgerPostArgsOf(one, summary(), 5n).crossingSlot).toBe(150n);
    for (const line of ["1", "4999", "5001", "62500", null])
      expect(() => R.ledgerPostArgsOf(one, summary({ line }), 5n)).toThrow(/line/);
    // a crossing whose running total is below the Cake's line is no crossing of this Cake, whatever the summary's own line says
    expect(() => R.ledgerPostArgsOf(one, summary({ crossing: { slot: 150, running: "4999" } }), 5n)).toThrow(/below/);
    expect(R.ledgerPostArgsOf(one, summary({ crossing: { slot: 150, running: "5000" } }), 5n).crossed).toBe(true);
    // rules 1 and 2 count against no line: a summary that carries one is another question's
    const [x, y] = ["Aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa", "Bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb"];
    const by = summary({
      rule: "burned_fees_by_program",
      rule_hash: R.LEDGER_RULE_HASHES[1]!,
      line: null,
      crossing: null,
      program_totals: [
        { program: x!, total: "1" },
        { program: y!, total: "2" },
      ],
    });
    expect(R.ledgerPostArgsOf(cake(1, [x!, y!]), by, null).totals).toEqual([1n, 2n]);
    expect(() => R.ledgerPostArgsOf(cake(1, [x!, y!]), { ...by, line: "5000" }, null)).toThrow(/line/);
    const lead = summary({
      rule: "burned_fees_lead",
      rule_hash: R.LEDGER_RULE_HASHES[2]!,
      line: null,
      crossing: null,
      program_totals: [{ program: x!, total: "-3" }],
    });
    expect(R.ledgerPostArgsOf(cake(2, [x!]), lead, null).totals).toEqual([-3n, 0n]);
    expect(() => R.ledgerPostArgsOf(cake(2, [x!]), { ...lead, line: "1" }, null)).toThrow(/line/);
  });

  test("a count whose burn check found a differing block, and a count of another cluster, are refused", () => {
    const one = cake(0, ["11111111111111111111111111111111"]);
    const burn = { blocks: 100, differing: 0, first_differing_slot: null };
    expect(R.ledgerPostArgsOf(one, summary({ burn_check: burn }), 5n).crossed).toBe(true);
    expect(() =>
      R.ledgerPostArgsOf(one, summary({ burn_check: { blocks: 100, differing: 2, first_differing_slot: 120 } }), 5n),
    ).toThrow(/burn check/);
    // the cluster is named by the caller; the summary's genesis hash must be that cluster's
    const devnet = summary({ genesis_hash: R.GENESIS_HASHES.devnet });
    expect(R.ledgerPostArgsOf(one, devnet, 5n, "devnet").crossed).toBe(true);
    expect(() => R.ledgerPostArgsOf(one, summary({ genesis_hash: R.GENESIS_HASHES.mainnet }), 5n, "devnet")).toThrow(
      /another cluster/,
    );
    expect(() => R.ledgerPostArgsOf(one, summary(), 5n, "devnet")).toThrow(/another cluster/);
    expect(R.ledgerPostArgsOf(one, summary(), 5n).crossed).toBe(true); // no cluster named: the genesis hash is not compared
  });
  test("a Cake passed without its records is never called lapsed: the Clock record's window cannot be told", () => {
    const base = { content: { deadlineAt: 1_000n }, priceGraceSecs: 86_400, counterGraceSecs: 300 };
    const lapsed = (cake: object, now: bigint) =>
      R.cakeLapsed(cake as never, R.SubjectSource.Ledger, "measure", now, 0n);
    const made = { ...base, records: [{ measureSlot: 77n }] };
    const unmade = { ...base, records: [{ measureSlot: 0n }] };
    // with the records: the Clock record made is the post's window (a price grace, that instant included), not made is the counter grace
    expect([lapsed(made, 1_300n), lapsed(made, 1_000n + 86_400n), lapsed(made, 1_000n + 86_401n)]).toEqual([
      false,
      false,
      true,
    ]);
    expect([lapsed(unmade, 1_299n), lapsed(unmade, 1_300n)]).toEqual([false, true]);
    // without them: no void is predicted at +300 s for a Cake whose Clock record exists, nor at any other instant
    for (const now of [1_299n, 1_300n, 1_000n + 86_401n, 9_999_999n]) expect(lapsed(base, now)).toBe(false);
    expect(R.cakeLapsed(base as never, R.SubjectSource.Ledger, "baseline", 9_999_999n, 0n)).toBe(false);
  });
});
