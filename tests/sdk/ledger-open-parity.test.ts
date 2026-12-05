/**
 * Purpose: a wallet's opening of an R3 question in the SDK's mirror against the binary (QUESTION-FORMATS-SPEC 1.0.8 sections 5.3 and 8.3; Sprint 55's
 *          questions 107, 108, 112 and 121, Part B): `validateOpenCampaign` with the Cake the same transaction creates (`LedgerRules` read at its PDA)
 *          against `cake_create` and the opening sent together, the review the campaign copies (at least 24 hours: `R3_REVIEW_MIN_SECS`, more only when the
 *          schedule's window is longer), the source's public bit (13), and the builder's one-transaction opening. Needs the SBF build. Filter:
 *          `bun test tests/ -t "R3's opening"`.
 * Version: 0.1.0
 * Sprint:  55 (lane qw, Part B)
 */
import { describe, expect, test } from "bun:test";
import { generateKeyPairSigner, type Address } from "@solana/kit";

import * as R from "@brot/sdk/read";

import { DEFAULT_SCHEDULE, readCampaign } from "../brot/flows";
import * as I from "../brot/instructions";
import * as P from "../brot/program";
import { openCake } from "../brot/questions-cake-flow";
import { cakeWorld, type CakeAsk } from "../brot/questions-cake-kit";
import { addresses } from "../brot/questions-counters-kit";
import { adminSetLedgerIx, ask, HASHES } from "../brot/questions-ledger-kit";
import { expectOk, send } from "../brot/setup";
import type { UsdcWorld } from "../brot/usdc-support";
import { raw } from "./pot-open-both";

const shape = (x: { owner: string; data: Uint8Array } | null) =>
  x ? { owner: x.owner, dataLength: x.data.length } : null;

/** The SDK's question for a kit ask. */
const questionOf = (a: CakeAsk): R.CakeQuestion => ({
  format: a.format,
  subjects: a.subjects.map((s) => ({
    source: s.source,
    group: s.group ?? 0,
    field: s.field ?? 0,
    ...(s.pool ? { pool: s.pool } : {}),
  })),
  deadlineAt: a.deadlineAt,
  orderDesc: (a.orderDesc ?? 0) === 1,
  line: a.line,
  minGap: a.minGap,
  ruleHash: a.ruleHash,
});

/** A world whose wallets may open the ledger source (`public_sources` bit 13) when `open`, with the poster and the four rules set. */
async function world(open = true) {
  const w = await cakeWorld({ public: true, sources: open ? 1 << 13 : 0 });
  const poster = await generateKeyPairSigner();
  expectOk(await send(w, [await adminSetLedgerIx(w.admin, poster.address)]));
  return w;
}

/** The SDK's verdict on a paid opening of `a`, then the program's, from the same world. */
async function both(w: UsdcWorld, a: CakeAsk, id: bigint) {
  const campaign = await P.campaignPda(id);
  const clock = w.client.svm.getClock();
  const chain = { unixTimestamp: clock.unixTimestamp, slot: clock.slot, epoch: clock.epoch };
  const q = questionOf(a);
  const config = R.decodeGlobalConfig(raw(w, await P.configPda())!);
  const hash = R.cakeContentHash(
    { format: q.format, subjectCount: q.subjects.length, answerCount: 2 },
    R.expandedContent(q, chain.unixTimestamp),
    R.storedSubjects(q, "devnet"),
  );
  const marker = await R.questionAddress(R.cakeQuestionKey(hash, 0));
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
      currency: 0,
    },
    config,
    clock: chain,
    metricAddress: await R.cakeAddress(campaign),
    metric: null,
    solUsd: raw(w, R.SOL_USD_ACCOUNT),
    campaignAccount: shape(raw(w, campaign)),
    vaultAccount: shape(raw(w, await R.vaultAddress(campaign))),
    questionAccount: shape(raw(w, marker)),
    cake: { question: q, pools: [], ledgerRules: raw(w, await P.ledgerRulesPda()) },
  });
  const opened = await openCake(w, { ...a, tail: [await P.ledgerRulesPda()] }, "paid", { id });
  const program = opened.sent.ok ? "accepted" : (R.errorName(opened.sent.code ?? -1) ?? `code ${opened.sent.code}`);
  return { sdk, said: sdk.ok ? "accepted" : sdk.refusal.errorName, program, campaign };
}

describe("R3's opening in the SDK's mirror", () => {
  test("a wallet opens each of the four; the review is 24 hours, as the campaign stores it", async () => {
    const w = await world();
    let id = 5_500n;
    for (const question of [107, 108, 112, 121] as const) {
      const a = ask(question, w, await addresses(2));
      const r = await both(w, a, id++);
      expect({ sdk: r.said, program: r.program }).toEqual({ sdk: "accepted", program: "accepted" });
      if (r.sdk.ok) expect(r.sdk.reviewWindowSecs).toBe(R.R3_REVIEW_MIN_SECS);
      expect(readCampaign(w, r.campaign).review_window_secs).toBe(R.R3_REVIEW_MIN_SECS);
    }
  });

  test("a schedule whose review window is longer than a day keeps it; a shorter one is raised to a day", async () => {
    const w = await world();
    const longer = { ...DEFAULT_SCHEDULE, review_min_secs: 100_000, review_max_secs: 100_000 };
    expectOk(await send(w, [await I.setScheduleIx(w.admin, longer)]));
    const a = ask(112, w, []);
    const r = await both(w, a, 5_600n);
    expect({ sdk: r.said, program: r.program }).toEqual({ sdk: "accepted", program: "accepted" });
    expect(readCampaign(w, r.campaign).review_window_secs).toBe(100_000);
    if (r.sdk.ok) expect(r.sdk.reviewWindowSecs).toBe(100_000);
  });

  test("the source is not public: SourceNotPublic, as the program says; the Cake's own refusals come first", async () => {
    const w = await world(false);
    const progs = await addresses(2);
    const a = ask(112, w, progs);
    const r = await both(w, a, 5_700n);
    expect({ sdk: r.said, program: r.program }).toEqual({ sdk: "SourceNotPublic", program: "SourceNotPublic" });
    const bad = await both(w, { ...a, ruleHash: HASHES[3] }, 5_701n);
    expect({ sdk: bad.said, program: bad.program }).toEqual({
      sdk: "LedgerRuleNotAllowed",
      program: "LedgerRuleNotAllowed",
    });
  });

  test("the same question twice is DuplicateQuestion", async () => {
    const w = await world();
    const a = ask(121, w, []);
    expect((await both(w, a, 5_800n)).program).toBe("accepted");
    const second = await both(w, a, 5_801n);
    expect({ sdk: second.said, program: second.program }).toEqual({
      sdk: "DuplicateQuestion",
      program: "DuplicateQuestion",
    });
  });
});

export type { Address };
