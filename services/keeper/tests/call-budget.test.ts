/**
 * Purpose: the keeper's day in RPC calls (Sprint 53's fix round, decision D27; call-budget.ts), on fakes: the budget counts at the transport (every
 *          method, answered or not), rolls at the UTC midnight, is `spent` when the idle remainder of the day no longer fits, is a setting refused
 *          outside 1,000 to 1,000,000; what it holds (a guess pot's passes) and what it never holds (a confirmed pot, the last count, an open pot's
 *          records: it only stops holding the cycle hot), and the bound on a transaction that does not land (send.ts: 3 calls a send, 12 sends).
 *          The walked days are day-walk-sends.test.ts.
 * Version: 0.1.0
 * Sprint:  53 (lane qs: the fix round)
 */
import { describe, expect, test } from "bun:test";
import { generateKeyPairSigner } from "@solana/kit";
import { CakeState, Format, Status, withCallCount } from "@brot/sdk/read";

import { createCakeMemory } from "../src/cake-memory";
import { createCallBudget, dailyCallsFromEnv, DEFAULT_DAILY_CALLS, setCallBudget } from "../src/call-budget";
import { atBound, heldByCalls, nextDay } from "../src/guess-budget";
import { GUESS_CONFIRMED, GUESS_FAILED, GUESS_RUNNING, ROUND_STEPS } from "../src/guess-plan";
import type { PotAt } from "../src/pot-chain";
import { potTurn } from "../src/pot-pace";
import { potWaiting } from "../src/pot-waiting";
import { MAX_SENDS, messageWith, signAndSend } from "../src/send";

const DAY_MS = 86_400_000;
const T0 = 20_000 * DAY_MS; // a UTC midnight
const FINAL = BigInt(T0 / 1_000);

describe("the day's budget counts at the transport and rolls at midnight", () => {
  test("every method of every request is counted, answered or not; the day's count starts again at the UTC midnight", async () => {
    let now = T0 + 1_000;
    const budget = createCallBudget({ limit: 5_000, nowMs: () => now });
    const transport = withCallCount((async () => {
      throw new Error("the node did not answer");
    }) as never, budget);
    for (const method of ["getMultipleAccounts", "sendTransaction", "getSignatureStatuses"])
      await Promise.resolve(transport({ payload: { jsonrpc: "2.0", id: 1, method, params: [] } } as never)).catch(() => {});
    await Promise.resolve(transport({ payload: [{ method: "a" }, { method: "b" }] } as never)).catch(() => {}); // a batch is two calls
    expect(budget.used()).toBe(5);
    now = T0 + DAY_MS + 5;
    expect(budget.used()).toBe(0);
    expect(budget.resumeAtMs(now)).toBe(T0 + 2 * DAY_MS);
  });

  test("spent: the calls so far plus what the rest of an idle day costs reach the limit", () => {
    let now = T0;
    const budget = createCallBudget({ limit: 1_000, nowMs: () => now, idle: 400 });
    for (let i = 0; i < 599; i++) budget.count("getMultipleAccounts");
    expect(budget.spent()).toBe(false); // 599 + 400 < 1,000
    budget.count("getMultipleAccounts");
    expect(budget.spent()).toBe(true); // 600 + 400
    now = T0 + DAY_MS / 2; // half the day is gone: the reserve is 200
    expect(createCallBudget({ limit: 1_000, nowMs: () => now, idle: 400 }).spent()).toBe(false);
    for (let i = 0; i < 200; i++) budget.count("getMultipleAccounts");
    expect(budget.spent()).toBe(true);
  });

  test("KEEPER_DAILY_CALLS: 12,000 by default, a whole number from 1,000 to 1,000,000, anything else refused", () => {
    expect(dailyCallsFromEnv({})).toBe(DEFAULT_DAILY_CALLS);
    expect(dailyCallsFromEnv({ KEEPER_DAILY_CALLS: " 9000 " })).toBe(9_000);
    for (const bad of ["999", "1000001", "12.5", "lots", "-5"])
      expect(() => dailyCallsFromEnv({ KEEPER_DAILY_CALLS: bad })).toThrow(/KEEPER_DAILY_CALLS=.* is refused/);
  });
});

const POT = "SysvarC1ock11111111111111111111111111111111";
const CAKE = "SysvarRent111111111111111111111111111111111";
function guessPot(o: { state?: number; left?: number; entries?: number } = {}): PotAt {
  const entries = o.entries ?? 100;
  return {
    address: POT,
    cakeAt: CAKE,
    cake: { format: Format.Guess, state: CakeState.Resolved, content: { guessMin: 10_000n, guessMax: 20_000n, guessStep: 100n } },
    pot: {
      ...{ status: Status.InReview, voidReason: 0, finalAt: FINAL, entriesCloseAt: 1n, reviewEndsAt: FINAL, resolvedAt: FINAL - 43_200n },
      ...{ entryCount: entries, joinCount: entries, joinsTallied: 0, guessState: o.state ?? GUESS_RUNNING },
      ...{ guess: { pass: 1, entriesPassed: entries - (o.left ?? entries) } },
      ...{ contestState: 0, contestStageEndsAt: 0n, contestStage2Secs: 0, settleMode: 0, entriesSettled: 0, feeCollected: 0 },
      ...{ prizeSettled: 0, creatorShareSettled: 0, shareReserved: 0, prizesSettled: 0 },
    },
  } as unknown as PotAt;
}
const chainAt = (t: bigint) => ({ unixTimestamp: t, slot: 9n, epoch: 1n }) as never;

describe("what a spent budget holds, and what it never holds", () => {
  const spentMemory = () => {
    const memory = createCakeMemory();
    const budget = createCallBudget({ limit: 1_000, nowMs: () => T0, idle: 400 });
    for (let i = 0; i < 700; i++) budget.count("getMultipleAccounts");
    setCallBudget(memory, budget);
    return memory;
  };
  test("a guess pot in its passes waits for the next UTC midnight, the FIRST pass included", () => {
    const memory = spentMemory();
    const now = FINAL + 10n;
    expect(heldByCalls(memory, guessPot(), chainAt(now))).toBe(true);
    expect(atBound(memory, guessPot(), chainAt(now))).toBe(true);
    expect(potWaiting({ memory, price: {} as never }, () => T0)(guessPot(), chainAt(now))).toBe(nextDay(now));
    expect(atBound(createCakeMemory(), guessPot(), chainAt(now))).toBe(false); // no budget set: nothing held
  });

  test("never a confirmed pot, never the last count (at most one round of entries left), never the backstop's refund", () => {
    const memory = spentMemory();
    const now = FINAL + 10n;
    expect(heldByCalls(memory, guessPot({ state: GUESS_CONFIRMED }), chainAt(now))).toBe(false);
    expect(heldByCalls(memory, guessPot({ left: ROUND_STEPS }), chainAt(now))).toBe(false); // 24 entries left: the count `pot_finalize` rides
    expect(heldByCalls(memory, guessPot({ left: ROUND_STEPS + 1 }), chainAt(now))).toBe(true);
    expect(heldByCalls(memory, guessPot({ state: GUESS_FAILED, entries: ROUND_STEPS }), chainAt(now))).toBe(false); // a small pot's next pass is its last count
    expect(atBound(memory, guessPot(), chainAt(FINAL + 2_592_000n - 3_600n))).toBe(false); // the last day before the backstop: its counts are never held
    expect(heldByCalls(memory, { ...guessPot(), pot: { ...guessPot().pot, status: Status.Settling } }, chainAt(now))).toBe(false); // the payments are never held
  });

  test("an open pot is not held but stops holding the cycle at 15 s: its records and resolution are still tried at the idle cadence", () => {
    const at = {
      address: POT,
      cakeAt: CAKE,
      pot: { status: Status.Open, voidReason: 0, finalAt: 0n, entriesCloseAt: 0n, reviewEndsAt: 0n },
      cake: {
        state: CakeState.Open,
        format: Format.Guess,
        subjectCount: 1,
        subjects: [{ source: 0, field: 0, feedId: new Uint8Array(32) }],
        recorded: 0,
        records: [],
        content: { opensAt: FINAL - 100n, deadlineAt: FINAL, epochStart: 0n, epochEnd: 0n },
        priceGraceSecs: 86_400,
        reserved: new Uint8Array(107),
        bookClosesAt: 0n,
        infoAt: 0n,
      },
    } as unknown as PotAt;
    const due = chainAt(FINAL + 30n);
    expect(potTurn(at, due).hot).toBe(true); // a record is due: hot
    expect(potTurn(at, due, undefined, true)).toMatchObject({ hot: false, work: false, rereadMs: 60_000 }); // the budget is spent: polled
  });
});

describe("a transaction that does not land costs 3 calls a send and 12 sends, not a blockhash's whole life", () => {
  test("never confirmed: send, status and block height 12 times, then it fails; the next cycle builds anew", async () => {
    const calls: string[] = [];
    const answer = (method: string, value: unknown) => () => {
      calls.push(method);
      return { send: async () => value };
    };
    const rpc = {
      sendTransaction: answer("sendTransaction", "sig"),
      getSignatureStatuses: answer("getSignatureStatuses", { value: [null] }),
      getBlockHeight: answer("getBlockHeight", 1n),
    };
    const payer = await generateKeyPairSigner();
    const message = messageWith(payer, [], { blockhash: "11111111111111111111111111111111" as never, lastValidBlockHeight: 1_000_000n });
    const landed = await signAndSend(rpc as never, message, { rebroadcastMs: 0, maxWaitMs: 60_000 });
    expect(landed.ok).toBe(false);
    expect(calls.length).toBe(3 * MAX_SENDS); // 36, where a 90 s wait at 400 ms a block was 97
    expect(calls.filter((c) => c === "sendTransaction").length).toBe(12);
    expect(!landed.ok && landed.error).toContain("12 sends");
  });
});
