/**
 * Purpose: how the payout signer drives the Solana CLI (Sprint 31's fix rounds; scripts/payouts/sign.ts): each call
 *          spawned with every value its own argument (no shell ever reads a plan's text), its stdout and stderr both
 *          captured, never passed through, since a CLI error can quote the RPC URL and its key (the second round's
 *          low finding): a failure is told by its exit status and its last stderr line with every URL redacted. The RPC
 *          URL and SIGNER from the environment, each checked against a plain pattern and never printed. And a send
 *          confirmed before the next one: the signature the CLI printed, then its status at `confirmed` (no error),
 *          polled a few times; a send that is not confirmed stops the run.
 * Version: 0.1.0 (the second fix round)
 * Sprint:  31 (the payout pipeline)
 */
import type { SolanaRpc } from "@brot/sdk/read";
import { signature as toSignature } from "@solana/kit";

import { UsageError, type Env } from "./common";

export type Runner = (argv: readonly string[]) => { status: number; stdout: string; stderr: string };

/** The CLI, each value its own argument; stdout and stderr captured, never shown as they are. */
export const cliRunner: Runner = (argv) => {
  const r = Bun.spawnSync([...argv], { stdout: "pipe", stderr: "pipe", stdin: "inherit" });
  return { status: r.exitCode ?? 1, stdout: r.stdout.toString(), stderr: r.stderr.toString() };
};

/** Any URL in `text` replaced, whatever its scheme, so no key it carries reaches the terminal. */
export const redact = (text: string) =>
  text.replace(/[A-Za-z][A-Za-z0-9+.-]*:\/\/[^\s'"`<>]+/g, "<url redacted>").replace(/[\u0000-\u001f]+/g, " ");

/** A failed call told safely: its exit status and its last stderr line, URLs redacted. */
export const failureOf = (r: { status: number; stderr: string }) => {
  const last = r.stderr.trim().split("\n").at(-1) ?? "";
  return `exit status ${r.status}${last ? `: ${redact(last).slice(0, 300)}` : ""}`;
};

const RPC = /^https:\/\/[A-Za-z0-9.-]+(:\d{1,5})?(\/[A-Za-z0-9._~/%+=&?-]*)?$/;
const SIGNER = /^(usb:\/\/ledger(\?key=\d{1,4}(\/\d{1,4}){0,3})?|\/[A-Za-z0-9._/-]{1,255})$/;

/** The RPC URL and SIGNER from the environment, each checked; their values are never printed. */
export function signerSettings(env: Env, read: (path: string) => string) {
  const file = env.PAYOUTS_RPC_URL_FILE?.trim();
  const rpcUrl = file ? read(file).trim() : (env.PAYOUTS_RPC_URL?.trim() ?? "");
  if (!RPC.test(rpcUrl))
    throw new UsageError("the RPC URL must be https:// with plain characters (PAYOUTS_RPC_URL_FILE)");
  const signer = env.SIGNER?.trim() ?? "";
  if (!SIGNER.test(signer))
    throw new UsageError("SIGNER must be usb://ledger[?key=…] or an absolute path of plain characters");
  return { rpcUrl, signer };
}

export type Sent = { ok: true; signature: string } | { ok: false; detail: string };

/** One send through the CLI, then its signature confirmed at `confirmed` before the caller sends the next. */
export async function sendConfirmed(
  rpc: SolanaRpc,
  run: Runner,
  argv: readonly string[],
  o: { attempts?: number; wait?: () => Promise<void> } = {},
): Promise<Sent> {
  const r = run(argv);
  if (r.status !== 0) return { ok: false, detail: failureOf(r) };
  const found = /[Ss]ignature"?:\s*"?([1-9A-HJ-NP-Za-km-z]{64,88})\b/.exec(r.stdout);
  if (!found) return { ok: false, detail: "the CLI printed no signature" };
  const signature = found[1]!;
  const wait = o.wait ?? (() => Bun.sleep(1_000));
  for (let i = 0; i < (o.attempts ?? 30); i += 1) {
    const { value } = await rpc.getSignatureStatuses([toSignature(signature)]).send();
    const s = value[0] as { err: unknown; confirmationStatus?: string | null } | null;
    if (s && s.err !== null) return { ok: false, detail: `${signature} failed on-chain` };
    if (s && (s.confirmationStatus === "confirmed" || s.confirmationStatus === "finalized"))
      return { ok: true, signature };
    await wait();
  }
  return { ok: false, detail: `${signature} is not confirmed yet` };
}
