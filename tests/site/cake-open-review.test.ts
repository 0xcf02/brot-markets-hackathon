/**
 * Purpose: kind 19's creation box signs what it shows (Sprint 48's fix round, red team H1, coordinator H1; adapted from
 *          the red team's proof `rt-cake-review-edit.test.ts`): the opener prepares SOL against ETH, then the live draft
 *          is swapped to ETH against SOL and the chain moves past the next 300 s boundary; the box, rendered on its review
 *          step with the real component, still says the prepared question (SOL first), shows the signed bytes' summary
 *          and the rule to reject anything else, and no longer renders the form; the bytes landed in LiteSVM back the
 *          review's first answer with YES; `sameQuestion`, which "Sign in wallet" checks, tells an edit or a boundary
 *          from the prepared question; while preparing, the form is inert; the timing step has Back and Try again, and
 *          stays on screen when a refresh closes the box mid-step. Needs the SBF build (the devnet one).
 *          Filter: `bun test tests/ -t "kind 19's review signs what it shows"`.
 * Version: 0.1.0
 * Sprint:  48 (lane qw, the fix round)
 */
import { afterAll, describe, expect, mock, test } from "bun:test";
import { createSolanaRpc, signTransactionMessageWithSigners } from "@solana/kit";

import * as R from "@brot/sdk/read";
import { prepareCakeOpening } from "@brot/sdk/tx";

import { CAKE_OPEN } from "../../app/features/cake-open/copy";
import { sameQuestion } from "../../app/features/cake-open/flow";
import { FIRST_DRAFT, questionOf, SHAPES } from "../../app/features/cake-open/question";
import { shapesOpen } from "../../app/features/cake-open/reads";
import { SHEET } from "../../app/features/open-campaign/copy-sheet";
import * as P from "../brot/program";
import { cakeWorld } from "../brot/questions-cake-kit";
import { startFakeRpc, type FakeRpc } from "../sdk/fake-rpc";
import { ready } from "../sdk/prepared";

const site = (path: string) => `${import.meta.dir}/../../app/${path}`;
let box: Record<string, unknown> = {};
mock.module(site("features/cake-open/use-cake-open.ts"), () => ({ useCakeOpen: () => box }));
const { CakeOpenBox } = await import(site("features/cake-open/cake-open-box.tsx"));
const react = await import(site("node_modules/react/index.js"));
const server = await import(site("node_modules/react-dom/server.node.js"));
const render = () => server.renderToStaticMarkup(react.createElement(CakeOpenBox, { pools: [] })) as string;
const text = (html: string) =>
  html
    .replace(/<[^>]+>/g, " ")
    .replace(/&#x27;/g, "'")
    .replace(/\s+/g, " ");

let rpc: FakeRpc | null = null;
afterAll(() => rpc?.close());

describe("kind 19's review signs what it shows", () => {
  test("an edit and a boundary after preparing change neither the review nor what is signed", async () => {
    const w = await cakeWorld();
    rpc = startFakeRpc(w);
    const at = (a: string) => {
      const acc = w.client.svm.getAccount(a as never);
      return acc.exists ? { address: a, owner: acc.programAddress as string, data: new Uint8Array(acc.data) } : null;
    };
    const config = R.decodeGlobalConfig(at(await P.configPda())!);
    const clock = w.client.svm.getClock();
    const chain = { unixTimestamp: clock.unixTimestamp, slot: clock.slot, epoch: clock.epoch };
    const before = { ...FIRST_DRAFT, a: ["3"], b: ["1"] };
    const prepared = questionOf(before, chain, null);
    if (!("question" in prepared)) throw new Error("a gap");
    const done = ready(
      await prepareCakeOpening({
        rpc: createSolanaRpc(rpc.url),
        creator: w.creator,
        question: prepared.question,
        tier: P.Tier.Loaf,
      }),
    );
    // After preparing: the sides swapped, and the chain past the next boundary.
    const after = { ...before, a: ["1"], b: ["3"] };
    const later = { ...chain, unixTimestamp: chain.unixTimestamp + 600n };
    const live = questionOf(after, later, null);
    if (!("question" in live)) throw new Error("a gap");
    const flow = { step: "review", ready: done, record: {}, creator: w.creator.address, ...prepared, draft: before };
    box = {
      ...{ open: true, world: { config, chain: later, pace: null }, draft: after, setDraft: () => undefined },
      ...{
        offered: shapesOpen(
          config,
          SHAPES.map((s) => s.shape),
        ),
        built: live,
        question: live.question,
      },
      ...{ refusal: null, wallet: w.creator.address, poolsRead: true, flow },
      ...{ review: async () => undefined, sign: async () => undefined, resume: async () => undefined },
      reset: () => undefined,
    };
    const shown = text(render());
    expect(shown).toContain("Does SOL rise more than ETH");
    expect(shown).toContain("SOL · ETH");
    expect(shown).not.toContain("Does ETH rise more than SOL");
    expect(shown).toContain(text(done.summary.lines[0]!).trim());
    expect(shown).toContain(SHEET.walletDiffers);
    expect(render()).not.toContain('data-testid="cake-open-form"');
    // What is signed backs the review's first answer.
    w.client.svm.sendTransaction(await signTransactionMessageWithSigners(done.message));
    const campaign = R.decodeCampaign(at(await P.campaignPda(done.id))!);
    expect(R.cakeAnswerNames(R.viewCake(at(campaign.metricAccount)!))).toEqual({ yes: "SOL", no: "ETH" });
    // "Sign in wallet" refuses a question that is not the one prepared: an edit, or a boundary crossed.
    const crossed = questionOf(before, later, null);
    if (!("question" in crossed)) throw new Error("a gap");
    expect(sameQuestion(prepared.question, live.question)).toBe(false);
    expect(sameQuestion(prepared.question, crossed.question)).toBe(false);
    const again = questionOf(before, chain, null);
    expect(sameQuestion(prepared.question, "question" in again ? again.question : null)).toBe(true);
    // While preparing, the form is inert.
    box = { ...box, flow: { step: "preparing" } };
    expect(render()).toMatch(/<div[^>]*\binert\b[^>]*data-testid="cake-open-form"/);
    // The timing step has its way out (item 4), and a refresh that closes the box mid-step keeps the step (L8).
    box = { ...box, open: false, flow: { step: "timing" } };
    const timing = render();
    expect(timing).toContain('data-testid="cake-open-timing"');
    for (const word of [CAKE_OPEN.timing[0], CAKE_OPEN.back, CAKE_OPEN.tryAgain]) expect(text(timing)).toContain(word);
    box = { ...box, flow: { step: "idle" } };
    expect(render()).toBe("");
  });
});
