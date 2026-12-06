/**
 * Purpose: what Sprint 53's part B CHANGED in what Sprint 46 built (differential review L3; QUESTION-FORMATS-SPEC sections 5.3,
 *          6.1 and 7.9), each change stated in its test's name and run on the binary in LiteSVM, on the Clock (kind 9) and the
 *          stake share (kind 10): a HOUSE campaign of kind 9 or 10 now refuses the house opener, a team key and the admin on all
 *          four join paths, the seeder's included (`OperatorCannotJoin`); kind 10's source floor is read first, so a zero floor
 *          is `SubjectBelowFloor` where the public bits would have been `SourceNotPublic` and the house's opening used to open;
 *          and `house_open_campaign` takes a 143-byte data (79 + the 64-byte trailer) on kinds 9 and 10 as on 11 to 18. A campaign
 *          a wallet opened refuses none of them: a demonstration's non-role operator joins it (since Sprint 57 rule 3 refuses the team and
 *          the house opener there, with its own errors). Needs the SBF build (the devnet one). Filter: `bun test tests/ -t "changed"`.
 * Version: 0.1.1 (Sprint 57's fix round: the paid-campaign case restored with a non-role operator)
 * Sprint:  53 (kinds 11 to 14 and the house demonstrations)
 */
import { describe, expect, test } from "bun:test";
import { getAddressEncoder, type Address } from "@solana/kit";

import { join } from "./flows";
import { defaultFormats } from "./formats-kit";
import * as I from "./instructions";
import * as P from "./program";
import {
  CLOCK_SYSVAR,
  opened,
  openQuestion,
  PUBLIC,
  questionsWorld,
  S0,
  VOTE,
  type Ask,
  type Path,
  type QuestionsWorld,
} from "./questions-clock-kit";
import { fourJoins } from "./questions-pools-joins";
import { accountData, expectError, expectOk, fundedWallet, now, send } from "./setup";

const WEEK = 7n * P.DAY;
const E1 = 1_048n;
let next = 0n;
const at = (w: QuestionsWorld, a: Ask): Ask => ({ ...a, deadlineAt: now(w.client) + WEEK });
/** Kind 9 on a slot, kind 10 on the share at epoch E0 + 1: each call a question of its own. */
const clock = (path: Path, extra: Partial<Ask> = {}): Ask => ({
  kind: P.ReaderKind.ClockAtLeast,
  metric: CLOCK_SYSVAR,
  target: S0 + 2_000_000n + next++,
  deadlineAt: 0n,
  path,
  ...extra,
});
const share = (path: Path, extra: Partial<Ask> = {}): Ask => ({
  kind: P.ReaderKind.StakeShareAtLeast,
  metric: VOTE,
  target: 300n + next++,
  deadlineAt: 0n,
  epoch: E1,
  path,
  ...extra,
});
const floors = (zeroAt: number) => ({
  subject_floors_usd: Array.from({ length: 14 }, (_, i) => (i === zeroAt ? 0n : 50_000n)),
});
const keyOf = (a: Address) => getAddressEncoder().encode(a) as Uint8Array;

describe("what part B changed in Sprint 46's kinds 9 and 10", () => {
  for (const [name, ask] of [
    ["9", clock],
    ["10", share],
  ] as const)
    test(`a house campaign of kind ${name} now refuses the house opener, a team key and the admin on all four join paths, the seeder's too`, async () => {
      const w = await questionsWorld();
      const o = await opened(w, at(w, ask("house")));
      for (const who of [w.opener, w.team, w.admin])
        for (const sent of await fourJoins(w, who, o.campaign)) expectError(sent, "OperatorCannotJoin");
      // Any other wallet still joins.
      expectOk(await join(w, await fundedWallet(w), o.campaign, { side: P.Side.Yes, amount: P.SOL }));
      // A campaign a wallet opened has no demonstration rule: a non-role operator of a demonstration (it holds no role) joins it.
      const op = await fundedWallet(w);
      const named = await opened(
        w,
        at(w, ask("house", { trailer: Uint8Array.from([...keyOf(op.address), ...new Uint8Array(32)]) })),
      );
      expectError(await join(w, op, named.campaign, { side: P.Side.Yes, amount: P.SOL }), "OperatorCannotJoin");
      const own = await opened(w, at(w, ask("paid")));
      expectOk(await join(w, op, own.campaign, { side: P.Side.Yes, amount: P.SOL }));
      // Since Sprint 57 rule 3 is the other rule there: it refuses the team and the house opener, each with its own error (they joined it before).
      expectError(await join(w, w.team, own.campaign, { side: P.Side.Yes, amount: P.SOL }), "TeamKeyCannotJoin");
      expectError(await join(w, w.opener, own.campaign, { side: P.Side.No, amount: P.SOL }), "HouseOpenerCannotJoin");
    });

  test("kind 10's source floor is now read before the public bits: a zero floor is SubjectBelowFloor, the house's opening too, where the bits said SourceNotPublic and the house opened", async () => {
    const w = await questionsWorld();
    // VoteStake is source 3. The public bits are clear: before this part, a paid opening was SourceNotPublic.
    const set = async (bits: object) =>
      expectOk(await send(w, [await I.setFormatsIx(w.admin, { ...defaultFormats(), ...floors(3), ...bits })]));
    await set({ public_kinds: 0, public_sources: 0 });
    for (const path of ["paid", "credit", "house"] as const)
      expectError((await openQuestion(w, at(w, share(path)))).sent, "SubjectBelowFloor");
    // The section unset is still the first refusal, and a floor above zero leaves the bits to say SourceNotPublic as before.
    const unset = await questionsWorld({ formats: false });
    expectError((await openQuestion(unset, at(unset, share("paid")))).sent, "FormatsSectionUnset");
    expectError((await openQuestion(unset, at(unset, share("house")))).sent, "FormatsSectionUnset");
    expectOk(
      await send(w, [await I.setFormatsIx(w.admin, { ...defaultFormats(), public_kinds: 0, public_sources: 0 })]),
    );
    expectError((await openQuestion(w, at(w, share("paid")))).sent, "SourceNotPublic");
    expectOk((await openQuestion(w, at(w, share("house")))).sent);
    // Kind 9 reads no floor: with every floor at zero the Clock still opens for the house and, public, for a wallet.
    const zero = { subject_floors_usd: Array.from({ length: 14 }, () => 0n) };
    expectOk(await send(w, [await I.setFormatsIx(w.admin, { ...defaultFormats(), ...zero, ...PUBLIC })]));
    expectOk((await openQuestion(w, at(w, clock("house")))).sent);
    expectOk((await openQuestion(w, at(w, clock("paid")))).sent);
  });

  for (const [name, ask] of [
    ["9", clock],
    ["10", share],
  ] as const)
    test(`a 143-byte house_open_campaign now opens kind ${name} and stores its two keys at 766 to 829; 63 and 65 bytes after the arguments are BadInstructionData`, async () => {
      const w = await questionsWorld();
      const [op1, op2] = [await fundedWallet(w), await fundedWallet(w)];
      const trailer = Uint8Array.from([...keyOf(op1.address), ...keyOf(op2.address)]);
      const o = await opened(w, at(w, ask("house", { trailer })));
      const data = accountData(w, o.campaign);
      expect([...data.slice(766, 830)]).toEqual([...trailer]);
      expect(data[765]).toBe(0);
      // The operators are refused like the house is, and the campaign still takes any other wallet.
      for (const sent of await fourJoins(w, op1, o.campaign)) expectError(sent, "OperatorCannotJoin");
      for (const length of [1, 63, 65])
        expectError(
          (await openQuestion(w, at(w, ask("house", { trailer: new Uint8Array(length) })))).sent,
          "BadInstructionData",
        );
      expect(trailer.length + 79).toBe(143);
    });
});
