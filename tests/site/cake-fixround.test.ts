/**
 * Purpose: the site's kind 19 fixes of Sprint 47's fix round (lane qw), on a Cake built in memory: pool questions said by
 *          epoch, size duels in SOL, the elapsed share and the earlier entry close by epoch (item 7); the one-line rule
 *          says who wins (item 14); the cancel line on a void already certain, a lapsed record window (item 8); the
 *          records panel's headline and missing records (item 9); and a demonstration's creator lead and My entries'
 *          filter (item 10). Needs no binary. Filter: `bun test tests/ -t "kind 19's fix round on the site"`.
 * Version: 0.1.0
 * Sprint:  47 (lane qw, the fix round)
 */
import { beforeAll, describe, expect, test } from "bun:test";

import {
  CakeState,
  Format,
  Origin,
  QUESTION_CONSTANTS,
  ReaderKind,
  SubjectSource,
  VoidReason,
  type Cake,
} from "@brot/sdk/read";
import type { CakeRoute } from "@brot/sdk/schemas";

import { recordsHeadline, recordText } from "../../app/features/cake/records";
import { cancelKeepsReturnedFee } from "../../app/features/cake/cancel";
import { CAKE_COPY, CAKE_VOID, cakeCondition, cakeRule } from "../../app/features/cake/copy";
import { cakeRouteView } from "../../app/features/cake/route";
import * as V from "../../app/features/cake/view";
import type { Row } from "../../app/features/my-entries/model";
import { hiddenDemo } from "../../app/features/my-wins/model";

const site = (path: string) => `${import.meta.dir}/../../app/${path}`;
let render: (component: unknown, props: Record<string, unknown>) => string;
let CreatorNote: unknown;
beforeAll(async () => {
  const react = await import(site("node_modules/react/index.js"));
  const server = await import(site("node_modules/react-dom/server.node.js"));
  render = (component, props) => server.renderToStaticMarkup(react.createElement(component, props));
  CreatorNote = (await import(site("features/campaign-page/creator-note.tsx"))).CreatorNote;
});

const A = "J1toso1uCk3RLmjorhTtrVwY9HJ7X8V9yYac6Y7kGCPn";
const B = "bSo13r4TkiE4KumL71LsHTPpL2euBYLFx6h9HP3piy1";
const subject = (source: number, group: number, account: string) => ({
  source,
  group,
  account,
  feedId: new Array(32).fill(0),
});
/** A pool question's Cake, epochs 10 to 13, opened at 1,000 s with a deadline at 1,300,000 s. */
const pools = (source: number, format = Format.Duel, line = 0n): Cake =>
  ({
    format,
    subjectCount: 2,
    subjects: [subject(source, 0, A), subject(source, format === Format.Duel ? 1 : 0, B)],
    content: { opensAt: 1_000n, deadlineAt: 1_300_000n, epochStart: 10n, epochEnd: 13n, line, orderDesc: false },
    state: CakeState.Open,
    recorded: 0,
    priceGraceSecs: 60,
    reserved: new Uint8Array(107),
    voidReason: VoidReason.None,
    winners: 0,
    infoAt: 0n,
  }) as unknown as Cake;

describe("kind 19's fix round on the site", () => {
  test("pool questions by epoch: the sentence, the rules, the period, the elapsed share, the earlier close", () => {
    const rate = pools(SubjectSource.StakePoolYield);
    const size = pools(SubjectSource.StakePoolSize);
    const [a, b] = ["J1to…GCPn", "bSo1…piy1"];
    expect(V.cakeSentence(rate)).toBe(
      `Does ${a}'s SOL per token rise more than ${b}'s, in %, from epoch 10 to epoch 13`,
    );
    expect(V.cakeSentence(size)).toBe(`Does ${a} gain more SOL than ${b} from epoch 10 to epoch 13`);
    const over = pools(SubjectSource.StakePoolYield, Format.OverUnder, 125n);
    expect(V.cakeSentence(over)).toBe(`${a} + ${b}'s SOL per token, from epoch 10 to epoch 13: Above or Below +1.25%`);
    const terms = (cake: Cake) => V.cakeTermsOf({ kind: ReaderKind.CakeAnswer }, cake);
    expect(cakeCondition(terms(size))).toBe(
      `${a} if it gains more SOL than ${b}, from epoch 10 to epoch 13; ${b} otherwise, a tie included`,
    );
    expect(cakeCondition(terms(over))).toBe(
      "Above if the SOL per token changes by +1.25% or more, from epoch 10 to epoch 13; Below if less",
    );
    expect(cakeRule(terms(rate))).toContain("The start is each value read in epoch 10 and the end in epoch 13");
    expect(cakeRule(terms(size))).not.toContain("%");
    expect(CAKE_COPY.periodEpochs({ from: 10n, to: 13n })).toBe("From epoch 10 to epoch 13");
    expect([9n, 10n, 11n, 13n, 20n].map((e) => V.elapsedPercent(rate, 500_000n, e))).toEqual([0, 0, 33, 100, 100]);
    expect([V.poolCloseEpoch(rate), V.poolCloseEpoch(size)]).toEqual([12n, 13n]);
    expect(CAKE_COPY.closedEpoch(12n)).toBe("Epoch 12 has started, so entries are closed.");
    expect(CAKE_COPY.recordedAt({ from: 10n, to: 13n })).toBe("Recorded in its Cake in epoch 10 and in epoch 13.");
    // The manipulable sentence follows the flag the program sets on the Cake (section 3.2), whatever its source.
    const flagged = { ...rate, flags: QUESTION_CONSTANTS.CAKE_FLAG_MANIPULABLE } as Cake;
    expect([V.cakeFlags(flagged).manipulable, V.cakeFlags({ ...rate, flags: 0 } as Cake).manipulable]).toEqual([
      true,
      false,
    ]);
  });

  test("the cancel line foresees a lapsed record window, as cake_resolve would void it", () => {
    const campaign = { kind: ReaderKind.CakeAnswer, reserved: Uint8Array.from([1, ...new Array(258).fill(0)]) };
    const price = {
      ...pools(SubjectSource.PythPrice),
      content: { ...pools(SubjectSource.PythPrice).content, epochEnd: 0n },
    };
    expect(cancelKeepsReturnedFee(campaign, price as Cake, { unixTimestamp: 1_060n, epoch: 1n })).toBe(false);
    expect(cancelKeepsReturnedFee(campaign, price as Cake, { unixTimestamp: 1_061n, epoch: 1n })).toBe(true);
    expect(
      cancelKeepsReturnedFee(campaign, pools(SubjectSource.StakePoolYield), { unixTimestamp: 0n, epoch: 11n }),
    ).toBe(true);
    expect(CAKE_VOID[VoidReason.MissedWindow]).toBe(
      "A value this question needed was not recorded, or the question was not resolved, in time.",
    );
  });

  test("D54-13: the cancel line is for a campaign that holds an opening fee; a house campaign holds none", () => {
    const reserved = Uint8Array.from([1, ...new Array(258).fill(0)]);
    const fell = {
      ...pools(SubjectSource.StakePoolYield),
      state: CakeState.Void,
      voidReason: VoidReason.UnreadableAccount,
    };
    const silent = { ...fell, voidReason: VoidReason.MissedWindow };
    const house = { kind: ReaderKind.CakeAnswer, reserved, origin: Origin.House, openingFeeLamports: 0n };
    const wallet = { kind: ReaderKind.CakeAnswer, reserved, origin: Origin.Paid, openingFeeLamports: 500_000_000n };
    // The house's fallen counter is a house failure now, but there is no fee to return: no line (it was one).
    expect(cancelKeepsReturnedFee(house, fell as Cake)).toBe(false);
    expect(cancelKeepsReturnedFee(house, silent as Cake)).toBe(false);
    // A wallet's campaign keeps its line on a house failure, and has none on an outside cause.
    expect(cancelKeepsReturnedFee(wallet, silent as Cake)).toBe(true);
    expect(cancelKeepsReturnedFee(wallet, fell as Cake)).toBe(false);
    // Without the fee known, the class alone decides, as before.
    expect(cancelKeepsReturnedFee({ ...house, openingFeeLamports: undefined }, fell as Cake)).toBe(true);
  });

  test("the records panel: Final only once the campaign is final, a void in words, a missing record by the route", () => {
    const route = (over: Partial<CakeRoute>): CakeRoute =>
      ({
        ...{ subjects: [], complete: true, flags: { house_demo: false, manipulable: false, ledger: false } },
        result: { state: "Resolved", winners: [0], void_reason: null, resolved_at: "1", resolved_slot: "1" },
        ...over,
      }) as unknown as CakeRoute;
    const names = { yes: "SOL", no: "ETH" };
    expect(recordsHeadline(cakeRouteView(route({})), names, false)).toBe("The Cake's answer: SOL");
    expect(recordsHeadline(cakeRouteView(route({})), names, true)).toBe("Final: SOL.");
    const voided = route({
      result: { state: "Void", winners: [], void_reason: "StaleFeed", resolved_at: "1", resolved_slot: "1" },
    });
    const said = recordsHeadline(cakeRouteView(voided), names, true);
    expect(said).toBe(
      `Voided. ${CAKE_VOID[VoidReason.StaleFeed]} The values below are what was recorded, not a result.`,
    );
    expect(said).not.toContain("StaleFeed");
    expect([recordText("PythPrice", null, true), recordText("PythPrice", null, false)]).toEqual([
      "not indexed yet",
      "not recorded",
    ]);
  });

  test("a demonstration: no creator lead; a row of no known kind waits for the Cake route", () => {
    const note = (demo: boolean) => render(CreatorNote, { kind: "cake", entry: null, money: "SOL", demo });
    expect(note(false)).toContain(CAKE_COPY.creator);
    expect(note(true)).toBe("");
    const row = (sentence: Row["sentence"]) => ({ campaign: "c", sentence });
    const flags = new Map<string, boolean>([["c", true]]);
    expect(hiddenDemo(row(null), new Map())).toBe(true);
    expect(hiddenDemo(row(null), new Map([["c", false]]))).toBe(false);
    expect(hiddenDemo(row({ kind: "PriceTouch" } as Row["sentence"]), flags)).toBe(false);
    expect(hiddenDemo(row({ kind: "CakeAnswer" } as Row["sentence"]), flags)).toBe(true);
  });
});
