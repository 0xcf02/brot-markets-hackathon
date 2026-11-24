/**
 * Purpose: the standby's second read of kind 19 through the SDK's `recheck` arm (Sprint 48, lane qs; Sprint 47's
 *          coordinator M6): the arm's definite answers become the keeper's: the Cake agreeing is a match, disagreeing a
 *          mismatch that goes to the queue and alerts; a signer's void (the arm's only `null`) is final, so it is never
 *          read again every pass nor queued as `second_read_unchecked` in the window's last hour; a campaign not
 *          resolved yet (the SDK throws) is tried again, and queued once in the last hour. The arm itself on the
 *          binary's bytes: tests/cake-stage1.test.ts.
 * Version: 0.1.0
 * Sprint:  48 (lane qs)
 */
import { describe, expect, test } from "bun:test";
import { Outcome, ReaderKind, type Recheck } from "@brot/sdk/read";

import type { OpenCampaign } from "../src/campaigns";
import { checkCampaign } from "../src/second-check";
import { secondReadPass } from "../src/second-read-pass";
import { KEY } from "./kit/accounts";

const D = 1_800_000_000n;
const rpcB = {} as never;
const arm = (over: Partial<Recheck>): Recheck =>
  ({
    ...{ campaign: KEY(1), kind: ReaderKind.CakeAnswer, outcome: Outcome.Yes, account: KEY(2), field: "winners" },
    ...{ recorded: 1n, reread: 1n, matches: true, consistent: true, note: "the Cake's winning answers" },
    ...over,
  }) as Recheck;

/** One pass over one kind 19 campaign in review, its window ending a minute after the pass. */
async function pass(recheck: () => Promise<Recheck>) {
  const [alerts, written] = [[] as string[], [] as string[]];
  const memory = { done: new Set<string>(), unchecked: new Set<string>() };
  const inReview = { address: KEY(1), campaign: { kind: ReaderKind.CakeAnswer, reviewEndsAt: D + 60n } };
  const tally = await secondReadPass({
    listInReview: async () => [inReview as unknown as OpenCampaign],
    ...{ rpcB, recheck, answeredBy: "rpc-b.test", sameProvider: false, queuePath: "/dev/null", memory },
    alerter: { alert: (kind) => (alerts.push(kind), true) },
    write: async (_, line) => void written.push(line),
    now: () => Number(D) * 1_000,
    log: () => {},
  });
  return { tally, alerts, written, memory };
}

describe("the standby's second read of kind 19, through the SDK's arm", () => {
  test("the Cake agreeing is a match; disagreeing, a mismatch queued and alerted", async () => {
    expect(await checkCampaign(ReaderKind.CakeAnswer, KEY(1), { rpcB, recheck: async () => arm({}) })).toMatchObject({
      match: true,
    });
    const agree = await pass(async () => arm({}));
    expect([agree.tally, agree.alerts, [...agree.memory.done]]).toEqual([
      { checked: 1, mismatches: 0, unchecked: 0 },
      [],
      [KEY(1)],
    ]);
    const differ = await pass(async () => arm({ reread: 2n, matches: false, consistent: false }));
    expect([differ.tally.mismatches, differ.alerts, differ.written.length]).toEqual([1, ["second_read_mismatch"], 1]);
  });

  test("a signer's void is final: never re-read, never queued as unchecked in the window's last hour", async () => {
    const signer = arm({ outcome: Outcome.Void, reread: null, matches: null, consistent: null, note: "by a signer" });
    expect(await checkCampaign(ReaderKind.CakeAnswer, KEY(1), { rpcB, recheck: async () => signer })).toMatchObject({
      match: null,
      final: true,
    });
    const r = await pass(async () => signer);
    expect([r.tally, r.alerts, r.written, [...r.memory.done]]).toEqual([
      { checked: 0, mismatches: 0, unchecked: 0 },
      [],
      [],
      [KEY(1)],
    ]);
  });

  test("not resolved yet (the SDK throws): tried again, and queued once in the window's last hour", async () => {
    const r = await pass(async () => {
      throw new Error("the campaign is not resolved yet");
    });
    expect([r.tally.unchecked, r.alerts, [...r.memory.done]]).toEqual([1, ["second_read_unchecked"], []]);
  });
});
