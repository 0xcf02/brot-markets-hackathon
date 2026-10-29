/**
 * Purpose: the site's two v5 acts the first review found untested end to end (Sprint 34's fix round), each prepared
 *          the way the page prepares it and signed by a test wallet through the fake RPC over LiteSVM: an opening with
 *          a Levain credit (credit-act.ts: the summary trusted, the simulation passing, the three rents in the most it
 *          takes; refused at the simulation without a credit; its retry guard saved at the hand-off, so a second try at
 *          the same id is refused and one credit is spent once; the record deleted on a refusal in the wallet, watched
 *          to "opened" otherwise) and a join paid with a voucher (voucher.ts: the rents of its records in the most;
 *          a second try of the spent voucher refused; none prepared while a regular join is still watched). And the
 *          sheet's rules at sign (sign-check.ts): a stale blockhash prepares again, a build naming no deploy never
 *          signs, "nothing was sent" only on a proven refusal, the sheet's key moving with its inputs.
 *          Filter: `bun test tests/ -t "site v5 guarded acts"`.
 * Version: 0.1.0
 * Sprint:  34 (the review's fix round)
 */
import { afterEach, describe, expect, test } from "bun:test";
import { createSolanaRpc } from "@solana/kit";
import { decodeVoucher } from "@brot/sdk/read";

import { NoDeployKnown, rentsOf, walletTransactionOf } from "../../app/features/act/site-act";
import { actKey, afterSendError, checkBeforeSign } from "../../app/features/act/sign-check";
import { prepareVoucherEntry } from "../../app/features/entry/voucher";
import {
  creditAnswered,
  creditHandOff,
  OPENING_RENT_SIZES,
  prepareCreditOpening,
  type CreditArgs,
} from "../../app/features/open-campaign/credit-act";
import { loadOpening, saveOpening } from "../../app/features/open-campaign/retry-guard";
import { settleOpening } from "../../app/features/open-campaign/submit";
import { grant, readCredits, rolesWorld } from "../brot/free-openings";
import { openArgs } from "../brot/opening";
import * as P from "../brot/program";
import { balance, expectOk, send } from "../brot/setup";
import { load, opened, validityIx, voucherWorld } from "../brot/vouchers";
import { LAST_VALID, startFakeChain, type FakeChain } from "./fake-chain";
import { memoryStore, napThen, rawOf, testWallet } from "./support";

let chain: FakeChain | null = null;
afterEach(() => chain?.close());

/** The box's arguments for a default price campaign on a Loaf credit, as check.ts writes them. */
const creditArgs = (w: Parameters<typeof openArgs>[0]): CreditArgs =>
  ({
    ...openArgs(w),
    kind: P.ReaderKind.PriceTouch,
    direction: P.Direction.Above,
    epoch: 0n,
    maxLamports: 0n,
    expectedParamsVersion: 0,
  }) as unknown as CreditArgs;

describe("site v5 guarded acts", () => {
  test("an opening with a credit: refused without one; with one, its rents in the most, guarded, a credit spent once", async () => {
    const w = await rolesWorld();
    chain = startFakeChain(w);
    const rpc = createSolanaRpc(chain.url);
    const args = creditArgs(w);
    const prepare = () =>
      prepareCreditOpening({ rpc, wallet: w.kol.address, args, gridSecs: null, deploySlot: undefined });
    const none = await prepare();
    expect([none.trusted, none.ok, none.simulation.ok]).toEqual([true, false, false]);

    expectOk(await grant(w, w.authority, w.kol.address, { loaf: 2, batch: 0, bakery: 0 }));
    const act = await prepare();
    expect([act.trusted, act.ok]).toEqual([true, true]);
    expect(act.rents).toBe(await rentsOf(rpc, OPENING_RENT_SIZES));
    expect(act.lamportsAtMost).toBeGreaterThanOrEqual(act.rents + act.networkFee);
    expect(act.lastValidBlockHeight).toBe(LAST_VALID);

    const store = memoryStore();
    const record = creditHandOff(store, w.kol.address, args.id, act)!;
    expect([record.id, record.state, loadOpening(store, w.kol.address)?.attempt]).toEqual([
      args.id.toString(),
      "handed",
      record.attempt,
    ]);
    const before = balance(w, w.kol.address);
    const signature = await testWallet(w.kol, chain.url)(walletTransactionOf(act));
    const paid = before - balance(w, w.kol.address);
    expect(paid).toBeGreaterThanOrEqual(act.rents);
    expect(paid).toBeLessThanOrEqual(act.lamportsAtMost);
    expect((await readCredits(w, w.kol.address))?.loaf).toBe(1);

    // A reload keeps the saved id: the second try is refused by the program, and no second credit goes.
    const again = await prepare();
    expect([again.ok, again.simulation.ok]).toEqual([false, false]);
    expect((await readCredits(w, w.kol.address))?.loaf).toBe(1);

    const watched = creditAnswered(store, record, { signature })!;
    const outcome = await settleOpening(rpc, watched, store, { sleep: napThen(() => {}) });
    expect(outcome.kind).toBe("opened");
    expect(loadOpening(store, w.kol.address)).toBeNull();
  });

  test("a credit opening's guard: a refusal in the wallet deletes the record; another saved id is never handed over", async () => {
    const store = memoryStore();
    const creator = (await rolesWorld()).kol.address;
    const record = creditHandOff(store, creator, 7n, { lastValidBlockHeight: 99n })!;
    expect(creditAnswered(store, record, { notSent: true })).toBeNull();
    expect(loadOpening(store, creator)).toBeNull();
    saveOpening(store, { ...record, id: "8" });
    expect(creditHandOff(store, creator, 7n, { lastValidBlockHeight: 99n })).toBeNull();
    expect(creditHandOff(memoryStore(), creator, 7n, { lastValidBlockHeight: null })).toBeNull();
  });

  test("a voucher join: its rents in the most; the spent voucher refused on a second try; held while a join is watched", async () => {
    const w = await voucherWorld();
    const { campaign } = await opened(w);
    expectOk(await send(w, [await validityIx(w.admin, 86_400)]));
    expectOk(await load(w, w.voucherAuthority, w.baker.address, P.SOL));
    chain = startFakeChain(w);
    const rpc = createSolanaRpc(chain.url);
    const voucher = decodeVoucher(rawOf(w, await P.voucherPda(w.baker.address, 0n)));
    const base = { rpc, wallet: w.baker.address, campaign, voucher, side: "no" as const, turbo: false };
    const held = await prepareVoucherEntry({
      ...base,
      deploySlot: undefined,
      pending: { state: "handed" } as Parameters<typeof prepareVoucherEntry>[0]["pending"],
    });
    expect(typeof held).toBe("string");
    const act = await prepareVoucherEntry({ ...base, deploySlot: undefined, pending: null });
    if (typeof act === "string") throw new Error(act);
    expect([act.trusted, act.ok]).toEqual([true, true]);
    expect(act.rents).toBeGreaterThan(0n);
    const before = balance(w, w.baker.address);
    await testWallet(w.baker, chain.url)(walletTransactionOf(act));
    expect(before - balance(w, w.baker.address)).toBeLessThanOrEqual(act.lamportsAtMost);
    expect(before - balance(w, w.baker.address)).toBeGreaterThanOrEqual(act.rents);
    // The voucher closed when it was spent (I20): a second try never reaches the wallet as a second entry.
    const twice = await prepareVoucherEntry({ ...base, deploySlot: undefined, pending: null }).catch((e: Error) => e);
    expect(typeof twice === "string" || twice instanceof Error || twice.ok === false).toBe(true);
  });

  test("at sign: a stale blockhash prepares again, no deploy never signs, and only a proven refusal is 'nothing sent'", async () => {
    const w = await rolesWorld();
    chain = startFakeChain(w);
    const rpc = createSolanaRpc(chain.url);
    const fresh = { deploySlot: undefined, lastValidBlockHeight: LAST_VALID };
    expect(await checkBeforeSign(rpc, fresh)).toBe("ok");
    chain.setBlockHeight(LAST_VALID - 10n);
    expect(await checkBeforeSign(rpc, fresh)).toBe("stale");
    expect(await checkBeforeSign(rpc, { deploySlot: undefined, lastValidBlockHeight: null })).toBe("stale");
    await expect(checkBeforeSign(rpc, { deploySlot: null, lastValidBlockHeight: LAST_VALID })).rejects.toBeInstanceOf(
      NoDeployKnown,
    );

    const refused = Object.assign(new Error("User rejected the request."), { code: 4001 });
    const preflight = new Error(
      "Transaction simulation failed: Error processing Instruction 0: custom program error: 0x1770",
    );
    expect(afterSendError(refused).sent).toBe("no");
    expect(afterSendError(preflight).sent).toBe("no");
    expect(afterSendError(new Error("the wallet session timed out")).sent).toBe("maybe");
    expect(afterSendError(new Error("the wallet session closed before it answered")).sent).toBe("maybe");

    expect(actKey("c", 1n, "yes", false)).not.toBe(actKey("c", 1n, "no", false));
    expect(actKey("c", 1n, "yes", false)).toBe(actKey("c", 1n, "yes", false));
  });
});
