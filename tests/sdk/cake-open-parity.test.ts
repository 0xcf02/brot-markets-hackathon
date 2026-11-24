/**
 * Purpose: `validateOpenCampaign`'s kind 19 mirror against the binary (QUESTION-FORMATS-SPEC 1.0.3 sections 4.1, 6.0,
 *          6.2, 6.3 and 8.2; the program lane's fix round): each question fed to both from the same LiteSVM world, the
 *          SDK's verdict (with `cake_create`'s checks first, read/validate/cake-create.ts) against `cake_create` and the
 *          opening sent together by the test kit: an accepted duel and every refusal the fix round added that a wallet
 *          can reach (the deadline off the 300 s grid, a feed Brot cannot record, a price basket, F2 on a price, a
 *          stake-pool question with too few epoch turns; since the qw fix round, the Cake's window, mixed sources and
 *          eight pool sizes), and the duplicate question by the SDK's own key. Needs the SBF build (the devnet one). Filter:
 *          `bun test tests/ -t "kind 19's opening in the SDK's mirror"`.
 * Version: 0.1.1
 * Sprint:  47 (lane qw)
 */
import { describe, expect, test } from "bun:test";
import { generateKeyPairSigner, type Address } from "@solana/kit";

import * as R from "@brot/sdk/read";

import * as P from "../brot/program";
import { openCake } from "../brot/questions-cake-flow";
import { addressBytes, cakeWorld, FEEDS, Format, Source, type CakeAsk } from "../brot/questions-cake-kit";
import { clockInEpoch, E, POOL_A, POOL_B, setPool, capturedTotals } from "../brot/questions-cake-pools";
import { now, type World } from "../brot/setup";
import type { UsdcWorld } from "../brot/usdc-support";

const raw = (w: World, at: Address) => {
  const a = w.client.svm.getAccount(at);
  return a.exists ? { address: at, owner: a.programAddress as string, data: new Uint8Array(a.data) } : null;
};
const shape = (x: { owner: string; data: Uint8Array } | null) =>
  x ? { owner: x.owner, dataLength: x.data.length } : null;
const onGrid = (t: bigint) => t - (t % 300n);

/** The SDK's question for a kit ask: a price by its feed's index, a pool by its account. */
const questionOf = (a: CakeAsk): R.CakeQuestion => ({
  format: a.format,
  subjects: a.subjects.map((s) => ({
    source: s.source,
    group: s.group ?? 0,
    ...(s.feed ? { feedIndex: FEEDS[s.feed].index } : {}),
    ...(s.pool ? { pool: s.pool } : {}),
  })),
  deadlineAt: a.deadlineAt,
  epochStart: a.epochStart,
  epochEnd: a.epochEnd,
  currency: a.usdc ? 1 : 0,
  orderDesc: (a.orderDesc ?? 0) === 1,
  line: a.line,
});

/** The SDK's verdict on a paid opening of `a`, then the program's, from the same world. */
async function both(w: UsdcWorld, a: CakeAsk, id: bigint) {
  const campaign = await P.campaignPda(id);
  const clock = w.client.svm.getClock();
  const chain = { unixTimestamp: clock.unixTimestamp, slot: clock.slot, epoch: clock.epoch };
  const q = questionOf(a);
  const hash = (() => {
    try {
      const counts = { format: q.format, subjectCount: q.subjects.length, answerCount: 2 };
      return R.cakeContentHash(counts, R.expandedContent(q, chain.unixTimestamp), R.storedSubjects(q, "devnet"));
    } catch {
      return null;
    }
  })();
  const marker = hash ? await R.questionAddress(R.cakeQuestionKey(hash, q.currency ?? 0)) : null;
  const sysvar = raw(w, R.CLOCK_SYSVAR_ID);
  const schedule = raw(w, R.EPOCH_SCHEDULE_SYSVAR_ID);
  const pace =
    sysvar && schedule
      ? {
          epochStartTimestamp: new DataView(sysvar.data.buffer, sysvar.data.byteOffset).getBigInt64(8, true),
          epochSchedule: R.epochScheduleFromBytes(schedule.data),
        }
      : undefined;
  const config = R.decodeGlobalConfig(raw(w, await P.configPda())!);
  const sdk = await R.validateOpenCampaign({
    signer: w.creator.address,
    args: {
      id,
      tier: P.Tier.Loaf,
      kind: 19,
      direction: 0,
      feedId: new Uint8Array(32),
      target: 0n,
      deadlineAt: a.deadlineAt,
      maxLamports: 10n * P.SOL,
      epoch: 0n,
      expectedParamsVersion: config.paramsVersion,
      currency: q.currency ?? 0,
    },
    config,
    clock: chain,
    metricAddress: await R.cakeAddress(campaign),
    metric: null,
    solUsd: raw(w, R.SOL_USD_ACCOUNT),
    campaignAccount: shape(raw(w, campaign)),
    vaultAccount: shape(raw(w, await R.vaultAddress(campaign))),
    questionAccount: marker ? shape(raw(w, marker)) : null,
    cake: { question: q, pools: a.subjects.flatMap((s) => (s.pool ? [raw(w, s.pool)] : [])), pace },
  });
  const sent = (await openCake(w, a, "paid", { id })).sent;
  const program = sent.ok ? "accepted" : (R.errorName(sent.code ?? -1) ?? `code ${sent.code}`);
  return { sdk: sdk.ok ? "accepted" : sdk.refusal.errorName, program };
}

const duel = (w: World, deadlineAt?: bigint): CakeAsk => ({
  format: Format.Duel,
  subjects: [
    { source: Source.PythPrice, group: 0, feed: "SOL" },
    { source: Source.PythPrice, group: 1, feed: "ETH" },
  ],
  deadlineAt: deadlineAt ?? onGrid(now(w.client) + 7n * P.DAY),
});

describe("kind 19's opening in the SDK's mirror", () => {
  test("a duel opens; the same question again is DuplicateQuestion; the fix round's refusals, each as the program's", async () => {
    const w = await cakeWorld();
    const eight = await Promise.all(Array.from({ length: 8 }, async () => (await generateKeyPairSigner()).address));
    let id = 4_700n;
    const ask = duel(w);
    expect(await both(w, ask, id++)).toEqual({ sdk: "accepted", program: "accepted" });
    expect(await both(w, ask, id++)).toEqual({ sdk: "DuplicateQuestion", program: "DuplicateQuestion" });
    const cases: [CakeAsk, R.BrotErrorName][] = [
      [duel(w, onGrid(now(w.client) + 8n * P.DAY) + 7n), "CakeContentInvalid"],
      [
        {
          ...duel(w),
          subjects: [
            { source: Source.PythPrice, group: 0, feed: "WIF" },
            { source: Source.PythPrice, group: 1, feed: "BONK" },
          ],
        },
        "FeedNotOnList",
      ],
      [
        { ...duel(w), subjects: [...duel(w).subjects, { source: Source.PythPrice, group: 1, feed: "BTC" }] },
        "PriceBasketRefused",
      ],
      [
        {
          format: Format.OverUnder,
          subjects: [{ source: Source.PythPrice, feed: "SOL" }],
          deadlineAt: duel(w).deadlineAt,
          line: 1n,
        },
        "DegenerateQuestion",
      ],
      // The fix round (coordinator L9): the Cake's window, mixed sources, and the cap of seven pool sizes.
      [duel(w, onGrid(now(w.client) + 1_200n)), "WindowOutOfRange"],
      [
        {
          ...duel(w),
          subjects: [
            { source: Source.PythPrice, group: 0, feed: "SOL" },
            { source: Source.StakePoolYield, group: 1, pool: POOL_A.at },
          ],
        },
        "SubjectsNotComparable",
      ],
      [
        {
          format: Format.OverUnder,
          subjects: eight.map((pool) => ({ source: Source.StakePoolSize, pool })),
          deadlineAt: duel(w).deadlineAt,
          line: P.SOL,
        },
        "CakeContentInvalid",
      ],
    ];
    for (const [a, error] of cases) expect(await both(w, a, id++)).toEqual({ sdk: error, program: error });
  });

  test("a stake-pool question: E1 two epochs past E0 opens; one epoch is TooFewEpochTurns", async () => {
    const w = await cakeWorld();
    const T = now(w.client) - 40_000n;
    clockInEpoch(w, E, 100_000n, T);
    const [A, B] = [capturedTotals(POOL_A), capturedTotals(POOL_B)];
    setPool(w, POOL_A, E, A.total, A.supply);
    setPool(w, POOL_B, E, B.total, B.supply);
    const aFirst = Buffer.compare(Buffer.from(addressBytes(POOL_A.at)), Buffer.from(addressBytes(POOL_B.at))) < 0;
    const [first, second] = aFirst ? [POOL_A, POOL_B] : [POOL_B, POOL_A];
    const pools: CakeAsk = {
      format: Format.Duel,
      subjects: [
        { source: Source.StakePoolYield, group: 0, pool: first.at },
        { source: Source.StakePoolYield, group: 1, pool: second.at },
      ],
      deadlineAt: onGrid(T + 650_000n),
      epochStart: E + 1n,
      epochEnd: E + 3n,
    };
    expect(await both(w, { ...pools, epochEnd: E + 2n }, 4_800n)).toEqual({
      sdk: "TooFewEpochTurns",
      program: "TooFewEpochTurns",
    });
    expect(await both(w, pools, 4_801n)).toEqual({ sdk: "accepted", program: "accepted" });
  });
});
