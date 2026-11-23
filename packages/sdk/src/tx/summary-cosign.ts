/**
 * Purpose: the second signer of a co-created opening reads the summary too (V5-PROGRAM-SPEC section 5.14, path B;
 *          Sprint 37b). The KOL signs bytes another wallet built and pays for, so its summary is trusted only for the
 *          one shape path B builds, failing closed on anything else (the fix round, red team 1 and diff-audit DA-01):
 *          the fee payer's co-signing nonce advanced first, then compute-budget instructions only, then exactly one
 *          opening of this program whose creator is the fee payer and whose co-creator is this wallet, signing
 *          read-only in its slot and in no other slot of any instruction. A read-only signature may still authorise
 *          another act of this program (a cancel, a team act), so only this shape is ever offered for signing.
 * Version: 0.1.1 (Sprint 43: the co-creator after a pool-price opening's four accounts; 0.1.0, the fix round: the
 *          shape, not only the signer's role)
 * Sprint:  37b (the co-creator opening, switched off); 43
 */
import { AccountRole, type Address, type Instruction } from "@solana/kit";

import idl from "../idl/brot_markets.json";
import {
  BrotMarketsInstruction as B,
  identifyBrotMarketsInstruction,
  parseBrotMarketsInstruction,
} from "../idl/generated/programs";
import { PROGRAM_ID, SYSTEM_PROGRAM_ID } from "../read/constants";
import { COMPUTE_BUDGET_PROGRAM_ID } from "./summary-budget";
import { kindAccountCount } from "./builders/opening-accounts";
import { cosignNonceOf } from "./summary-nonce";
import { SYSTEM_IX } from "./nonce";

/** What the co-signer is asked to sign, read from the bytes once the shape holds. */
export type CoOpening = {
  type: B;
  id: bigint;
  tier: number;
  kind: number;
  /** The price kinds' feed id (32 bytes; zero for any other kind): Sprint 45, for P-1c's window at the review. */
  feedId: Uint8Array;
  currency: number;
  deadlineAt: bigint;
  coCreatorShareBps: number;
  expectedParamsVersion: number;
};

const listed = (type: B) => idl.instructions.find((ix) => ix.name === B[type])?.accounts.length ?? 0;
const OPENINGS: readonly B[] = [B.UserOpenCampaign, B.UserOpenWithCredit];

/** The co-created opening `instructions` hold for `cosigner`, paid by `payer`; or why they are not exactly that. */
export function cosignShape(
  instructions: readonly Instruction[],
  payer: Address,
  cosigner: Address,
): { problem: string } | { problem: null; opening: CoOpening } {
  const no = (why: string) => ({ problem: `${why}: do not sign` });
  if (cosigner === payer) return no(`${cosigner} pays this message's network fee as the co-signer`);
  const first = instructions[0];
  const data = (first?.data ?? new Uint8Array()) as Uint8Array;
  const advance =
    first?.programAddress === SYSTEM_PROGRAM_ID &&
    data.length === 4 &&
    data[0] === SYSTEM_IX.advanceNonce &&
    first.accounts?.[0]?.address === cosignNonceOf(payer) &&
    first.accounts?.[2]?.address === payer;
  if (!advance) return no("This message does not start by advancing the creator's co-signing nonce");
  const after = instructions.slice(1);
  const ix = after[after.length - 1];
  const budgetOnly = after.slice(0, -1).every((b) => b.programAddress === COMPUTE_BUDGET_PROGRAM_ID);
  if (!ix || !budgetOnly || ix.programAddress !== PROGRAM_ID)
    return no("This message holds something besides one opening of this program");
  let parsed;
  try {
    const type = identifyBrotMarketsInstruction(ix.data ?? new Uint8Array());
    if (!OPENINGS.includes(type)) return no(`This message's act is ${B[type]}, not an opening`);
    parsed = parseBrotMarketsInstruction(ix as never);
  } catch {
    return no("This message's act does not decode as an opening");
  }
  const d = parsed.data as Record<string, any>;
  const a = parsed.accounts as Record<string, { address: string }>;
  if (a.creator?.address !== payer) return no("The opening's creator is not the wallet that pays");
  if (d.coCreator !== cosigner) return no(`The opening does not name ${cosigner} as its co-creator`);
  const at = listed(parsed.instructionType) + kindAccountCount(Number(d.kind));
  const slot = ix.accounts?.[at];
  if (slot?.address !== cosigner || slot.role !== AccountRole.READONLY_SIGNER)
    return no(`${cosigner} does not sign read-only in the opening's co-creator slot`);
  const elsewhere = instructions.some((other) =>
    (other.accounts ?? []).some((m, i) => m.address === cosigner && !(other === ix && i === at)),
  );
  if (elsewhere) return no(`${cosigner} appears in another account slot of this message`);
  const opening: CoOpening = {
    type: parsed.instructionType,
    id: BigInt(d.id),
    tier: Number(d.tier),
    kind: Number(d.kind),
    feedId: Uint8Array.from(d.feedId as ArrayLike<number>),
    currency: Number(d.currency),
    deadlineAt: BigInt(d.deadlineAt),
    coCreatorShareBps: Number(d.coCreatorShareBps),
    expectedParamsVersion: Number(d.expectedParamsVersion),
  };
  return { problem: null, opening };
}

/** The line a co-signer reads first, once the shape holds. */
export const cosignerLine = (cosigner: Address, payer: Address): string =>
  `You sign as ${cosigner}, read-only, as the co-creator of the one opening below and nothing else: nothing can leave your wallet; ${payer} pays what this message costs`;
