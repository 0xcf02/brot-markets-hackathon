/**
 * Purpose: QUESTION-FORMATS-SPEC 1.0.2 section 8.2's transaction sizes, measured on Sprint 44's scaffold: each case a
 *          legacy transaction (no address lookup table: the SDK refuses them) with one signature, a blockhash, two
 *          compute-budget instructions and the instruction as the stub table lists its accounts and arguments, the
 *          accounts after the listed slots added as section 5.1 says. Every case must fit 1,232 bytes; the script
 *          exits 1 when one does not, so the founder hears it before any limit below ten subjects is frozen.
 * Version: 0.1.0
 * Sprint:  44 (the question expansion's scaffold). Needs no binary: `bun run scripts/measure-tx-size.ts`.
 */
import {
  AccountRole,
  appendTransactionMessageInstructions,
  compileTransaction,
  createTransactionMessage,
  generateKeyPairSigner,
  getAddressEncoder,
  getProgramDerivedAddress,
  pipe,
  setTransactionMessageFeePayerSigner,
  setTransactionMessageLifetimeUsingBlockhash,
  type Address,
  type Blockhash,
  type Instruction,
} from "@solana/kit";

import * as P from "../tests/brot/program";
import { stub, stubIx } from "../tests/brot/stubs-v5";

/** Solana's packet limit for one transaction (PACKET_DATA_SIZE). */
const LIMIT = 1_232;
const COMPUTE_BUDGET = "ComputeBudget111111111111111111111111111111" as Address;
const BLOCKHASH = "4vJ9JU1bJJE96FWSJKvHsmmFADCg4gpZQff4P3bkLKi" as Blockhash;
const TOKEN_PROGRAM = "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA" as Address;
const USDC_MINT = "4zMMC9srt5Ri5X14GAgXhaHii3GnPAEERYPJgZJDncDU" as Address;

const u32le = (v: number) => Uint8Array.from([v & 0xff, (v >>> 8) & 0xff, (v >>> 16) & 0xff, v >>> 24]);
/** `SetComputeUnitLimit` and `SetComputeUnitPrice`, as every client sends them. */
const budget = (): Instruction[] => [
  { programAddress: COMPUTE_BUDGET, accounts: [], data: Uint8Array.of(2, ...u32le(1_400_000)) },
  { programAddress: COMPUTE_BUDGET, accounts: [], data: Uint8Array.of(3, ...new Uint8Array(8).fill(1)) },
];

/** `count` distinct read-only accounts: subjects' accounts or live price accounts, after the listed slots. */
async function extra(count: number): Promise<{ address: Address; role: AccountRole }[]> {
  const keys = await Promise.all(Array.from({ length: count }, () => generateKeyPairSigner()));
  return keys.map((k) => ({ address: k.address, role: AccountRole.READONLY }));
}

/** A USDC opening's token tail (`interface.rs`): the token program, the mint, the token vault and the payer's. */
async function usdcTail(pot: Address): Promise<{ address: Address; role: AccountRole }[]> {
  const [vault] = await getProgramDerivedAddress({
    programAddress: P.PROGRAM_ID,
    seeds: [new TextEncoder().encode("vault_token"), getAddressEncoder().encode(pot)],
  });
  const [payerToken] = await extra(1);
  return [
    { address: TOKEN_PROGRAM, role: AccountRole.READONLY },
    { address: USDC_MINT, role: AccountRole.READONLY },
    { address: vault, role: AccountRole.WRITABLE },
    { ...payerToken, role: AccountRole.WRITABLE },
  ];
}

/** The wire size of a legacy transaction carrying the budget and `ix`, signed by its fee payer alone. */
async function size(ix: Instruction, payer: Awaited<ReturnType<typeof generateKeyPairSigner>>): Promise<number> {
  const message = pipe(
    createTransactionMessage({ version: "legacy" }),
    (m) => setTransactionMessageFeePayerSigner(payer, m),
    (m) => setTransactionMessageLifetimeUsingBlockhash({ blockhash: BLOCKHASH, lastValidBlockHeight: 0n }, m),
    (m) => appendTransactionMessageInstructions([...budget(), ix], m),
  );
  const compiled = compileTransaction(message);
  const signatures = Object.keys(compiled.signatures).length;
  // A compact-u16 count of signatures (one byte below 128), 64 bytes each, then the message.
  return 1 + 64 * signatures + compiled.messageBytes.length;
}

async function main() {
  const who = await generateKeyPairSigner();
  const pot = await P.potPda(new Uint8Array(32));
  const withAccounts = async (name: string, after: { address: Address; role: AccountRole }[]) => {
    const ix = await stubIx(stub(name), who);
    return { ...ix, accounts: [...(ix.accounts ?? []), ...after] };
  };
  const cases: [string, Instruction][] = [
    // Ten price subjects pass no account (section 8.2): the listed slots only.
    ["pot_open, ten price subjects, SOL", await withAccounts("PotOpen", [])],
    ["pot_open, ten price subjects, USDC", await withAccounts("PotOpen", await usdcTail(pot))],
    // A level format checks its price subjects at birth against their live sponsored accounts (section 6.0).
    [
      "pot_open, a level format, four price subjects and their four live accounts, SOL",
      await withAccounts("PotOpen", await extra(4)),
    ],
    [
      "pot_open, a level format, four price subjects and their four live accounts, USDC",
      await withAccounts("PotOpen", [...(await extra(4)), ...(await usdcTail(pot))]),
    ],
    // Counters are read at opening: one account per subject (95, 96).
    ["house_pot_open, ten counter subjects, SOL", await withAccounts("HousePotOpen", await extra(10))],
    [
      "house_pot_open, ten counter subjects, USDC",
      await withAccounts("HousePotOpen", [...(await extra(10)), ...(await usdcTail(pot))]),
    ],
  ];
  let over = 0;
  for (const [label, ix] of cases) {
    const bytes = await size(ix, who);
    if (bytes > LIMIT) over += 1;
    console.log(`${String(bytes).padStart(5)} bytes, ${String(LIMIT - bytes).padStart(4)} to spare  ${label}`);
  }
  if (over > 0) {
    console.error(`${over} case(s) above ${LIMIT} bytes: the founder hears it before any limit below ten is frozen`);
    process.exit(1);
  }
}

await main();
