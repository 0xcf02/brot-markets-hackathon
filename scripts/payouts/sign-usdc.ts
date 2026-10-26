/**
 * Purpose: the signer's USDC part (Sprint 31's fix round, decision D, Ronaldo 2026-10-25: the BD's fixed US$1,000 paid
 *          directly in USDC): before any line of the plan is sent, the plan's mint must be the configured mint of the
 *          cluster the plan was prepared on (services/ledger/src/config.ts's `USDC_MINTS`, chosen by the genesis hash
 *          the CLI confirmed; a local cluster's from PAYOUTS_USDC_MINT), a mint of the classic Token program with 6
 *          decimals on-chain; the source must be the payer's own associated token account of that mint, owned by the
 *          payer and holding the plan's USDC total; and each line's token account must be its wallet's associated token
 *          account, derived again here, either missing (created in the same transaction) or a token account of that
 *          mint owned by that wallet, the wallet itself not a token account. Then each line is one `spl-token transfer`
 *          (a `TransferChecked` from the source, `--fund-recipient` creating the receiving account only when missing,
 *          the memo), each value its own argument. Throws `PlanRefused` on the first failure, before anything is sent.
 * Version: 0.1.0 (the fix round, decision D)
 * Sprint:  31 (the payout pipeline)
 *
 * The spl-token CLI's flags (`--from`, `--owner`, `--fund-recipient`, `--allow-unfunded-recipient`, `--with-memo`,
 * `--program-id`) and its creation of a missing account are taken from its documentation; they are confirmed on devnet
 * at gate G-devnet, before any mainnet batch.
 */
import type { SolanaRpc } from "@brot/sdk/read";

import { accountsOf } from "../../services/ledger/src/payouts/accounts";
import { PlanRefused, type CheckedLine, type CheckedPlan } from "../../services/ledger/src/payouts/plan-check";
import { mintRefusal } from "../../services/ledger/src/payouts/plan-usdc";
import { ataOf, decodeTokenAccount, TOKEN_PROGRAM, usdcMintFor, usdcOf } from "../../services/ledger/src/payouts/usdc";
import type { Env } from "./common";

const refuse = (why: string): never => {
  throw new PlanRefused(`${why}: nothing sent`);
};

/** Every USDC check of the plan against the chain; resolves when all hold. */
export async function checkUsdc(rpc: SolanaRpc, plan: CheckedPlan, env: Env, timeoutMs = 20_000): Promise<void> {
  const u = plan.usdc;
  if (u === undefined) return;
  let expected: string;
  try {
    expected = usdcMintFor(plan.genesis, env);
  } catch {
    return refuse("no USDC mint is configured for this plan's cluster");
  }
  if (u.mint !== expected) refuse("the plan's USDC mint is not the cluster's configured mint");
  if (u.source !== (await ataOf(plan.payer, u.mint))) refuse("the plan's USDC source is not the payer's own account");
  const lines = plan.lines.filter((l): l is Extract<CheckedLine, { asset: "usdc" }> => l.asset === "usdc");
  for (const l of lines)
    if (l.token_account !== (await ataOf(l.wallet, u.mint)))
      refuse(`line ${l.idx}'s token account is not its wallet's associated token account`);
  const keys = [u.mint, u.source, ...lines.flatMap((l) => [l.wallet, l.token_account])];
  const accounts = await accountsOf(rpc, keys, timeoutMs);
  const mintWhy = mintRefusal(accounts.get(u.mint) ?? null);
  if (mintWhy !== null) refuse(mintWhy);
  const source = accounts.get(u.source) ?? null;
  const held = source === null ? null : decodeTokenAccount(source.owner, source.data);
  if (held === null || held.mint !== u.mint || held.owner !== plan.payer)
    refuse("the payer's USDC account is missing or is not its own account of the mint");
  if (held!.amount < BigInt(u.total_units))
    refuse(`the payer holds ${usdcOf(held!.amount)} USDC, below the plan's ${usdcOf(BigInt(u.total_units))}`);
  for (const l of lines) {
    if (accounts.get(l.wallet)?.owner === TOKEN_PROGRAM) refuse(`line ${l.idx}'s wallet is a token account`);
    const ata = accounts.get(l.token_account) ?? null;
    if (ata === null) continue;
    const t = decodeTokenAccount(ata.owner, ata.data);
    if (t === null || t.mint !== u.mint || t.owner !== l.wallet)
      refuse(`line ${l.idx}'s token account holds another account`);
  }
}

/** The one `spl-token transfer` of a USDC line, each value its own argument. */
export function usdcArgv(cfg: string, signer: string, plan: CheckedPlan, l: Extract<CheckedLine, { asset: "usdc" }>) {
  const u = plan.usdc!;
  return [
    ...["spl-token", "-C", cfg, "--program-id", TOKEN_PROGRAM, "transfer", "--owner", signer, "--fee-payer", signer],
    ...["--from", u.source, "--fund-recipient", "--allow-unfunded-recipient", "--with-memo", l.memo],
    ...[u.mint, usdcOf(BigInt(l.units)), l.wallet],
  ];
}
