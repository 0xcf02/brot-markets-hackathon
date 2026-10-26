/**
 * Purpose: the one signer of the payout plans (Sprint 31's fix round, the red team's high finding), no cluster, no key,
 *          no CLI: a written BD batch signed as data, each line one `solana transfer` with every value its own argument
 *          (the argv checked whole). Refused before anything is sent: a hostile value in every field of the plan
 *          (newlines, quotes, `$()`, backticks, `;`, NUL, overlong text) and an extra field; a SHA-256 other than the
 *          one given; a payer or amount changed after the digest; another cluster's genesis hash; a signer that is not
 *          the payer; a plan past its NOT_AFTER; a line memo of the program already in the payer's history since the
 *          plan was prepared (a replay); a funding that is not the vault's; an RPC URL that is not plain `https://` or a
 *          SIGNER that is not a Ledger URL or a plain absolute path. The lock, the approval digest, the typed
 *          confirmation, the superseded plans and the redacted CLI errors are sign-guards.test.ts's.
 * Version: 0.2.0 (the second fix round)
 * Sprint:  31 (the payout pipeline)
 */
import { describe, expect, test } from "bun:test";

import { AT, OPS, SOL } from "./kit";
import { BD1, BD2, ENV, fakeCli, sign, SIGNER, writtenBatch } from "./sign-kit";

const HOSTILE = ["x\nrm -rf ~", "'; id; '", "$(id)", "`id`", "a;b", "a\u0000b", "A".repeat(10_000)];
type Json = Record<string, unknown> & { lines: Record<string, unknown>[]; fundings: Record<string, unknown>[] };
const edit = (text: string, change: (j: Json) => void) => {
  const j = JSON.parse(text) as Json;
  change(j);
  return JSON.stringify(j);
};
const FIELDS: [string, (j: Json, v: unknown) => void][] = [
  ...["format", "program", "kind", "memo_prefix", "batch", "payer", "genesis", "statement", "as_of_slot"].map(
    (k): [string, (j: Json, v: unknown) => void] => [k, (j, v) => (j[k] = v)],
  ),
  ...["prepare_slot", "not_after", "needed_lamports", "total_lamports", "rent_min_lamports", "multisig"].map(
    (k): [string, (j: Json, v: unknown) => void] => [k, (j, v) => (j[k] = v)],
  ),
  ["funding_memo", (j, v) => (j.funding_memo = v)],
  ["lines_digest", (j, v) => (j.lines_digest = v)],
  ["fundings.0.signature", (j, v) => (j.fundings[0]!.signature = v)],
  ["fundings.0.lamports", (j, v) => (j.fundings[0]!.lamports = v)],
  ...["idx", "wallet", "memo", "asset", "lamports"].map((k): [string, (j: Json, v: unknown) => void] => [
    `lines.0.${k}`,
    (j, v) => (j.lines[0]![k] = v),
  ]),
  ["an extra field", (j, v) => (j.extra = v)],
  ["an extra line field", (j, v) => (j.lines[0]!.extra = v)],
];

describe("the signer", () => {
  test("a written batch: checked, then one transfer per line, each value its own argument", async () => {
    const { chain, text } = await writtenBatch();
    const { result, calls } = sign(chain, text);
    expect(await result).toEqual({ sent: 2, failed: [] });
    const head = [
      "solana",
      "transfer",
      "-C",
      expect.stringMatching(/cli\.yml$/),
      "--keypair",
      SIGNER,
      "--from",
      SIGNER,
    ];
    const tail = ["--fee-payer", SIGNER, "--allow-unfunded-recipient", "--with-memo"];
    expect(calls).toEqual([
      [...head, ...tail, "brot-bd:1:1", BD1, "1.000000000"],
      [...head, ...tail, "brot-bd:1:2", BD2, "0.500000000"],
    ]);
  });

  test("a hostile value in any field, or an extra field, is refused before anything is sent", async () => {
    const { chain, text } = await writtenBatch();
    for (const [field, set] of FIELDS)
      for (const value of HOSTILE) {
        const approved = (JSON.parse(text) as { lines_digest: string }).lines_digest;
        const { result, calls } = sign(
          chain,
          edit(text, (j) => set(j, value)),
          { approved },
        );
        await expect(result, `${field} = ${JSON.stringify(value).slice(0, 20)}`).rejects.toThrow(
          /the plan's .*: nothing sent/,
        );
        expect(calls).toEqual([]);
      }
  });

  test("a changed plan, another cluster or signer, a late plan, a replay, an unfunded batch: refused", async () => {
    const { chain, text } = await writtenBatch();
    const refused = async (attempt: ReturnType<typeof sign>, reason: string) => {
      await expect(attempt.result).rejects.toThrow(reason);
      expect(attempt.calls).toEqual([]);
    };
    await refused(sign(chain, text, { sha256: "0".repeat(64) }), "SHA-256 is not the one given");
    await refused(
      sign(
        chain,
        edit(text, (j) => (j.payer = AT("q"))),
      ),
      "lines_digest does not match",
    );
    await refused(
      sign(
        chain,
        edit(text, (j) => (j.lines[0]!.lamports = `${2n * SOL}`)),
      ),
      "the plan's",
    );
    await refused(sign(chain, text, { cli: fakeCli(chain, { genesis: AT("g") }) }), "not the cluster this plan");
    await refused(sign(chain, text, { cli: fakeCli(chain, { payer: AT("q") }) }), "SIGNER is not the plan's payer");
    const stranger = chain.transfer(AT("z"), OPS, 9n * SOL, "brot-funding:bd:1");
    await refused(
      sign(
        chain,
        edit(text, (j) => (j.fundings = [{ signature: stranger, lamports: `${9n * SOL}` }])),
      ),
      "below",
    );
    const late = JSON.parse(text).not_after as number;
    chain.unixTime = BigInt(late) + 1n;
    await refused(sign(chain, text), "NOT_AFTER");
    chain.unixTime = BigInt(late) - 10n;
    for (const memo of ["brot-bd:1:2", "brot-bd:7:1", "brot-bd:x"]) {
      const { chain: c, text: t } = await writtenBatch();
      c.transfer(OPS, BD1, 1n, memo);
      await refused(sign(c, t), "carries a line memo");
    }
  });

  test("the RPC URL and SIGNER from the environment: plain https and a Ledger or an absolute path only", async () => {
    const { chain, text } = await writtenBatch();
    const bad = [
      { PAYOUTS_RPC_URL: "http://rpc.test/" },
      { PAYOUTS_RPC_URL: "https://rpc.test/$(id)" },
      { PAYOUTS_RPC_URL: "https://rpc.test/a b" },
      { PAYOUTS_RPC_URL: "https://rpc.test/'x" },
      { SIGNER: "usb://ledger;id" },
      { SIGNER: "ops.json" },
      { SIGNER: "/tmp/a b" },
      { SIGNER: "/tmp/$(id)" },
      { SIGNER: "/tmp/a\nb" },
    ];
    for (const change of bad) {
      const { result, calls } = sign(chain, text, { env: { ...ENV, ...change } });
      await expect(result).rejects.toThrow(/must be/);
      expect(calls).toEqual([]);
    }
  });
});
