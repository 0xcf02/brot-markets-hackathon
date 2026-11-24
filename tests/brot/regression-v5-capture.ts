/**
 * Purpose: the regression proof's captured layer (QUESTION-FORMATS-SPEC 1.0.2 section 15, Sprint 45): a capture
 *          (tests/fixtures/campaigns-v5.json, each account a `campaigns-v5-<address>.bin`) checked against its hashes,
 *          the deployed ELF its ProgramData holds, and the pair of worlds loaded with it at the capture's slot, time and
 *          devnet rent. Two capture sets since Sprint 48: the latest and the one before it (`previous-campaigns-v5`),
 *          which a new capture keeps (scripts/capture-fixtures-campaigns-sets.ts). Whether the deployed ELF predates
 *          P-1 (and so ignores its byte) is read from a list of known hashes, so the P-1 guard and the byte-0 check hold
 *          on any capture, one taken after the upgrade included.
 * Version: 0.2.0 (Sprint 48: the two capture sets, Sprint 47's open item; 0.1.0, split out of `regression-v5-kit.ts`
 *          in Sprint 45's fix round)
 * Sprint:  45 (the regression proof); 48. A later sprint re-runs it on a fresh capture (scripts/capture-fixtures-campaigns.ts).
 */
import { createHash } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";

import { createClient, lamports, type Address } from "@solana/kit";
import { litesvm } from "@solana/kit-plugin-litesvm";
import { generatedSigner } from "@solana/kit-plugin-signer";
import { Rent } from "litesvm";

import * as P from "./program";
import type { Pair, World } from "./regression-v5-kit";
import { setTime } from "./setup";

const DIR = "tests/fixtures";
/** Read for the world's clock, rent and program, never written as accounts or compared. */
const SYSVARS = ["clock", "rent", "program-data"];
/** The devnet ELFs known to predate P-1, which never read offset 765 (the release of 2026-11-12, slot 521,322,055). */
export const PRE_P1_ELFS = ["efd38c73232d8f40011588f58f7a993faebef34d680024a88b4ebaa421c9a827"];
/** The capture sets, newest first, as scripts/capture-fixtures-campaigns-sets.ts writes them. */
export const CAPTURE_SETS = [
  { name: "latest", prefix: "campaigns-v5-", record: "campaigns-v5.json" },
  { name: "previous", prefix: "previous-campaigns-v5-", record: "previous-campaigns-v5.json" },
] as const;
export type CaptureSet = (typeof CAPTURE_SETS)[number];
const [LATEST] = CAPTURE_SETS;

type Entry = { role: string; owner: string; lamports: string; executable: boolean; length: number; sha256: string };
export type CapturedCampaign = { address: string; kind: number; status: number; currency: number; p1Byte?: number };
export type Capture = {
  set: CaptureSet;
  slot: number;
  rpc: string;
  clock: { slot: string; unixTimestamp: string };
  program: { id: string; programData: string; programDataSha256: string; programDataLength: number };
  deployed: { slot: string; sha256: string; length: number };
  campaigns: CapturedCampaign[];
  accounts: Record<string, Entry>;
};

const sha = (bytes: Uint8Array) => createHash("sha256").update(bytes).digest("hex");
export const capture = (set: CaptureSet = LATEST): Capture => ({
  ...JSON.parse(readFileSync(`${DIR}/${set.record}`, "utf8")),
  set,
});
/** Every capture set on disk, newest first. A previous set without the latest is a capture stopped half-way: it fails
 *  loudly rather than run the older set alone (diff audit I-5). */
export function captures(): Capture[] {
  const sets = CAPTURE_SETS.filter((s) => existsSync(`${DIR}/${s.record}`));
  if (sets.length > 0 && sets[0] !== LATEST) throw new Error("a previous capture set without the latest one");
  return sets.map((s) => capture(s));
}
/** An account's bytes in `set`. A file the previous set shares byte for byte with the latest is kept once, under the
 *  latest's name; `unverified` still holds it to the previous record's hash. */
export function bytesOf(address: string, set: CaptureSet = LATEST) {
  const own = `${DIR}/${set.prefix}${address}.bin`;
  return new Uint8Array(readFileSync(existsSync(own) ? own : `${DIR}/${LATEST.prefix}${address}.bin`));
}
/** The ELF the captured ProgramData holds after its 45-byte header, as long as the capture measured it. */
export const deployedElf = (c: Capture) => bytesOf(c.program.programData, c.set).subarray(45, 45 + c.deployed.length);
/** Whether the deployed program is one known to ignore P-1's byte. */
export const deployedPredatesP1 = (c: Capture) => PRE_P1_ELFS.includes(c.deployed.sha256);

/** Every captured file is the one its record hashes, the ProgramData's ELF included; returns what disagrees. */
export function unverified(c: Capture): string[] {
  const bad = Object.entries(c.accounts).filter(([address, e]) => {
    const data = bytesOf(address, c.set);
    return data.length !== e.length || sha(data) !== e.sha256;
  });
  const elf = deployedElf(c);
  const elfBad = sha(elf) === c.deployed.sha256 && elf.length === c.deployed.length ? [] : ["the deployed ELF"];
  return [...bad.map(([address]) => address), ...elfBad];
}

/** A world at the capture's slot and time, `binary` loaded at the program's id and every captured account written. */
async function worldOf(c: Capture, name: string, binary: Uint8Array): Promise<World> {
  const client = await createClient().use(generatedSigner()).use(litesvm());
  client.svm.addProgram(P.PROGRAM_ID, binary);
  client.svm.warpToSlot(BigInt(c.clock.slot));
  setTime(client, BigInt(c.clock.unixTimestamp));
  // Devnet's rent (SIMD-0194: lamports per byte, the threshold folded in), not LiteSVM's default: a vault holds it.
  const rent = Buffer.from(
    bytesOf(
      Object.keys(c.accounts).find((a) => c.accounts[a]!.role === "rent")!,
      c.set,
    ),
  );
  client.svm.setRent(new Rent(rent.readBigUInt64LE(0), rent.readDoubleLE(8), rent[16]!));
  client.svm.airdrop(client.payer.address, lamports(1_000n * P.SOL));
  for (const [address, e] of Object.entries(c.accounts)) {
    if (SYSVARS.includes(e.role)) continue;
    const data = bytesOf(address, c.set);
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

/** The deployed ELF's world and this tree's build's, both loaded with the capture. */
export async function pairOf(c: Capture): Promise<Pair> {
  const deployed = await worldOf(c, "deployed", deployedElf(c));
  const built = await worldOf(c, "built", new Uint8Array(readFileSync(P.PROGRAM_SO)));
  const tracked = new Set(Object.keys(c.accounts).filter((a) => !SYSVARS.includes(c.accounts[a]!.role)));
  return { deployed, built, tracked };
}
