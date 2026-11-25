/**
 * Purpose: Sprint 49's pairs for ./builders.test.ts and ./pot-builders.test.ts: each of the pot's eleven instructions
 *          (55 to 59, 63 to 67 and 77) built by the SDK, beside the test kit's own encoding of it (tests/brot/stubs-v5.ts
 *          `SCAFFOLD`: `interface.rs`'s slots and the hand-written argument layouts, independent of the Codama client),
 *          on one question: three prices, three answers, "least first", three values.
 * Version: 0.1.0
 * Sprint:  49 (lane qw)
 */
import { AccountRole, type Address, type Instruction, type TransactionSigner } from "@solana/kit";

import * as R from "@brot/sdk/read";
import * as T from "@brot/sdk/tx";

import * as P from "../brot/program";
import { stub, stubIx } from "../brot/stubs-v5";

export const KEY = Uint8Array.from({ length: 32 }, (_, i) => i + 1);
export const NOTE = Uint8Array.from({ length: 32 }, (_, i) => 255 - i);
export const ZERO = "11111111111111111111111111111111" as Address;
const DEADLINE = 1_800_000_300n;

/** A three-answer question over three prices, in the SDK's words and the kit's. */
export const QUESTION = {
  sdk: {
    format: R.Format.MultipleChoice,
    answerCount: 3,
    subjects: [0, 1, 2].map((feedIndex) => ({ source: R.SubjectSource.PythPrice, feedIndex, group: feedIndex })),
    deadlineAt: DEADLINE,
    orderDesc: true,
    values: [5n, -9n, 3n],
  } satisfies T.PotAsk,
  kit: (currency: number) => ({
    asked: {
      format: R.Format.MultipleChoice,
      subject_count: 3,
      answer_count: 3,
      content: { deadline_at: DEADLINE, order_desc: true, values: [5n, -9n, 3n] },
      subjects: [0, 1, 2].map((i) => ({ source: R.SubjectSource.PythPrice, group: i, feed_index: i })),
    },
    currency,
  }),
};

/** The kit's values of `ask` in `currency`, for an opening with subjects of several sources. */
export function kitOf(ask: T.PotAsk, currency: number) {
  const subjects = ask.subjects.map((s) => ({ source: s.source, group: s.group ?? 0, feed_index: s.feedIndex ?? 0 }));
  const asked = { ...QUESTION.kit(currency).asked, subject_count: ask.subjects.length, subjects };
  return { asked, origin: R.Origin.Paid, currency, expected_params_version: 1 };
}

/** The pot of `KEY` and the addresses its instructions derive from it. */
export async function potSlots(who: Address, answer = 5, joinIndex = 3) {
  const pot = await P.potPda(KEY);
  const potEntry = await P.potEntryPda(pot, who, answer);
  return {
    pot,
    potVault: await P.potVaultPda(pot),
    cake: await P.potCakePda(pot),
    question: await P.questionPda(KEY),
    potEntry,
    potJoin: await P.potJoinPda(potEntry, joinIndex),
  };
}

/** The eleven pairs, one per instruction: its IDL name, the SDK's, then the kit's. */
export async function sdkPairs49(
  who: TransactionSigner,
  other: Address,
): Promise<[string, Instruction, Instruction][]> {
  const at = await potSlots(who.address);
  const pot = at.pot;
  const kit = (name: string, values: Record<string, unknown>, more: Record<string, Address> = {}) =>
    stubIx(stub(name), who, values, { ...at, ...more });
  const open = { ask: QUESTION.sdk, questionKey: KEY, expectedParamsVersion: 6 };
  const paid = { origin: R.Origin.Paid, tier: R.Tier.Batch, max_lamports: 9n * P.SOL, expected_params_version: 6 };
  const ask = { baker: who, pot, answer: 5, minReturnBps: 9_500, expectedEntryTotal: 77n, joinIndex: 3 };
  const guards = { answer: 5, min_return_bps: 9_500, expected_entry_total: 77n };
  const voucher = await P.voucherPda(who.address, 8n);
  // The kit points `loader` at the signer; the SDK at the voucher's stored loader, plain writable.
  const spentKit = await kit("PotVoucherJoin", { ...guards, max_turbo_lamports: 4n }, { voucher });
  const loaderAt = stub("PotVoucherJoin").slots.findIndex(([name]) => name === "loader");
  const spent: Instruction = {
    ...spentKit,
    accounts: (spentKit.accounts ?? []).map((m, i) =>
      i === loaderAt ? { address: other, role: AccountRole.WRITABLE } : m,
    ),
  };
  const outside = R.VoidReason.TeamOutsideCause;
  return [
    [
      "PotOpen",
      await T.buildPotOpen({ creator: who, ...open, tier: R.Tier.Batch, maxLamports: 9n * P.SOL }),
      await kit("PotOpen", { ...QUESTION.kit(0), ...paid }),
    ],
    [
      "HousePotOpen",
      await T.buildHousePotOpen({ opener: who, ...open, operators: [other, who.address] }),
      await kit("HousePotOpen", { ...QUESTION.kit(0), expected_params_version: 6, operators: [other, who.address] }),
    ],
    [
      "PotJoin",
      await T.buildPotJoin({ ...ask, amount: 2n * P.SOL, maxTurboLamports: 11n, guess: -42n }),
      await kit("PotJoin", { ...guards, amount: 2n * P.SOL, max_turbo_lamports: 11n, guess: -42n }),
    ],
    ["PotVoucherJoin", await T.buildPotVoucherJoin({ ...ask, nonce: 8n, loader: other, maxTurboLamports: 4n }), spent],
    [
      "PotAddPrize",
      await T.buildPotAddPrize({ sponsor: who, pot, usd: 500n, maxLamports: 3n * P.SOL, expectedParamsVersion: 6 }),
      await kit("PotAddPrize", { usd: 500n, max_lamports: 3n * P.SOL, expected_params_version: 6 }),
    ],
    ["TeamPotConfirm", await T.buildTeamPotConfirm({ teamMember: who, pot }), await kit("TeamPotConfirm", {})],
    [
      "TeamPotVoid",
      await T.buildTeamPotVoid({ teamMember: who, pot, reason: outside, noteHash: NOTE }),
      await kit("TeamPotVoid", { reason: outside, note_hash: NOTE }),
    ],
    [
      "TeamPotOpenContest",
      await T.buildTeamPotOpenContest({ teamMember: who, pot, stage: R.ContestStage.Stage2 }),
      await kit("TeamPotOpenContest", { stage: R.ContestStage.Stage2 }),
    ],
    ["PotReread", await T.buildPotReread({ pot }), await kit("PotReread", {})],
    [
      "AdminPotDecide",
      await T.buildAdminPotDecide({
        admin: who,
        pot,
        decision: R.ContestDecision.Void,
        voidReason: outside,
        noteHash: NOTE,
      }),
      await kit("AdminPotDecide", { decision: R.ContestDecision.Void, void_reason: outside, note_hash: NOTE }),
    ],
    ["PotCreatorCancel", await T.buildPotCreatorCancel({ canceller: who, pot }), await kit("PotCreatorCancel", {})],
  ];
}
