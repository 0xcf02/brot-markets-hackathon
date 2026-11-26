/**
 * Purpose: question 68, "which of five house DBC curves graduates first", through the SDK against the binary (QUESTION-FORMATS-SPEC
 *          1.0.5 sections 3.2, 6.4 and 7.9; Sprint 50, after lane qp's fix round) on the real DBC pool bytes captured from mainnet:
 *          `preparePotOpening` prepares the house's F4 on five curves with an operator key and a last answer "none", its summary
 *          trusted with exactly one read-only curve a subject (any other, a writable one or a missing one is not), and it lands;
 *          the Cake names the curves by their addresses and the last answer "None"; and the SDK refuses what the program does, each
 *          with its error: a wallet (`SourceNotPublic`), no operator key, two curves or a second order (`CakeContentInvalid`), a
 *          curve that completed (`AnswerCertainAtBirth`), one that is not a DBC pool (`ReaderWrongOwner`). Shape and house rules
 *          without a binary: tests/sdk/pot-f4-stamps-shape.test.ts. Needs the SBF build.
 *          Filter: `bun test tests/ -t "question 68 through the SDK"`.
 * Version: 0.1.0
 * Sprint:  50 (lane qw, after lane qp's fix round)
 */
import { afterEach, describe, expect, test } from "bun:test";
import { AccountRole, createSolanaRpc, generateKeyPairSigner, type Address } from "@solana/kit";
import { isFailedTransaction } from "@solana/kit-plugin-litesvm";

import * as R from "@brot/sdk/read";
import { Format, SubjectSource } from "@brot/sdk/read";
import * as T from "@brot/sdk/tx";

import { addressBytes, ask, potWorld } from "../brot/questions-pot-kit";
import { setFixture } from "../brot/readers";
import { startFakeRpc, type FakeRpc } from "./fake-rpc";
import { land, must } from "./pot-f5-support";
import { raw } from "./pot-open-both";

const AT = { migrationProgress: 308 } as const;
let rpc: FakeRpc | null = null;
afterEach(() => rpc?.close());

type World = Awaited<ReturnType<typeof potWorld>>;

/** `n` curves on their way, in the ascending address order the canonical question wants. */
async function curves(w: World, n = 5, stage = 0) {
  const made = await Promise.all(Array.from({ length: n }, async () => (await generateKeyPairSigner()).address));
  made.sort((a, b) => Buffer.compare(addressBytes(a), addressBytes(b)));
  for (const at of made)
    setFixture(w.client, "dbc-pool-stage0", { at, mutate: (_, view) => view.setUint8(AT.migrationProgress, stage) });
  return made;
}

const stampAsk = (w: World, list: Address[], over: Partial<R.PotAsk> = {}): R.PotAsk => ({
  format: Format.MultipleChoice,
  answerCount: list.length + 1,
  subjects: list.map((account) => ({ source: SubjectSource.DbcGraduation, account })),
  deadlineAt: ask(w).deadlineAt,
  ...over,
});

describe("question 68 through the SDK", () => {
  test("the house's question on five curves is prepared, trusted with its curves, and lands; the Cake names them", async () => {
    const w = await potWorld();
    rpc = startFakeRpc(w);
    const client = createSolanaRpc(rpc.url);
    const list = await curves(w);
    const operator = (await generateKeyPairSigner()).address;
    const a = stampAsk(w, list);
    const done = must(
      await T.preparePotOpening({ rpc: client, opener: w.opener, ask: a, path: "house", operators: [operator] }),
    );
    expect(done.summary.trusted).toBe(true);
    const lines = done.summary.lines.join(" ");
    expect(lines).toContain("the Meteora DBC curve passed as read-only account 1 after the listed ones");
    expect(isFailedTransaction(await land(w, done))).toBe(false);
    const cake = R.viewCake(raw(w, (await R.potCakeAddress(done.check.pot as never)) as never)!);
    expect([cake.format, cake.answerCount, cake.subjectCount]).toEqual([Format.MultipleChoice, 6, 5]);
    const names = R.potAnswerNames(cake)!;
    expect(names.slice(0, 5)).toEqual(list.map((c) => `Curve ${c.slice(0, 4)}…${c.slice(-4)}`));
    expect(names[5]).toBe("None");
    // The summary trusts exactly one read-only curve a subject: a writable one, a swapped one and a missing one are not.
    const ix = await T.buildHousePotOpen({
      opener: w.opener,
      ask: a,
      questionKey: done.check.questionKey,
      expectedParamsVersion: R.decodeGlobalConfig(raw(w, await R.configAddress())!).paramsVersion,
      operators: [operator],
    });
    const item = (x: typeof ix) => T.summarizeInstructions([x], { context: { cluster: "devnet" } }).items[0]!;
    const first = ix.accounts!.length - 5;
    expect(item(ix).trusted).toBe(true);
    const alter = (f: (m: NonNullable<typeof ix.accounts>[number], i: number) => typeof m | null) => ({
      ...ix,
      accounts: ix.accounts!.flatMap((m, i) => (i >= first ? [f(m, i - first)].filter((x) => x !== null) : [m])),
    });
    expect(item(alter((m, i) => (i === 2 ? { ...m, role: AccountRole.WRITABLE } : m)) as typeof ix).trusted).toBe(
      false,
    );
    expect(item(alter((m, i) => (i === 4 ? null : m)) as typeof ix).trusted).toBe(false);
    expect(item(alter((m, i) => (i === 1 ? { ...ix.accounts![first]! } : m)) as typeof ix).trusted).toBe(false);
  });

  test("the SDK refuses what the program does: a wallet, no operator, two curves, a second order, a completed curve, a stranger", async () => {
    const w = await potWorld();
    rpc = startFakeRpc(w);
    const client = createSolanaRpc(rpc.url);
    const list = await curves(w);
    const operator = (await generateKeyPairSigner()).address;
    const refusal = async (a: R.PotAsk, path: "paid" | "house" = "house", operators: Address[] = [operator]) => {
      const p = await T.preparePotOpening({
        rpc: client,
        opener: path === "house" ? w.opener : w.creator,
        ask: a,
        path,
        operators,
      });
      return p.ok ? "ok" : p.stage === "check" ? p.check.refusal.errorName : p.stage;
    };
    expect(await refusal(stampAsk(w, list), "paid")).toBe("SourceNotPublic");
    expect(await refusal(stampAsk(w, list), "house", [])).toBe("CakeContentInvalid");
    expect(await refusal(stampAsk(w, list.slice(0, 2)))).toBe("CakeContentInvalid");
    expect(await refusal(stampAsk(w, list, { answerCount: 5 }))).toBe("CakeContentInvalid");
    expect(await refusal(stampAsk(w, list, { orderDesc: true }))).toBe("CakeContentInvalid");
    const done = await curves(w, 5, 1);
    expect(await refusal(stampAsk(w, done))).toBe("AnswerCertainAtBirth");
    const stranger = (await generateKeyPairSigner()).address;
    expect(
      await refusal(
        stampAsk(
          w,
          [...list.slice(0, 4), stranger].sort((x, y) => Buffer.compare(addressBytes(x), addressBytes(y))),
        ),
      ),
    ).toBe("ReaderWrongOwner");
  });
});
