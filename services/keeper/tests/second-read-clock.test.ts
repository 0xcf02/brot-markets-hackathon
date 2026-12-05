/**
 * Purpose: the second read ends for kinds 9 and 10 (Sprint 46's fix round; coordinator M-1, red team M3): kind 10 is
 *          final with nothing compared, as kind 4 is; kind 9 on a slot target re-derives the verdict from its own
 *          `CampaignResolved` (the Clock's slot and time at the read, through RPC B) by the program's placement rule,
 *          a final match or mismatch, a tie's refund included; an epoch target is final with nothing compared; and
 *          the pass leaves no `second_read_unchecked` entry for either, however close the window's end. Fake RPC B.
 * Version: 0.1.0
 * Sprint:  46 (lane qs, the fix round)
 */
import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { getBase64Decoder, type Address } from "@solana/kit";
import { getCampaignDecoder, Outcome, PROGRAM_ID, ReaderKind, VoidReason, type SolanaRpc } from "@brot/sdk/read";

import { getCampaignEncoder } from "../../../packages/sdk/src/idl/generated/accounts";
import { createAlerter } from "../src/alert";
import type { OpenCampaign } from "../src/campaigns";
import { CLOCK_SYSVAR, EPOCH_SCHEDULE_SYSVAR } from "../src/clock-rules";
import { checkCampaign } from "../src/second-check";
import { secondReadPass } from "../src/second-read-pass";
import { AT, knownEvent, landedTx, resolvedData, SIGNATURE } from "./kit/events";

const C = AT(2);
const N = 524_000_000n;
const D = 1_800_000_000n;
const capture = JSON.parse(readFileSync("tests/fixtures/campaigns-v5.json", "utf8")) as {
  campaigns: { address: string }[];
};
const base = getCampaignDecoder().decode(
  new Uint8Array(readFileSync(`tests/fixtures/campaigns-v5-${capture.campaigns[0]!.address}.bin`)),
);

/** A kind 9 campaign at `C`, recorded as `recorded`, and the `CampaignResolved` RPC B returns for it. */
function rpcB(recorded: Record<string, unknown>, event: Record<string, unknown>, metric = CLOCK_SYSVAR) {
  const account = getCampaignEncoder().encode({
    ...base,
    ...{ kind: ReaderKind.ClockAtLeast, metricAccount: metric, target: N, deadlineAt: D },
    ...recorded,
  } as never);
  const send = <T>(value: T) => ({ send: async () => value });
  const tx = landedTx("r", [
    knownEvent("CampaignResolved", resolvedData(C, { kind: ReaderKind.ClockAtLeast, ...event })),
  ]);
  return {
    getAccountInfo: () =>
      send({ value: { owner: PROGRAM_ID, data: [getBase64Decoder().decode(new Uint8Array(account)), "base64"] } }),
    getSignaturesForAddress: (_: string, config: { before?: string }) =>
      send(config.before ? [] : [{ signature: SIGNATURE("r"), err: null, slot: 100n }]),
    getTransaction: () => send(tx),
  } as unknown as SolanaRpc;
}

const check = (kind: ReaderKind, rpc: SolanaRpc) =>
  checkCampaign(kind, C as Address, { rpcB: rpc, recheck: async () => ({}) as never });
const yes = { outcome: Outcome.Yes, voidReason: VoidReason.None };

describe("kind 9 on a slot target: the verdict re-derived from its own CampaignResolved", () => {
  test("a YES read at a slot past N before the deadline matches", async () => {
    const r = await check(ReaderKind.ClockAtLeast, rpcB(yes, { ...yes, outcome: 1, slot: N + 2n, resolvedAt: D - 5n }));
    expect(r.match).toBe(true);
  });

  test("a recorded NO whose read shows N reached before the deadline is a mismatch", async () => {
    const no = { outcome: Outcome.No, voidReason: VoidReason.None };
    const r = await check(ReaderKind.ClockAtLeast, rpcB(no, { outcome: 2, slot: N + 2n, resolvedAt: D - 5n }));
    expect([r.match, r.detail]).toEqual([false, expect.stringContaining("recorded No")]);
  });

  test("a tie (read 1 s past the deadline, 3 slots past N) is the refund the program records", async () => {
    const tie = { outcome: Outcome.Void, voidReason: VoidReason.MissedWindow };
    const event = { outcome: 3, voidReason: VoidReason.MissedWindow, slot: N + 3n, resolvedAt: D + 1n };
    expect((await check(ReaderKind.ClockAtLeast, rpcB(tie, event))).match).toBe(true);
  });
});

describe("final with nothing compared", () => {
  test("kind 9 on an epoch target, and kind 10", async () => {
    const epoch = await check(ReaderKind.ClockAtLeast, rpcB(yes, { outcome: 1 }, EPOCH_SCHEDULE_SYSVAR));
    expect(epoch).toMatchObject({ match: null, final: true });
    expect(await check(ReaderKind.StakeShareAtLeast, rpcB(yes, { outcome: 1 }))).toMatchObject({
      ...{ match: null, final: true },
    });
  });

  test("the pass leaves no second_read_unchecked entry for them, in the window's last hour", async () => {
    const lines: string[] = [];
    const written: string[] = [];
    const inReview = (kind: ReaderKind, at: string) =>
      ({ address: at, campaign: { kind, reviewEndsAt: D + 60n } }) as unknown as OpenCampaign;
    const memory = { done: new Set<string>(), unchecked: new Set<string>() };
    const tally = await secondReadPass({
      listInReview: async () => [inReview(ReaderKind.StakeShareAtLeast, C)],
      rpcB: rpcB(yes, { outcome: 1 }),
      recheck: async () => ({}) as never,
      ...{ answeredBy: "rpc-b.test", sameProvider: false, queuePath: "/dev/null", memory },
      alerter: createAlerter({ now: () => 0, emit: (line) => lines.push(line) }),
      write: async (_, line) => void written.push(line),
      now: () => Number(D) * 1_000,
      log: () => {},
    });
    expect([tally.unchecked, written, lines, [...memory.done]]).toEqual([0, [], [], [C]]);
  });
});
