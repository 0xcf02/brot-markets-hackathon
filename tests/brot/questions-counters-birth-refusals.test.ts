/**
 * Purpose: the three births a counter duel refused too little (Sprint 55, carried from Sprint 54's fix round): a DAMM v2 pool's LP counter of a
 *          pool that is disabled or activates after the deadline, a CLMM pool whose swap bit is set, and a vault's management counter when
 *          the vault charges no management fee. Each opened before and could only tie; each is now `AnswerImpossibleAtBirth`, and the same
 *          question on a pool that is live, swaps and charges opens. Real captured bytes, edited at the named offsets. Needs the SBF build.
 *          Filter: `bun test tests/ -t "birth refusals"`.
 * Version: 0.1.0
 * Sprint:  55 (Part B)
 */
import { describe, test } from "bun:test";
import type { Address } from "@solana/kit";

import { openCake } from "./questions-cake-flow";
import { Format, onGrid, Source, type CakeAsk } from "./questions-cake-kit";
import {
  addresses,
  counterWorld,
  OPERATORS,
  setClmm,
  setDamm,
  setVault,
  VAULT_AT,
  WSOL,
} from "./questions-counters-kit";
import { setRawAccount } from "./readers";
import { accountData, expectError, expectOk, now, type World } from "./setup";

const WEEK = 7n * 86_400n;
/** `status` (a pool's byte 389): bit 4 disables swaps. `management_fee_bps` of a vault: u64 at 264. */
const CLMM_STATUS_AT = 389;
const SWAP_DISABLED = 1 << 4;
const MANAGEMENT_BPS_AT = 264;

/** Rewrites `bytes` at `offset` of an account in place, its owner as it was. */
function patch(w: World, at: Address, offset: number, bytes: Uint8Array) {
  const account = w.client.svm.getAccount(at);
  if (!account.exists) throw new Error("no account there");
  const data = new Uint8Array(accountData(w, at));
  data.set(bytes, offset);
  setRawAccount(w.client, at, data, account.programAddress);
}

const duel = (w: World, subjects: CakeAsk["subjects"]): CakeAsk => ({
  format: Format.Duel,
  subjects,
  deadlineAt: onGrid(now(w.client) + WEEK),
  mint: WSOL,
  operators: OPERATORS,
});

describe("counter birth refusals (Sprint 55, carried)", () => {
  test("a DAMM v2 LP counter of a disabled pool, or of one that activates after the deadline, is refused at birth", async () => {
    const w = await counterWorld();
    const [a, b] = await addresses(2);
    const ask = (): CakeAsk =>
      duel(w, [
        { source: Source.DammV2Fees, field: 0, group: 0, pool: a },
        { source: Source.DammV2Fees, field: 0, group: 1, pool: b },
      ]);
    setDamm(w, a!, { lpA: 1_000n });
    setDamm(w, b!, { lpA: 2_000n });
    setDamm(w, a!, { lpA: 1_000n, status: 1 });
    expectError((await openCake(w, ask(), "house")).sent, "AnswerImpossibleAtBirth");
    const late = ask();
    setDamm(w, a!, { lpA: 1_000n, activationType: 1, activationPoint: late.deadlineAt + 1_000n });
    expectError((await openCake(w, late, "house")).sent, "AnswerImpossibleAtBirth");
    // Live and active: the same question opens.
    setDamm(w, a!, { lpA: 1_000n });
    expectOk((await openCake(w, ask(), "house")).sent);
  });

  test("a CLMM total of a pool whose swap is disabled is refused at birth", async () => {
    const w = await counterWorld();
    const [a, b] = await addresses(2);
    setDamm(w, a!, { lpA: 1_000n });
    setClmm(w, b!, { fees0: 5_000n });
    const ask = () =>
      duel(w, [
        { source: Source.DammV2Fees, field: 0, group: 0, pool: a },
        { source: Source.ClmmFees, field: 0, group: 1, pool: b },
      ]);
    const data = accountData(w, b!);
    patch(w, b!, CLMM_STATUS_AT, Uint8Array.of((data[CLMM_STATUS_AT] ?? 0) | SWAP_DISABLED));
    expectError((await openCake(w, ask(), "house")).sent, "AnswerImpossibleAtBirth");
    patch(w, b!, CLMM_STATUS_AT, Uint8Array.of((data[CLMM_STATUS_AT] ?? 0) & ~SWAP_DISABLED));
    expectOk((await openCake(w, ask(), "house")).sent);
  });

  test("a vault's management counter is refused when the vault charges no management fee", async () => {
    const w = await counterWorld();
    const [a, b] = await addresses(2);
    const vault = { mint: WSOL, perfBps: 1_000n, mgmt: 10n };
    setVault(w, a!, vault);
    setVault(w, b!, vault);
    const ask = () =>
      duel(w, [
        { source: Source.KaminoVaultFees, field: 1, group: 0, pool: a },
        { source: Source.KaminoVaultFees, field: 1, group: 1, pool: b },
      ]);
    patch(w, b!, MANAGEMENT_BPS_AT, new Uint8Array(8));
    expectError((await openCake(w, ask(), "house")).sent, "AnswerImpossibleAtBirth");
    // The vault charging one (captured: 25 bps) opens; the earned-interest counter is held to neither fee.
    setVault(w, b!, vault);
    expectOk((await openCake(w, ask(), "house")).sent);
    patch(w, b!, MANAGEMENT_BPS_AT, new Uint8Array(8));
    const interest = duel(w, [
      { source: Source.KaminoVaultFees, field: 2, group: 0, pool: a },
      { source: Source.KaminoVaultFees, field: 2, group: 1, pool: b },
    ]);
    expectOk((await openCake(w, interest, "house")).sent);
  });

  test("the vault's mint is the reader's own: a Cake naming another mint is not comparable", async () => {
    const w = await counterWorld();
    const [a, b, other] = await addresses(3);
    const vault = { mint: WSOL, perfBps: 1_000n };
    setVault(w, a!, vault);
    setVault(w, b!, vault);
    expectOk(
      (
        await openCake(
          w,
          duel(w, [
            { source: Source.KaminoVaultFees, field: 0, group: 0, pool: a },
            { source: Source.KaminoVaultFees, field: 0, group: 1, pool: b },
          ]),
          "house",
        )
      ).sent,
    );
    expectError(
      (
        await openCake(
          w,
          {
            ...duel(w, [
              { source: Source.KaminoVaultFees, field: 0, group: 0, pool: a },
              { source: Source.KaminoVaultFees, field: 0, group: 1, pool: b },
            ]),
            mint: other,
          },
          "house",
        )
      ).sent,
      "SubjectsNotComparable",
    );
    void VAULT_AT;
  });
});
