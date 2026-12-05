/**
 * Purpose: the scaffold's stubs not built yet built by the Codama client (packages/sdk/src/idl/generated) and by the
 *          kit (./stubs-v5.ts), in pairs, for the Codama spike: the same slots, the same zero arguments. A sprint that
 *          builds a stub moves its pair out (Sprint 25's four: ./codama-25.ts).
 * Version: 0.0.3 (Sprint 44: zero values of nested arguments, the question expansion's stubs; 0.0.2, Sprint 25: the
 *          stubs left; 0.0.1, the seventeen)
 * Sprint:  23 (the scaffold after gate G0); 25; 44
 */
import { address, type Instruction, type TransactionSigner } from "@solana/kit";

import * as C from "../../packages/sdk/src/idl/generated";
import { camel } from "./idl";
import type { FieldType, ItemType } from "./layouts";
import { SCAFFOLD as STUBS, stubAddresses, stubIx, type Stub } from "./stubs-v5";

const ZERO = address("11111111111111111111111111111111");

/** A zero value of a kit field type, as Codama takes it: since Sprint 44, structs and arrays too. */
function zero(type: FieldType | ItemType): unknown {
  if (typeof type === "object") {
    if ("bytes" in type) return new Uint8Array(type.bytes);
    if ("pubkeys" in type) return Array<unknown>(type.pubkeys).fill(ZERO);
    if ("array" in type) return Array.from({ length: type.len }, () => zero(type.array));
    return Object.fromEntries(type.struct.map(([name, field]) => [camel(name), zero(field)]));
  }
  if (type === "pubkey") return ZERO;
  if (type === "bool") return false;
  return type === "u64" || type === "i64" || type === "i128" || type === "u128" ? 0n : 0;
}

/** `stub` as Codama builds it: each slot by name (the signer, else the kit's fixture address) and zero arguments. */
async function codamaStub(stub: Stub, who: TransactionSigner): Promise<Instruction> {
  const addresses = await stubAddresses(who.address);
  const slots = Object.fromEntries(stub.slots.map(([name, , signs]) => [name, signs ? who : addresses[name]]));
  const args = Object.fromEntries((stub.args ?? []).map(([name, type]) => [camel(name), zero(type)]));
  const build = (C as unknown as Record<string, (input: object) => Instruction>)[`get${stub.name}Instruction`];
  return build({ ...slots, ...args });
}

/** Every stub's pair: Codama's instruction, then the kit's. */
export const codamaStubPairs = (who: TransactionSigner): Promise<[Instruction, Instruction][]> =>
  Promise.all(
    STUBS.map(async (s): Promise<[Instruction, Instruction]> => [await codamaStub(s, who), await stubIx(s, who)]),
  );
