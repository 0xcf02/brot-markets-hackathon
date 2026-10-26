/**
 * Purpose: a batch's signing file, as data (Sprint 31's fix round, the red team's high finding): one JSON plan per
 *          batch, for every program, which no shell ever runs. A transfer program's plan is read by the one committed
 *          signer, `scripts/payouts/sign.ts`, which checks every field (plan-check.ts) before any send and passes each
 *          value to the Solana CLI as its own argument; a voucher batch's plan is the team panel's to sign (Sprint 33).
 *          The plan names the program, its memo prefix and kind, the batch, the payer, the cluster's genesis hash, the
 *          statement and slot it pays from, the slot it was prepared at (the signer reads the payer's history back to
 *          it), a NOT_AFTER time, what the payer must hold, the SOL lines' total, the funding's memo, the digest of the
 *          lines (what the dry run showed and `prepare --approved` must repeat), the payer's own minimum, the multisig
 *          vault and each of its funding transfers under the batch's memo (the signer reads them back on-chain), and
 *          each line with its own memo and asset. A batch with the BD's fixed pay (decision D) adds its `usdc` part: the
 *          mint, its decimals, the payer's source token account, the USDC total and the vault's USDC fundings; each
 *          USDC line names its receiving token account and whether the transaction creates it. The signer derives
 *          each token account again and refuses one that differs. The file's SHA-256 is stored with the batch and
 *          printed, for the signer to give back.
 * Version: 0.1.0 (the fix round: data, not a script; the USDC part)
 * Sprint:  31 (the payout pipeline)
 */
import { createHash } from "node:crypto";

import { canonical } from "../records";
import type { Plan } from "./plan";
import { memoOf } from "./programs";
import { USDC_DECIMALS } from "./usdc";

export const PLAN_FORMAT = "brot-payout-plan/1";

export const planFileName = (plan: Pick<Plan, "program" | "batch">) => `${plan.program.name}-batch-${plan.batch}.json`;

/** A line as the digest sees it: a SOL line by its lamports (and a voucher's nonce), a USDC line by units and mint. */
export type DigestLine =
  | { idx: number; wallet: string; lamports: string; nonce?: string }
  | { idx: number; wallet: string; asset: "usdc"; units: string; mint: string; token_account: string };

/** The digest of what a batch pays: the program, the batch, the payer and each line. */
export function linesDigest(program: string, batch: number, payer: string, lines: readonly DigestLine[]): string {
  return createHash("sha256").update(canonical({ program, batch, payer, lines })).digest("hex");
}

const digestLines = (plan: Plan): DigestLine[] =>
  plan.send.map((l) =>
    l.asset === "usdc"
      ? {
          ...{ idx: l.idx, wallet: l.wallet, asset: "usdc" as const, units: l.amount.toString() },
          ...{ mint: plan.funding.usdc!.mint, token_account: l.tokenAccount! },
        }
      : {
          ...{ idx: l.idx, wallet: l.wallet, lamports: l.amount.toString() },
          ...(l.nonce === null ? {} : { nonce: l.nonce.toString() }),
        },
  );

/** The digest of a planned batch's lines. */
export const planDigest = (plan: Plan) => linesDigest(plan.program.name, plan.batch, plan.payer, digestLines(plan));

const signed = (f: { signature: string; lamports: bigint }[]) =>
  f.map((x) => ({ signature: x.signature, lamports: x.lamports.toString() }));

/** The plan file's text: JSON, one key per field, in a fixed order. */
export function planFile(plan: Plan): string {
  const p = plan.program;
  const u = plan.funding.usdc;
  return `${JSON.stringify(
    {
      ...{ format: PLAN_FORMAT, program: p.name, kind: p.kind, memo_prefix: p.memoPrefix, batch: plan.batch },
      ...{ payer: plan.payer, genesis: plan.genesis, statement: plan.statement, as_of_slot: plan.asOfSlot },
      ...{ prepare_slot: plan.prepareSlot.toString(), not_after: plan.notAfter },
      ...{ needed_lamports: plan.needed.toString(), total_lamports: plan.total.toString() },
      ...{ rent_min_lamports: plan.rentMin.toString(), multisig: plan.funding.multisig },
      ...{ funding_memo: plan.funding.memo, lines_digest: planDigest(plan) },
      fundings: signed(plan.funding.fundings),
      ...(u === null
        ? {}
        : {
            usdc: {
              ...{ mint: u.mint, decimals: USDC_DECIMALS, source: u.source, total_units: u.total.toString() },
              fundings: u.fundings.map((x) => ({ signature: x.signature, units: x.lamports.toString() })),
            },
          }),
      lines: plan.send.map((l) => {
        const head = { idx: l.idx, wallet: l.wallet, memo: memoOf(p, plan.batch, l.idx) };
        if (l.asset === "usdc")
          return {
            ...head,
            ...{ asset: "usdc", units: l.amount.toString(), token_account: l.tokenAccount, create_ata: l.createAta },
          };
        return {
          ...{ ...head, asset: "sol", lamports: l.amount.toString() },
          ...(l.nonce === null ? {} : { nonce: l.nonce.toString(), voucher: l.voucher }),
        };
      }),
    },
    null,
    2,
  )}\n`;
}

/** The SHA-256 of a plan file's bytes, in hex. */
export const sha256Of = (text: string | Uint8Array) => createHash("sha256").update(text).digest("hex");
