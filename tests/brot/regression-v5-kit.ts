/**
 * Purpose: the regression proof's two worlds (QUESTION-FORMATS-SPEC 1.0.2 section 15, Sprint 45): one runs the program
 *          as deployed on devnet, the other this tree's devnet build. Each instruction is sent to both, and after each
 *          one the outcomes are compared (success, or the custom error), the events decoded and as raw bytes (every inner
 *          instruction: its program, its accounts by address, its data, its depth; and the return data), and every
 *          tracked account (bytes, lamports, owner, executable flag). Any difference throws. The captured layer builds
 *          its pair in `regression-v5-capture.ts`, the synthetic layer in `regression-v5-synthetic.ts`.
 * Version: 0.3.0 (Sprint 58: the three team acts reach the deployed ELF as it reads them, without `signer_entry`; 0.2.0, Sprint 45's
 *          fix round: raw event bytes compared, red team L-1; the capture's loading moved out)
 * Sprint:  45 (the regression proof); 58
 */
import { createHash } from "node:crypto";

import {
  appendTransactionMessageInstructions,
  createTransactionMessage,
  getCompiledTransactionMessageDecoder,
  getSignatureFromTransaction,
  pipe,
  setTransactionMessageFeePayerSigner,
  signTransactionMessageWithSigners,
  type Address,
  type Instruction,
} from "@solana/kit";
import { isFailedTransaction } from "@solana/kit-plugin-litesvm";

import { sentEvents } from "./sent-events";
import { setTime, type Client } from "./setup";

export type World = { client: Client; name: string };
/** The two worlds, and every address they are compared on (never a fee payer: each world has its own). */
export type Pair = { deployed: World; built: World; tracked: Set<string> };

const sha = (bytes: Uint8Array) => createHash("sha256").update(bytes).digest("hex");
const hex = (bytes: Uint8Array) => Buffer.from(bytes).toString("hex");
const plain = (value: unknown): unknown =>
  JSON.parse(JSON.stringify(value, (_, v) => (typeof v === "bigint" ? `${v}n` : v instanceof Uint8Array ? hex(v) : v)));

/** The same change applied to both worlds (the clock, a price update, a synthetic account a step needs). */
export function both(p: Pair, change: (client: Client) => void) {
  change(p.deployed.client);
  change(p.built.client);
}

/** One account as compared: whether it exists, its owner, lamports, executable flag and bytes. A program's own account
 * is compared without its bytes: the two worlds run different programs by design. */
function view(w: World, address: string) {
  const a = w.client.svm.getAccount(address as Address);
  if (!a.exists) return { exists: false };
  const data = a.executable ? "a program" : sha(a.data);
  return { exists: true, owner: a.programAddress, lamports: String(a.lamports), exec: a.executable, data };
}

/** Throws unless both worlds hold every tracked account alike. */
export function sameAccounts(p: Pair, label: string) {
  for (const address of p.tracked) {
    const [a, b] = [view(p.deployed, address), view(p.built, address)];
    if (JSON.stringify(a) !== JSON.stringify(b))
      throw new Error(`${label}: ${address} differs\n deployed ${JSON.stringify(a)}\n built    ${JSON.stringify(b)}`);
  }
}

export type Outcome =
  | { ok: true; events: { name: string; data: unknown }[]; raw: unknown; returned: unknown }
  | { ok: false; code: number | null; error: string };

/** Sends `ix` in `w`, paid by its own payer, and returns what the comparison reads of it. */
async function sendRaw(w: World, ix: Instruction): Promise<Outcome> {
  const message = pipe(
    createTransactionMessage({ version: 0 }),
    (m) => setTransactionMessageFeePayerSigner(w.client.payer, m),
    (m) => w.client.svm.setTransactionMessageLifetimeUsingLatestBlockhash(m),
    (m) => appendTransactionMessageInstructions([ix], m),
  );
  const tx = await signTransactionMessageWithSigners(message);
  const keys = getCompiledTransactionMessageDecoder().decode(tx.messageBytes).staticAccounts;
  const result = w.client.svm.sendTransaction(tx);
  w.client.svm.expireBlockhash();
  if (isFailedTransaction(result)) {
    const err = result.err() as { err?: () => unknown; toString(): string };
    const inner = err?.err?.() as { code?: unknown } | undefined;
    const code = typeof inner?.code === "number" ? inner.code : null;
    // The custom code, or the runtime's own error text with its account indexes (never a payer's address).
    return { ok: false, code, error: code === null ? String(err.toString()) : "" };
  }
  // Each world has its own payer at index 0: every account is named by address, the payer as "payer".
  const name = (i: number) => (i === 0 ? "payer" : keys[i]);
  const inner = result.innerInstructions();
  const raw = inner.map((list) =>
    list.map((ii) => {
      const c = ii.instruction();
      return { program: name(c.programIdIndex()), accounts: [...c.accounts()].map(name), data: hex(c.data()) };
    }),
  );
  const depth = inner.map((list) => list.map((ii) => ii.stackHeight()));
  const r = result.returnData();
  const returned = { program: hex(r.programId()), data: hex(r.data()) };
  const events = sentEvents(getSignatureFromTransaction(tx), keys, inner).map((e) => ({
    name: e.name,
    data: plain(e.data),
  }));
  return { ok: true, events, raw: { raw, depth }, returned };
}

/**
 * The deployed ELF predates Sprint 58's team-act lock: its `team_confirm_result`, `team_void_campaign` and `team_open_contest` (11 to 13)
 * take five accounts, so they reach it without the signer's Entry at slot 3. Delete this when the lock is the deployed build.
 */
export const asDeployed = (ix: Instruction): Instruction =>
  ix.data?.[0] !== undefined && ix.data[0] >= 11 && ix.data[0] <= 13 && ix.accounts?.length === 6
    ? { ...ix, accounts: ix.accounts.filter((_, i) => i !== 3) }
    : ix;

/** Sends `ix` to both worlds, then compares the outcomes and every tracked account; returns the deployed one's. */
export async function step(p: Pair, label: string, ix: Instruction): Promise<Outcome> {
  for (const meta of ix.accounts ?? []) p.tracked.add(meta.address);
  const [a, b] = [await sendRaw(p.deployed, asDeployed(ix)), await sendRaw(p.built, ix)];
  const [oa, ob] = [JSON.stringify(a), JSON.stringify(b)];
  if (oa !== ob) throw new Error(`${label}: the outcomes differ\n deployed ${oa}\n built    ${ob}`);
  sameAccounts(p, label);
  return a;
}

/** `step` that must succeed on both. */
export async function stepOk(p: Pair, label: string, ix: Instruction) {
  const sent = await step(p, label, ix);
  if (!sent.ok) throw new Error(`${label}: refused on both binaries (${sent.code ?? sent.error})`);
  return sent;
}

/** The clock of both worlds at `unix`, the slot kept. */
export const clockAt = (p: Pair, unix: bigint) => both(p, (client) => setTime(client, unix));
export const now = (p: Pair) => p.deployed.client.svm.getClock().unixTimestamp;
export const accountBytes = (p: Pair, address: string) => p.deployed.client.svm.getAccount(address as Address);
export const exists = (p: Pair, address: string) => accountBytes(p, address).exists;
