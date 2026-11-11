/**
 * Purpose: what the payout tests share (Sprint 31's fix round), no cluster: a program's statement (SOL and, for the BD,
 *          the fixed pay in USDC), a `prepare` bound to one chain, ledger and program with the multisig vault, the
 *          rent-exempt minimum of an empty wallet as the kit's RPC answers it, and a chain with the USDC mint, the
 *          payer's USDC account and the multisig's own USDC account set up.
 * Version: 0.1.0 (the fix round)
 * Sprint:  31 (the payout pipeline)
 */
import { parseEarned, type EarnedFile } from "../src/payouts/earned";
import type { PayoutProgram } from "../src/payouts/programs";
import { prepareBatch } from "../src/payouts/routine";
import { ataOf, TOKEN_PROGRAM } from "../src/payouts/usdc";
import type { Store } from "../src/store";
import { simulationCheck } from "../../../scripts/referral/simulate";
import { GENESIS, MINT, mintBytes, MULTISIG, OPS, PayerChain, SOL, tokenAccountBytes } from "./kit";

export const RENT = 128n * 6_960n;
export const TOKEN_RENT = (128n + 165n) * 6_960n;

export const statement = (program: EarnedFile["program"], lines: [string, bigint, bigint?][]): EarnedFile =>
  parseEarned(
    JSON.stringify({
      program,
      statement: "2027-W03",
      genesis: GENESIS,
      as_of_slot: "900",
      lines: lines.map(([wallet, e, usdc]) => ({
        ...{ wallet, earned: `${e}`, components: { band: `${e}` } },
        ...(usdc === undefined ? {} : { earned_usdc: `${usdc}` }),
      })),
    }),
    program,
  );

type Extra = Partial<Parameters<typeof prepareBatch>[0]>;

/** `prepare` for one chain, ledger, program and statement; `approved` is the dry run's digest. */
export const preparer =
  (chain: PayerChain, ledger: Store, program: PayoutProgram, earned: EarnedFile, payer = OPS, extra: Extra = {}) =>
  (dryRun: boolean, approved?: string, more: Extra = {}) =>
    prepareBatch({
      ...{ rpc: chain.rpc(), ledger, program, earned, payer, dryRun, approved, now: 1, multisig: MULTISIG },
      ...(program.kind === "transfer" ? { canCredit: simulationCheck(chain.rpc(), payer) } : {}),
      ...extra,
      ...more,
    });

/** A chain with the USDC mint (6 decimals unless said), the payer's USDC account holding `held`, and the vault's. */
export async function usdcChain(held = 0n, decimals = 6) {
  const chain = new PayerChain();
  const [source, vault] = [await ataOf(OPS, MINT), await ataOf(MULTISIG, MINT)];
  chain.balances.set(MINT, { lamports: SOL, owner: TOKEN_PROGRAM, data: mintBytes(decimals) });
  chain.balances.set(source, { lamports: TOKEN_RENT, owner: TOKEN_PROGRAM, data: tokenAccountBytes(MINT, OPS, held) });
  return { chain, source, vault };
}
