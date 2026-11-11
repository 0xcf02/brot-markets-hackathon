/**
 * Purpose: the signer's USDC part (Sprint 31's fix round, decision D: the BD's fixed pay paid directly in USDC), no
 *          cluster, no key, no CLI: a written batch with a fixed pay signed as one `solana transfer` and one
 *          `spl-token transfer` (the source the payer's own account, the receiving account created only when missing,
 *          the memo), each value its own argument. Refused before anything is sent: a hostile value in every field of
 *          the USDC part and of the USDC line; a mint other than the cluster's configured one; a token account that is
 *          not the wallet's associated account (even with the digest recomputed); a source that is not the payer's own
 *          account; a receiving account address holding another account; a wallet that is a token account; a payer
 *          holding less USDC than the plan pays.
 * Version: 0.1.0 (the fix round, decision D)
 * Sprint:  31 (the payout pipeline)
 */
import { describe, expect, test } from "bun:test";

import { linesDigest } from "../src/payouts/plan-file";
import { ataOf, TOKEN_PROGRAM } from "../src/payouts/usdc";
import { AT, MINT, OPS, tokenAccountBytes } from "./kit";
import { BD1, ENV, FIXED, sign, SIGNER, writtenBatch } from "./sign-kit";

type Line = Record<string, string | number | boolean>;
type Json = Record<string, unknown> & { lines: Line[]; usdc: Record<string, unknown> & { fundings: Line[] } };
const HOSTILE = ["x\nrm -rf ~", "'; id; '", "$(id)", "`id`", "a;b", "a\u0000b", "A".repeat(10_000), 7, true];

/** Edits the plan, then recomputes its digest as prepare would, so only the signer's own checks can refuse it. */
const edit = (text: string, change: (j: Json) => void, redigest = false) => {
  const j = JSON.parse(text) as Json;
  change(j);
  if (redigest)
    j.lines_digest = linesDigest(
      j.program as string,
      j.batch as number,
      j.payer as string,
      j.lines.map((l) =>
        l.asset === "usdc"
          ? {
              idx: l.idx as number,
              wallet: `${l.wallet}`,
              asset: "usdc",
              units: `${l.units}`,
              mint: `${j.usdc.mint}`,
              token_account: `${l.token_account}`,
            }
          : { idx: l.idx as number, wallet: `${l.wallet}`, lamports: `${l.lamports}` },
      ),
    );
  return JSON.stringify(j);
};

describe("the signer's USDC part", () => {
  test("the fixed pay: one spl-token transfer from the payer's own account, each value its own argument", async () => {
    const { chain, text, source } = await writtenBatch(true);
    const { result, calls } = sign(chain, text);
    expect(await result).toEqual({ sent: 2, failed: [] });
    expect(calls[1]).toEqual([
      ...["spl-token", "-C", expect.stringMatching(/cli\.yml$/), "--program-id", TOKEN_PROGRAM, "transfer"],
      ...["--owner", SIGNER, "--fee-payer", SIGNER, "--from", source, "--fund-recipient", "--allow-unfunded-recipient"],
      ...["--with-memo", "brot-bd:1:2", MINT, "1000.000000", BD1],
    ]);
  });

  test("a hostile value in any USDC field is refused before anything is sent", async () => {
    const { chain, text } = await writtenBatch(true);
    const fields: [string, (j: Json, v: unknown) => void][] = [
      ...["mint", "decimals", "source", "total_units", "extra"].map((k): [string, (j: Json, v: unknown) => void] => [
        `usdc.${k}`,
        (j, v) => (j.usdc[k] = v),
      ]),
      ["usdc.fundings.0.signature", (j, v) => (j.usdc.fundings[0]!.signature = v as string)],
      ["usdc.fundings.0.units", (j, v) => (j.usdc.fundings[0]!.units = v as string)],
      ...["units", "token_account", "create_ata", "wallet", "memo"].map(
        (k): [string, (j: Json, v: unknown) => void] => [`lines.1.${k}`, (j, v) => (j.lines[1]![k] = v as string)],
      ),
    ];
    for (const [field, set] of fields)
      for (const value of HOSTILE) {
        if (field === "lines.1.create_ata" && typeof value === "boolean") continue;
        const { result, calls } = sign(
          chain,
          edit(text, (j) => set(j, value)),
        );
        await expect(result, `${field} = ${String(value).slice(0, 20)}`).rejects.toThrow(/the plan's .*: nothing sent/);
        expect(calls).toEqual([]);
      }
  });

  test("a wrong mint, a wrong token account, a wrong source, a foreign account, too little USDC: refused", async () => {
    const refused = async (attempt: ReturnType<typeof sign>, reason: string) => {
      await expect(attempt.result).rejects.toThrow(reason);
      expect(attempt.calls).toEqual([]);
    };
    const { chain, text, source } = await writtenBatch(true);
    await refused(
      sign(chain, text, { env: { ...ENV, PAYOUTS_USDC_MINT: AT("m") } }),
      "not the cluster's configured mint",
    );
    await refused(
      sign(chain, text, { env: { SIGNER, PAYOUTS_RPC_URL: ENV.PAYOUTS_RPC_URL } }),
      "no USDC mint is configured",
    );
    await refused(
      sign(
        chain,
        edit(text, (j) => (j.lines[1]!.token_account = AT("t")), true),
      ),
      "not its wallet's associated token account",
    );
    await refused(
      sign(
        chain,
        edit(text, (j) => (j.usdc.source = AT("s"))),
      ),
      "is not the payer's own account",
    );
    chain.balances.set(source!, { lamports: 1n, owner: TOKEN_PROGRAM, data: tokenAccountBytes(MINT, AT("z"), FIXED) });
    await refused(sign(chain, text), "missing or is not its own account");
    chain.balances.set(source!, { lamports: 1n, owner: TOKEN_PROGRAM, data: tokenAccountBytes(MINT, OPS, FIXED - 1n) });
    await refused(sign(chain, text), "below the plan's 1000.000000");
    chain.balances.set(source!, { lamports: 1n, owner: TOKEN_PROGRAM, data: tokenAccountBytes(MINT, OPS, FIXED) });
    const ata = await ataOf(BD1, MINT);
    chain.balances.set(ata, { lamports: 1n, owner: TOKEN_PROGRAM, data: tokenAccountBytes(AT("m"), BD1, 0n) });
    await refused(sign(chain, text), "token account holds another account");
    chain.balances.delete(ata);
    chain.balances.set(BD1, { lamports: 1n, owner: TOKEN_PROGRAM, data: tokenAccountBytes(MINT, AT("z"), 0n) });
    await refused(sign(chain, text), "wallet is a token account");
  });
});
