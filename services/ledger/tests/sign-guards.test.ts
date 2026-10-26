/**
 * Purpose: the signer's guards of the second fix round (Sprint 31; the red team's findings), no cluster, no key, no CLI:
 *          two runs of one plan at once on one machine send its lines once, the other refused by the plan's lock; a
 *          run interrupted mid-batch and started again at once is refused by the lock, and on another machine by the
 *          replay guard, which reads at `confirmed` and sees the line sent seconds ago; a superseded plan is refused
 *          (a later batch's funding, or an older, cancelled batch's line, since it was prepared), a top-up of its own
 *          batch is not; `--approved` must be the plan's digest; nothing is sent until the person types the
 *          confirmation, after the review of every line; and a CLI error that quotes a keyed URL is told redacted. The
 *          third round: a stranger's memo in a transaction touching the payer blocks nothing; a second file of the same
 *          batch finds the batch's lock; a confirmation typed after another machine ran the batch is refused by the
 *          checks run again under the lock; a send not confirmed stops the run.
 * Version: 0.2.0 (the third fix round)
 * Sprint:  31 (the payout pipeline)
 */
import { describe, expect, test } from "bun:test";
import type { SolanaRpc } from "@brot/sdk/read";

import { planDigest, sha256Of } from "../src/payouts/plan-file";
import { PROGRAMS } from "../src/payouts/programs";
import { recordPayouts } from "../src/payouts/routine";
import { AT, MULTISIG, OPS, PayerChain, SOL } from "./kit";
import { preparer, statement } from "./payout-kit";
import { BD1, BD2, fakeCli, newLockDir, NOW, sign, writtenBatch } from "./sign-kit";

const LOCKED = "already started on this machine";

/** Batch 1 cancelled unsent, batch 2 funded and written: both plans, on one chain. */
async function superseded() {
  const { chain, ledger, text } = await writtenBatch();
  await recordPayouts({ rpc: chain.rpc(), ledger, program: PROGRAMS.bd, payer: OPS, multisig: MULTISIG, cancel: 1 });
  const lines: [string, bigint][] = [
    [BD1, SOL],
    [BD2, SOL / 2n],
  ];
  const prepare = preparer(chain, ledger, PROGRAMS.bd, statement("bd", lines), OPS, { now: NOW });
  const dry = await prepare(true);
  chain.multisigTransfer(OPS, dry.plan.funding.requested, "brot-funding:bd:2");
  chain.balances.set(OPS, { lamports: 10n * SOL });
  return { chain, plan1: text, plan2: (await prepare(false, planDigest(dry.plan))).file!.text };
}

/** Each RPC call's commitment, as the signer asks it. */
function spied(chain: PayerChain) {
  const asked: string[] = [];
  const original = chain.rpc.bind(chain);
  chain.rpc = () => {
    const rpc = original() as unknown as Record<string, (...a: unknown[]) => unknown>;
    for (const name of ["getSignaturesForAddress", "getTransaction", "getBalance"]) {
      const call = rpc[name]!;
      rpc[name] = (...a: unknown[]) => (
        asked.push(`${name}:${(a[1] as { commitment?: string } | undefined)?.commitment}`),
        call(...a)
      );
    }
    return rpc as unknown as SolanaRpc;
  };
  return asked;
}

describe("the signer's guards", () => {
  test("two runs of one plan at once on one machine: its lines sent once, the other run refused by the lock", async () => {
    const { chain, text } = await writtenBatch();
    const [lockDir, cli] = [newLockDir(), fakeCli(chain)];
    let release!: () => void;
    const both = new Promise<void>((r) => (release = r));
    let asked = 0;
    const confirm = async () => ((asked += 1) === 2 && release(), await both, "send bd 1");
    const runs = [sign(chain, text, { lockDir, cli, confirm }), sign(chain, text, { lockDir, cli, confirm })];
    const settled = await Promise.allSettled(runs.map((r) => r.result));
    expect(settled.map((s) => s.status).sort()).toEqual(["fulfilled", "rejected"]);
    expect(String((settled.find((s) => s.status === "rejected") as PromiseRejectedResult).reason)).toContain(LOCKED);
    expect(cli.calls.map((c) => c.at(-3))).toEqual(["brot-bd:1:1", "brot-bd:1:2"]);
  });

  test("interrupted, then started again at once: the lock refuses; another machine, the replay guard at confirmed", async () => {
    const { chain, text } = await writtenBatch();
    const lockDir = newLockDir();
    const asked = spied(chain);
    const first = sign(chain, text, { lockDir, cli: fakeCli(chain, { interruptAt: 2 }) });
    await expect(first.result).rejects.toThrow("interrupted");
    expect(first.calls).toHaveLength(2); // line 1 landed; line 2's send was cut
    const again = sign(chain, text, { lockDir });
    await expect(again.result).rejects.toThrow(LOCKED);
    expect(again.calls).toEqual([]);
    const elsewhere = sign(chain, text, { lockDir: newLockDir() });
    await expect(elsewhere.result).rejects.toThrow("carries a line memo of batch 1");
    expect(elsewhere.calls).toEqual([]);
    expect(new Set(asked)).toEqual(
      new Set(["getSignaturesForAddress:confirmed", "getTransaction:confirmed", "getBalance:confirmed"]),
    );
  });

  test("a superseded plan: a later batch's funding, or an older batch's line, since it was prepared, refuses it", async () => {
    const { chain, plan1, plan2 } = await superseded();
    const one = sign(chain, plan1);
    await expect(one.result).rejects.toThrow("the multisig's funding of the later batch 2: this plan is superseded");
    chain.transfer(OPS, BD1, SOL, "brot-bd:1:1"); // plan 1 signed anyway, somewhere: its line is owed again in batch 2
    const two = sign(chain, plan2);
    await expect(two.result).rejects.toThrow("a line memo of the older batch 1");
    expect([one.calls, two.calls]).toEqual([[], []]);
    const { chain: c, text } = await writtenBatch();
    c.multisigTransfer(OPS, 1n, "brot-funding:bd:1"); // a top-up of its own batch
    expect(await sign(c, text).result).toEqual({ sent: 2, failed: [] });
  });

  test("the approved digest, the review of every line and the typed confirmation, before anything is sent", async () => {
    const { chain, text } = await writtenBatch();
    const wrong = sign(chain, text, { approved: "a".repeat(64) });
    await expect(wrong.result).rejects.toThrow("not the ones the multisig approved");
    const [printed, lockDir] = [[] as string[], newLockDir()];
    const declined = sign(chain, text, { lockDir, confirm: () => "yes", print: (l) => printed.push(l) });
    await expect(declined.result).rejects.toThrow("not confirmed: nothing sent");
    expect(declined.calls).toEqual([]);
    expect(printed).toContain(`  1  ${BD1}  1.000000000 SOL  memo brot-bd:1:1`);
    expect(printed).toContain(`  2  ${BD2}  0.500000000 SOL  memo brot-bd:1:2`);
    expect(printed).toContain("Batch total: 1.500000000 SOL.");
    expect(await sign(chain, text, { lockDir }).result).toEqual({ sent: 2, failed: [] }); // no lock was taken
  });

  test("a CLI error that quotes a keyed URL: the exit status and the message, the URL redacted", async () => {
    const { chain, text } = await writtenBatch();
    const printed: string[] = [];
    const error = "Error: RPC request error: https://rpc.test/?api-key=SECRET123 returned 429";
    const r = await sign(chain, text, { cli: fakeCli(chain, { failWith: error }), print: (l) => printed.push(l) })
      .result;
    expect(r.failed[0]).toContain("exit status 1: Error: RPC request error: <url redacted> returned 429");
    expect(JSON.stringify([r, printed])).not.toContain("SECRET123");
    const cut = fakeCli(chain);
    const down = sign(chain, text, {
      cli: {
        calls: cut.calls,
        run: (a) => (a[1] === "genesis-hash" ? { status: 1, stdout: "", stderr: error } : cut.run(a)),
      },
    });
    const refusal = String(await down.result.catch((e: unknown) => e));
    expect([refusal.includes("<url redacted>"), refusal.includes("SECRET123")]).toEqual([true, false]);
  });

  test("a stranger's memo touching the payer blocks nothing; the payer's and the vault's own still refuse", async () => {
    const { chain, text } = await writtenBatch();
    for (const memo of ["brot-funding:bd:999999", "brot-bd:x", "brot-bd:7:1"]) chain.transfer(AT("z"), OPS, 0n, memo);
    chain.multisigTransfer(OPS, 1n, "brot-funding:bd:9", AT("z")); // a later batch's funding, not from the vault
    expect(await sign(chain, text).result).toEqual({ sent: 2, failed: [] });
    // The payer's own line memo (the sends above) now refuses another machine's run of the same plan.
    await expect(sign(chain, text).result).rejects.toThrow("carries a line memo of batch 1");
  });

  test("the lock holds the batch, whatever file carries it, and the checks run again once it is held", async () => {
    const { chain, text } = await writtenBatch();
    const lockDir = newLockDir();
    expect(await sign(chain, text, { lockDir }).result).toEqual({ sent: 2, failed: [] });
    const refiled = JSON.stringify(JSON.parse(text)); // the same batch, another file: another SHA-256
    expect(sha256Of(refiled)).not.toBe(sha256Of(text));
    const again = sign(chain, refiled, { lockDir });
    await expect(again.result).rejects.toThrow(LOCKED);
    // Machine A waits at the prompt while machine B runs the batch to the end; A's confirmation then sends nothing.
    const { chain: c, text: t } = await writtenBatch();
    const b = fakeCli(c);
    const confirm = async () => (await sign(c, t, { cli: b }).result, "send bd 1");
    const a = sign(c, t, { confirm });
    await expect(a.result).rejects.toThrow("carries a line memo of batch 1");
    expect([a.calls, b.calls.length]).toEqual([[], 2]);
  });

  test("a send not confirmed stops the run: the lines after it are not sent", async () => {
    const { chain, text } = await writtenBatch();
    const cli = fakeCli(null); // its signatures never reach the chain
    const r = await sign(chain, text, { cli }).result;
    expect(r.sent).toBe(0);
    expect(r.failed).toEqual([
      expect.stringMatching(/^1 .* \(.* is not confirmed yet\)$/),
      expect.stringContaining("(not sent: the run stopped at line 1)"),
    ]);
    expect(cli.calls).toHaveLength(1);
  });
});
