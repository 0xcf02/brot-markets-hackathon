/**
 * Purpose: the standby's second read of kind 19 through the SDK's `recheck` arm (Sprint 48, lane qs, and its fix round:
 *          red team M1 and L1, diff audit L1, coordinator L7; Sprint 47's coordinator M6). The Cake agreeing is a match,
 *          disagreeing a mismatch queued and alerted. A void the Cake does not give is final only once RPC B shows the
 *          campaign has left review (a signer acted after RPC A's listing); still in review (only `resolve_campaign`,
 *          copying the Cake, puts it there) it is a mismatch: the red team's `Void(ExponentChanged)` with no Cake read,
 *          whether the arm answers `null` (today) or `false` (lane qw's narrowing). A YES or NO whose Cake does not read
 *          as decided is "not checked": tried again, queued once in the window's last hour, as is a campaign not
 *          resolved yet. The arm on the binary's bytes: tests/cake-stage1.test.ts.
 * Version: 0.2.0 (Sprint 48's fix round: the void's status through RPC B, an unread Cake not checked; 0.1.0)
 * Sprint:  48 (lane qs)
 */
import { describe, expect, test } from "bun:test";
import {
  ACCOUNT_TAG,
  LAYOUT_VERSION,
  Outcome,
  PROGRAM_ID,
  ReaderKind,
  Status,
  VoidReason,
  type Recheck,
} from "@brot/sdk/read";

import { getCampaignEncoder } from "../../../packages/sdk/src/idl/generated/accounts";
import { recheckCake } from "../../../packages/sdk/src/read/recheck-cake";
import type { OpenCampaign } from "../src/campaigns";
import { checkCampaign } from "../src/second-check";
import { secondReadPass } from "../src/second-read-pass";
import { campaignWith, KEY } from "./kit/accounts";

const D = 1_800_000_000n;
const base = { campaign: KEY(1), kind: ReaderKind.CakeAnswer, asOf: {} };
const said = (outcome: Outcome, voidReason = VoidReason.None, observedValue = 0n) => ({
  ...{ outcome, voidReason, observedValue, publishTime: 0n },
});
/** The SDK arm's own answer for a campaign that recorded `c` and a Cake that does not read through RPC B. */
const noCake = (c: ReturnType<typeof said>) =>
  recheckCake(c, { ...base, outcome: c.outcome, recorded: c.observedValue }, KEY(2), null) as unknown as Recheck;
const arm = (over: Partial<Recheck>): Recheck =>
  ({
    ...{ ...base, outcome: Outcome.Yes, account: KEY(2), field: "winners", recorded: 1n, reread: 1n },
    ...{ matches: true, consistent: true, note: "the Cake's winning answers" },
    ...over,
  }) as Recheck;

/** RPC B answering the campaign with `status` (and nothing else). */
function rpcB(status: Status | null) {
  const bytes = getCampaignEncoder().encode({
    ...campaignWith({ kind: ReaderKind.CakeAnswer, status: status ?? Status.InReview, outcome: Outcome.Void }),
    ...{ tag: ACCOUNT_TAG.campaign, version: LAYOUT_VERSION.campaign },
  });
  const value = status === null ? null : { owner: PROGRAM_ID, data: [Buffer.from(bytes).toString("base64"), "base64"] };
  return { getAccountInfo: () => ({ send: async () => ({ value }) }) } as never;
}

/** One pass over one kind 19 campaign RPC A listed in review, its window ending a minute after the pass. */
async function pass(recheck: () => Promise<Recheck>, status: Status | null = Status.InReview) {
  const [alerts, written] = [[] as string[], [] as string[]];
  const memory = { done: new Set<string>(), unchecked: new Set<string>() };
  const listed = campaignWith({ kind: ReaderKind.CakeAnswer, status: Status.InReview, reviewEndsAt: D + 60n });
  const tally = await secondReadPass({
    listInReview: async () => [{ address: KEY(1), campaign: listed } as OpenCampaign],
    ...{ rpcB: rpcB(status), recheck, answeredBy: "rpc-b.test", sameProvider: false, queuePath: "/dev/null", memory },
    alerter: { alert: (kind) => (alerts.push(kind), true) },
    write: async (_, line) => void written.push(line),
    now: () => Number(D) * 1_000,
    log: () => {},
  });
  return { tally, alerts, written: written.length, done: [...memory.done] };
}

const check = (r: Recheck, status: Status | null = Status.InReview) =>
  checkCampaign(ReaderKind.CakeAnswer, KEY(1), { rpcB: rpcB(status), recheck: async () => r });

describe("the standby's second read of kind 19, through the SDK's arm", () => {
  test("the Cake agreeing is a match; disagreeing, a mismatch queued and alerted", async () => {
    expect(await check(arm({}))).toMatchObject({ match: true });
    const agree = await pass(async () => arm({}));
    expect([agree.tally, agree.alerts, agree.done]).toEqual([
      { checked: 1, mismatches: 0, unchecked: 0 },
      [],
      [KEY(1)],
    ]);
    const differ = await pass(async () => arm({ reread: 2n, matches: false, consistent: false }));
    expect([differ.tally.mismatches, differ.alerts, differ.written]).toEqual([1, ["second_read_mismatch"], 1]);
  });

  test("a recorded Void(ExponentChanged) with no Cake read, still in review: a mismatch, the arm null or false", async () => {
    // The SDK's arm answers false here since its narrowing (a finding only the Cake records); null was its answer before.
    const today = noCake(said(Outcome.Void, VoidReason.ExponentChanged));
    expect(today.consistent).toBe(false);
    const before = { ...today, consistent: null } as Recheck;
    for (const r of [today, before]) {
      expect(await check(r)).toMatchObject({ match: false });
      const run = await pass(async () => r);
      expect([run.tally.mismatches, run.alerts, run.done]).toEqual([1, ["second_read_mismatch"], [KEY(1)]]);
    }
  });

  test("a team's void once RPC B shows the campaign left review is final; still in review, a mismatch", async () => {
    const team = arm({ outcome: Outcome.Void, recorded: 0n, reread: 1n, matches: null, consistent: null });
    expect(await check(team, Status.Settling)).toMatchObject({ match: null, final: true });
    const left = await pass(async () => team, Status.Settling);
    expect([left.tally, left.alerts, left.written, left.done]).toEqual([
      { checked: 0, mismatches: 0, unchecked: 0 },
      [],
      0,
      [KEY(1)],
    ]);
    expect(await check(team, Status.InReview)).toMatchObject({ match: false });
    expect(await check(team, null)).toMatchObject({ match: null, final: false });
    expect(await check(arm({ consistent: null, matches: null }))).toMatchObject({ match: null, final: false });
  });

  test("a YES whose Cake does not read through RPC B is not checked: tried again, queued once in the last hour", async () => {
    const yes = noCake(said(Outcome.Yes, VoidReason.None, 1n));
    expect([yes.consistent, yes.reread]).toEqual([false, null]);
    expect(await check(yes)).toMatchObject({ match: null, final: false });
    const run = await pass(async () => yes);
    expect([run.tally.unchecked, run.alerts, run.done]).toEqual([1, ["second_read_unchecked"], []]);
  });

  test("not resolved yet (the SDK throws): tried again, and queued once in the window's last hour", async () => {
    const r = await pass(async () => {
      throw new Error("the campaign is not resolved yet");
    });
    expect([r.tally.unchecked, r.alerts, r.done]).toEqual([1, ["second_read_unchecked"], []]);
  });
});
