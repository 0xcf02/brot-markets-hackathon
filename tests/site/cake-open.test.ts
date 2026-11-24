/**
 * Purpose: kind 19's creation box (app/features/cake-open; Sprint 47's open item 3) against the program's rules: its
 *          closed list is exactly the pairs of format and source `cakeGroupLimits` (the SDK's mirror of `group_limits`)
 *          accepts; a draft's question puts its subjects in the canonical order with `order_desc` so YES always backs
 *          the first side named, in both key orders, and lands through `prepareCakeOpening` in one transaction with the
 *          Cake naming that side first; pool questions (a duel on SOL per token, a line on it, a duel of two pools a side
 *          on SOL) pass `cake_create`'s mirror with E0 the next epoch and E1 the last that starts before the end; the
 *          line and the days read as the Cake stores them; and the box is off the page while bit 19 is off, offering
 *          only the formats the config switched on. The LiteSVM parts need the SBF build (the devnet one). Filter:
 *          `bun test tests/ -t "kind 19's creation box"`.
 * Version: 0.1.0
 * Sprint:  48 (lane qw)
 */
import { afterEach, describe, expect, test } from "bun:test";
import { createSolanaRpc, signTransactionMessageWithSigners, type Address } from "@solana/kit";

import * as R from "@brot/sdk/read";
import { prepareCakeOpening } from "@brot/sdk/tx";

import { cakeBoxOpen, cakeRefusal, shapesOpen } from "../../app/features/cake-open/reads";
import {
  draftGap,
  epochsFor,
  FIRST_DRAFT,
  lineOf,
  questionOf,
  SHAPES,
  type CakeDraft,
} from "../../app/features/cake-open/question";
import { draftAnswers, draftSentence, earliestPoolEnd, feedName } from "../../app/features/cake-open/words";
import * as P from "../brot/program";
import { cakeWorld } from "../brot/questions-cake-kit";
import { E, morePools, POOL_A, POOL_B, poolWorld } from "../brot/questions-cake-pools";
import { now, type World } from "../brot/setup";
import { startFakeRpc, type FakeRpc } from "../sdk/fake-rpc";
import { ready } from "../sdk/prepared";

let rpc: FakeRpc | null = null;
afterEach(() => rpc?.close());

const raw = (w: World, at: Address) => {
  const a = w.client.svm.getAccount(at);
  return a.exists ? { address: at as string, owner: a.programAddress as string, data: new Uint8Array(a.data) } : null;
};

/** The box's world read from LiteSVM as ./reads.ts reads it from the cluster. */
async function worldOf(w: World) {
  const clock = w.client.svm.getClock();
  const sysvar = raw(w, R.CLOCK_SYSVAR_ID)!;
  const schedule = raw(w, R.EPOCH_SCHEDULE_SYSVAR_ID)!;
  const epochStartTimestamp = new DataView(sysvar.data.buffer, sysvar.data.byteOffset).getBigInt64(8, true);
  return {
    config: R.decodeGlobalConfig(raw(w, await P.configPda())!),
    chain: { unixTimestamp: clock.unixTimestamp, slot: clock.slot, epoch: clock.epoch },
    pace: { epochStartTimestamp, epochSchedule: R.epochScheduleFromBytes(schedule.data) },
  };
}

const draft = (over: Partial<CakeDraft>): CakeDraft => ({ ...FIRST_DRAFT, ...over });

describe("kind 19's creation box", () => {
  test("its closed list is exactly the pairs of format and source the program accepts", () => {
    const accepted: string[] = [];
    for (let format = 0; format < 16; format++)
      for (let source = 0; source < 16; source++) {
        try {
          R.cakeGroupLimits(format, source);
          accepted.push(`${format}/${source}`);
        } catch (error) {
          if (!R.isRefusal(error, "CakeContentInvalid")) throw error;
        }
      }
    expect(SHAPES.map((s) => `${s.format}/${s.source}`).sort()).toEqual(accepted.sort());
    expect([feedName("3"), feedName("1")]).toEqual(["SOL", "ETH"]);
  });

  test("the line and the days read as the Cake stores them; what a draft lacks is named", () => {
    expect(lineOf(draft({ shape: "rate-line", line: "1.25" }))).toBe(125n);
    expect(lineOf(draft({ shape: "rate-line", line: "-0.5" }))).toBe(-50n);
    expect(lineOf(draft({ shape: "rate-line", line: "1.234" }))).toBeNull();
    expect(lineOf(draft({ shape: "size-line", line: "12.5" }))).toBe(12_500_000_000n);
    expect(draftGap(draft({ days: "0" }))).toBe("days");
    expect(draftGap(draft({ b: ["3"] }))).toBe("same");
    expect(draftGap(draft({ shape: "rate-duel", a: ["not a pool"], b: [POOL_A.at] }))).toBe("pool");
    expect(draftGap(draft({ shape: "rate-line", a: [POOL_A.at], line: "" }))).toBe("line");
    const six = Array.from({ length: 6 }, () => POOL_A.at as string);
    expect(draftGap(draft({ shape: "size-duel", a: six, b: [POOL_B.at] }))).toBe("limits");
    const chain = { unixTimestamp: 1_800_000_123n, slot: 1n, epoch: 1n };
    const built = questionOf(FIRST_DRAFT, chain, null);
    expect("question" in built && built.question.deadlineAt).toBe(1_800_604_923n + 300n - (1_800_604_923n % 300n));
    expect(draftSentence(FIRST_DRAFT, 1_800_000_000n)).toStartWith("Does SOL rise more than ETH, in %");
  });

  test("a price duel lands in one transaction, its Cake naming the first side as the answer YES backs, either order", async () => {
    for (const [a, b] of [
      ["3", "1"],
      ["1", "3"],
    ] as const) {
      const w = await cakeWorld();
      rpc = startFakeRpc(w);
      const d = draft({ a: [a], b: [b] });
      const built = questionOf(d, (await worldOf(w)).chain, null);
      if (!("question" in built)) throw new Error(`a gap: ${built.gap}`);
      expect(built.question.orderDesc).toBe(a === "1");
      const done = ready(
        await prepareCakeOpening({
          rpc: createSolanaRpc(rpc.url),
          creator: w.creator,
          question: built.question,
          tier: P.Tier.Loaf,
        }),
      );
      w.client.svm.sendTransaction(await signTransactionMessageWithSigners(done.message));
      const campaign = R.decodeCampaign(raw(w, await P.campaignPda(done.id))!);
      const cake = R.viewCake(raw(w, campaign.metricAccount)!);
      const names = draftAnswers(d);
      expect(R.cakeAnswerNames(cake)).toEqual({ yes: names.first, no: names.second });
      rpc.close();
      rpc = null;
    }
  });

  test("pool questions pass cake_create's rules: E0 the next epoch, E1 the last before the end", async () => {
    const { w } = await poolWorld();
    const world = await worldOf(w);
    const read = (q: R.CakeQuestion) => q.subjects.flatMap((s) => (s.pool ? [raw(w, s.pool)] : []));
    const [x, y] = await morePools(w, 2, E);
    const cases: CakeDraft[] = [
      draft({ shape: "rate-duel", a: [POOL_B.at], b: [POOL_A.at] }),
      draft({ shape: "rate-duel", a: [POOL_A.at], b: [POOL_B.at] }),
      draft({ shape: "rate-line", a: [POOL_B.at], line: "0.05" }),
      draft({ shape: "size-duel", a: [x!.at, POOL_A.at], b: [POOL_B.at, y!.at] }),
      draft({ shape: "size-line", a: [POOL_B.at, POOL_A.at], line: "12" }),
    ];
    for (const d of cases) {
      const built = questionOf(d, world.chain, world.pace);
      if (!("question" in built)) throw new Error(`a gap: ${built.gap}`);
      expect([d.shape, built.epochs]).toEqual([d.shape, { e0: E + 1n, e1: E + 3n }]);
      expect([d.shape, cakeRefusal(built.question, world, read(built.question))]).toEqual([d.shape, null]);
    }
    // The earliest end the box shows (coordinator L3): the first grid time that lets E1 be E0 + 2, and not a step less.
    const earliest = earliestPoolEnd(world.chain, world.pace!)!;
    expect(earliest % 300n).toBe(0n);
    expect(epochsFor(earliest, world.chain, world.pace!)).toEqual({ e0: E + 1n, e1: E + 3n });
    expect(epochsFor(earliest - 300n, world.chain, world.pace!)).toEqual({ e0: E + 1n, e1: E + 2n });
    // Too soon for three epoch turns: the box says what the program refuses.
    const soon = questionOf(
      draft({ shape: "rate-duel", a: [POOL_B.at], b: [POOL_A.at], days: "2" }),
      world.chain,
      world.pace,
    );
    if (!("question" in soon)) throw new Error("a gap");
    expect(cakeRefusal(soon.question, world, read(soon.question))).toBe("TooFewEpochTurns");
  });

  test("off the page while bit 19 is off; only the formats the config switched on", async () => {
    const w = await cakeWorld({ formats: 1 << R.Format.Duel });
    const { config } = await worldOf(w);
    expect(cakeBoxOpen(config)).toBe(true);
    const off = {
      ...config,
      switches: { ...config.switches, kindsEnabled: config.switches.kindsEnabled & ~(1 << 19) },
    };
    expect(cakeBoxOpen(off)).toBe(false);
    expect(cakeBoxOpen(null)).toBe(false);
    expect(
      shapesOpen(
        config,
        SHAPES.map((s) => s.shape),
      ),
    ).toEqual(["price-duel", "rate-duel", "size-duel"]);
    expect(now(w.client)).toBeGreaterThan(0n);
  });
});
