/**
 * Purpose: the void words this sprint changed, rendered with the site's React on the server from the account the page's
 *          own loader reads (Sprint 46's fix round): the house-failure refund line names no cause on every such void,
 *          today's campaigns included [FD 2026-11-24]; the team's house-failure void and a quiet pool without a cause,
 *          the fee still back; `ExponentChanged`'s confirmed sentence and its refund lines; kinds
 *          9 and 10's own `MissedWindow` line and kind 9's NO met late, on the live page and the closed one, with no
 *          cause named, while kinds 0 to 8 keep theirs. Filter: `bun test tests/ -t "the void words"`.
 * Version: 0.1.0
 * Sprint:  46 (lane qw's fix round; coordinator L1 and L2, red team L2 and L3, diff audit I-4)
 *
 * The components are imported by a computed path, as tests/site/states-render.test.ts does.
 */
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { address, createSolanaRpc } from "@solana/kit";

import { Outcome, ReaderKind, VoidReason } from "@brot/sdk/read";

import {
  CLOCK_MET_LATE,
  QUESTION_MISSED,
  questionConditions,
  questionRules,
} from "../../app/features/campaign-page/copy-clock-stake";
import { EXPONENT_CHANGED } from "../../app/features/campaign-page/copy-questions";
import { STATES, VOID_REASON } from "../../app/features/campaign-page/copy-states";
import { voidWhy } from "../../app/features/campaign-page/closed-view";
import { loadCampaignPage } from "../../app/features/campaign-page/load";
import { proofOf } from "../../app/features/campaign-page/proof";
import { openingWorld, type OpeningWorld } from "../brot/opening";
import { startFakeChain, type FakeChain } from "./fake-chain";
import { injectState, type StateName } from "./state-world";

const site = (path: string) => `${import.meta.dir}/../../app/${path}`;
let render: (component: unknown, props: Record<string, unknown>) => string;
let StatePanel: unknown;
let w: OpeningWorld;
let chain: FakeChain;
const CLOCK = address("SysvarC1ock11111111111111111111111111111111");

beforeAll(async () => {
  const react = await import(site("node_modules/react/index.js"));
  const server = await import(site("node_modules/react-dom/server.node.js"));
  render = (component, props) => server.renderToStaticMarkup(react.createElement(component, props));
  StatePanel = (await import(site("features/campaign-page/state-panel.tsx"))).StatePanel;
  w = await openingWorld();
  chain = startFakeChain(w);
});
afterAll(() => chain.close());

const text = (html: string) =>
  html
    .replace(/<[^>]+>/g, "")
    .replace(/&#x27;/g, "'")
    .replace(/&quot;/g, '"');

/** The state card of a campaign in state `name`, with `extra` stored fields, as the page draws it. */
async function card(name: StateName, extra: Record<string, unknown> = {}) {
  const { id } = await injectState(w, name, extra);
  const data = await loadCampaignPage(createSolanaRpc(chain.url), id, null);
  if (!data) throw new Error("no page");
  const proof = proofOf(data.campaign, data.metric, data.chain);
  return text(render(StatePanel, { data, proof, entriesTaken: true, note: null }));
}

const clock = { kind: ReaderKind.ClockAtLeast, metric_account: CLOCK, target: 9n, feed_id: new Uint8Array(32) };
const share = { kind: ReaderKind.StakeShareAtLeast, target: 300n, epoch: 1_214n, feed_id: new Uint8Array(32) };

describe("the void words", () => {
  test("the house-failure refund line names no cause, on today's campaigns too [FD 2026-11-24]", async () => {
    expect(STATES.feeRefunded).toBe("The opening fee goes back too.");
    const house = await card("void-empty");
    expect(house).toContain(STATES.feeRefunded);
    expect(house).not.toContain("because the cause was Brot");
    expect(STATES.feeKept).toBe("Brot keeps the opening fee, because the cause was outside Brot.");
  });

  test("the team's house-failure void and a quiet pool name no cause; the fee still goes back", async () => {
    // [FD 2026-11-24, wording by the orchestrator] The money rule is unchanged: both are house failures.
    expect(VOID_REASON[VoidReason.TeamHouseFailure]).toBe("The team recorded this void in review.");
    expect(VOID_REASON[VoidReason.PoolTooQuiet]).toBe(
      "The pool went longer than the campaign allows without a swap during the measured window, so its average could not be measured.",
    );
    for (const reason of [VoidReason.TeamHouseFailure, VoidReason.PoolTooQuiet]) {
      const shown = await card("void-stale", { void_reason: reason });
      expect([reason, shown.includes(VOID_REASON[reason]!), shown.includes(STATES.feeRefunded)]).toEqual([
        reason,
        true,
        true,
      ]);
      expect([reason, /cause was Brot|Brot's own swaps/.test(shown), shown.includes(STATES.feeKept)]).toEqual([
        reason,
        false,
        false,
      ]);
    }
  });

  test("ExponentChanged: the founder's sentence, no cause in it, then the refund lines, the fee back", async () => {
    const exponent = await card("void-stale", { void_reason: VoidReason.ExponentChanged });
    const reason = exponent.slice(0, exponent.indexOf(STATES.refunded));
    expect([EXPONENT_CHANGED.confirmed, VOID_REASON[VoidReason.ExponentChanged]]).toEqual([true, EXPONENT_CHANGED.en]);
    expect([reason.includes(EXPONENT_CHANGED.en), /cause|Brot's/.test(reason)]).toEqual([true, false]);
    for (const line of [STATES.refunded, STATES.prizeBack, STATES.feeRefunded]) expect(exponent).toContain(line);
    expect([exponent.includes(STATES.feeKept), exponent.includes("price feed stopped updating")]).toEqual([
      false,
      false,
    ]);
  });

  test("kinds 9 and 10: their own MissedWindow line on the live and closed pages; kind 0 keeps the shared one", async () => {
    const missed = { void_reason: VoidReason.MissedWindow };
    const clockVoid = await card("void-house", { ...clock, ...missed });
    expect(clockVoid).toContain(QUESTION_MISSED.clock);
    expect(clockVoid).not.toContain(VOID_REASON[VoidReason.MissedWindow]!);
    const inReview = await card("review", { ...clock, ...missed, outcome: Outcome.Void, observed_value: 5n });
    expect(inReview).toContain(QUESTION_MISSED.clock);
    const shareVoid = await card("void-house", { ...share, ...missed });
    expect(shareVoid).toContain(QUESTION_MISSED["stake-share"]);
    expect(await card("void-house", missed)).toContain(VOID_REASON[VoidReason.MissedWindow]!);
    expect(voidWhy("MissedWindow", "ClockAtLeast")).toBe(QUESTION_MISSED.clock);
    expect(voidWhy("MissedWindow", "StakeShareAtLeast")).toBe(QUESTION_MISSED["stake-share"]);
    expect(voidWhy("MissedWindow", "PriceTouch")).toBe(VOID_REASON[VoidReason.MissedWindow]);
  });

  test("kind 9's NO met late says the target was reached after the deadline; a burn's keeps the shared line", async () => {
    const late = { outcome: Outcome.No, met_late: true };
    const clockLate = await card("review", { ...clock, ...late, observed_value: 9n });
    expect(clockLate).toContain(CLOCK_MET_LATE);
    expect(clockLate).not.toContain(STATES.metLate);
    expect(await card("review", { ...late, kind: ReaderKind.SupplyAtMost })).toContain(STATES.metLate);
  });

  test("kinds 9 and 10's rules follow the program and name no cause", () => {
    const terms = { name: "V", target: "530,000,000", deadline: "D", epoch: "1214" };
    const slot = questionRules(terms).clock;
    expect(slot).toContain("YES if a reading at or before D finds the network at slot 530,000,000 or past it.");
    expect(slot).toContain("gives NO only if it shows the slot was reached after the deadline");
    expect(questionRules({ ...terms, target: "1,215", counts: "epoch" }).clock).toContain("NO if it starts after it.");
    expect(questionRules(terms)["stake-share"]).toContain("If epoch 1214 has not started by the deadline");
    expect(questionConditions(terms).clock).toBe("YES if a reading finds the network at slot 530,000,000 or past it");
    const all = [...Object.values(questionRules(terms)), ...Object.values(QUESTION_MISSED), CLOCK_MET_LATE];
    for (const words of all) expect([words, /Brot/.test(words)]).toEqual([words, false]);
  });
});
