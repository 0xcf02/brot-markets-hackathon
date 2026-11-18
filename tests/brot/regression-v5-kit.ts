/**
 * Purpose: the regression proof's machinery (QUESTION-FORMATS-SPEC 1.0.2 section 15, Sprint 45): the capture
 *          (tests/fixtures/campaigns-v5.json, each account a `campaigns-v5-<address>.bin`) checked against its hashes,
 *          two LiteSVM worlds loaded with it (one runs the program as deployed on devnet, the ELF its captured
 *          ProgramData holds; the other the devnet build of this tree), each instruction sent to both, and after each
 *          one the results, the events and every tracked account (bytes, lamports, owner) compared. Any difference
 *          throws.
 * Version: 0.1.0
 * Sprint:  45 (the regression proof). A later sprint re-runs it on a fresh capture (scripts/capture-fixtures-campaigns.ts).
 */
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";

import { createClient, lamports, type Address, type Instruction } from "@solana/kit";
import { litesvm } from "@solana/kit-plugin-litesvm";
import { generatedSigner } from "@solana/kit-plugin-signer";
import { Rent } from "litesvm";

import * as P from "./program";
import { send, setTime, type Client, type Sent } from "./setup";

const DIR = "tests/fixtures";
/** Read for the world's clock, rent and program, never written as accounts or compared. */
const SYSVARS = ["clock", "rent", "program-data"];
type Entry = { role: string; owner: string; lamports: string; executable: boolean; length: number; sha256: string };
export type Capture = {
  slot: number;
  rpc: string;
  clock: { slot: string; unixTimestamp: string };
  program: { id: string; programData: string; programDataSha256: string; programDataLength: number };
  deployed: { slot: string; sha256: string; length: number };
  campaigns: { address: string; kind: number; status: number; currency: number }[];
  accounts: Record<string, Entry>;
};

const sha = (bytes: Uint8Array) => createHash("sha256").update(bytes).digest("hex");
export const capture = (): Capture => JSON.parse(readFileSync(`${DIR}/campaigns-v5.json`, "utf8"));
export const bytesOf = (address: string) => new Uint8Array(readFileSync(`${DIR}/campaigns-v5-${address}.bin`));
/** The ELF the captured ProgramData holds after its 45-byte header, as long as the capture measured it. */
const deployedElf = (c: Capture) => bytesOf(c.program.programData).subarray(45, 45 + c.deployed.length);

/** Every captured file is the one its record hashes, the ProgramData's ELF included; returns what disagrees. */
export function unverified(c: Capture): string[] {
  const bad = Object.entries(c.accounts).filter(([address, e]) => {
    const data = bytesOf(address);
    return data.length !== e.length || sha(data) !== e.sha256;
  });
  const elf = deployedElf(c);
  const elfBad = sha(elf) === c.deployed.sha256 && elf.length === c.deployed.length ? [] : ["the deployed ELF"];
  return [...bad.map(([address]) => address), ...elfBad];
}

export type World = { client: Client; name: string };

/** A world at the capture's slot and time, `binary` loaded at the program's id and every captured account written. */
export async function worldOf(c: Capture, name: string, binary: Uint8Array): Promise<World> {
  const client = await createClient().use(generatedSigner()).use(litesvm());
  client.svm.addProgram(P.PROGRAM_ID, binary);
  client.svm.warpToSlot(BigInt(c.clock.slot));
  setTime(client, BigInt(c.clock.unixTimestamp));
  // Devnet's rent (SIMD-0194: lamports per byte, the threshold folded in), not LiteSVM's default: a vault holds it.
  const rent = Buffer.from(bytesOf(Object.keys(c.accounts).find((a) => c.accounts[a]!.role === "rent")!));
  client.svm.setRent(new Rent(rent.readBigUInt64LE(0), rent.readDoubleLE(8), rent[16]!));
  client.svm.airdrop(client.payer.address, lamports(1_000n * P.SOL));
  for (const [address, e] of Object.entries(c.accounts)) {
    if (SYSVARS.includes(e.role)) continue;
    const data = bytesOf(address);
    client.svm.setAccount({
      address: address as Address,
      data,
      executable: e.executable,
      lamports: lamports(BigInt(e.lamports)),
      programAddress: e.owner as Address,
      space: BigInt(data.length),
    });
  }
  return { client, name };
}

/** The two worlds: the deployed bytes and this tree's devnet build, and every address they are compared on. */
export type Pair = { deployed: World; built: World; tracked: Set<string> };

export async function pairOf(c: Capture): Promise<Pair> {
  const deployed = await worldOf(c, "deployed", deployedElf(c));
  const built = await worldOf(c, "built", new Uint8Array(readFileSync(P.PROGRAM_SO)));
  const tracked = new Set(Object.keys(c.accounts).filter((a) => !SYSVARS.includes(c.accounts[a]!.role)));
  return { deployed, built, tracked };
}

/** The same change applied to both worlds (the clock, a synthetic account a step needs). */
export function both(p: Pair, change: (client: Client) => void) {
  change(p.deployed.client);
  change(p.built.client);
}

const plain = (value: unknown): unknown =>
  JSON.parse(JSON.stringify(value, (_, v) => (typeof v === "bigint" ? `${v}n` : v instanceof Uint8Array ? [...v] : v)));

/** One account as compared: whether it exists, its owner, lamports, executable flag and bytes. */
function view(w: World, address: string) {
  const a = w.client.svm.getAccount(address as Address);
  if (!a.exists) return { exists: false };
  return { exists: true, owner: a.programAddress, lamports: String(a.lamports), exec: a.executable, data: sha(a.data) };
}

/** Throws unless both worlds hold every tracked account alike. */
export function sameAccounts(p: Pair, label: string) {
  for (const address of p.tracked) {
    const [a, b] = [view(p.deployed, address), view(p.built, address)];
    if (JSON.stringify(a) !== JSON.stringify(b))
      throw new Error(`${label}: ${address} differs\n deployed ${JSON.stringify(a)}\n built    ${JSON.stringify(b)}`);
  }
}

/** What a step did, as compared: success or the custom error code, and the events with their data. */
const outcome = (s: Sent) =>
  s.ok ? { ok: true, events: plain(s.events) } : { ok: false, code: s.code, error: s.code === null ? s.error : "" };

/** Sends `ix` to both worlds, then compares the outcomes and every tracked account; returns the deployed one's. */
export async function step(p: Pair, label: string, ix: Instruction): Promise<Sent> {
  for (const meta of ix.accounts ?? []) p.tracked.add(meta.address);
  const [a, b] = [await send(p.deployed, [ix]), await send(p.built, [ix])];
  const [oa, ob] = [JSON.stringify(outcome(a)), JSON.stringify(outcome(b))];
  if (oa !== ob) throw new Error(`${label}: the outcomes differ\n deployed ${oa}\n built    ${ob}`);
  sameAccounts(p, label);
  return a;
}

/** `step` that must succeed on both. */
export async function stepOk(p: Pair, label: string, ix: Instruction): Promise<Extract<Sent, { ok: true }>> {
  const sent = await step(p, label, ix);
  if (!sent.ok) throw new Error(`${label}: refused on both binaries (${sent.error})\n${sent.logs.join("\n")}`);
  return sent;
}

/** The clock of both worlds at `unix`, the slot kept. */
export const clockAt = (p: Pair, unix: bigint) => both(p, (client) => setTime(client, unix));
export const accountBytes = (p: Pair, address: string) => p.deployed.client.svm.getAccount(address as Address);
