/**
 * Purpose: an RPC transport that hands Kit's request over with plain numbers where it holds bigints, so no script on
 *          the page can change how they are written. Kit writes a bigint parameter (a list filter's `dataSize` and
 *          memcmp `offset`, the rent's size, a `minContextSlot`) through JSON.stringify's replacer, and JSON.stringify
 *          calls a value's own `toJSON` before the replacer: a browser extension that defines `BigInt.prototype.toJSON`
 *          (a common shim) made each of them a string, which the relay refuses ("needs a size"). A baker with such an
 *          extension saw the prizes fail to load and every entry end in "The transaction failed" before the wallet
 *          opened (bug #10, 2026-11-17). Kit refuses a bigint beyond ±(2^53 − 1) before the transport
 *          (DEFAULT_RPC_CONFIG's `onIntegerOverflow`), so each one it hands over is exact as a number; a larger one is
 *          left as it was.
 * Version: 0.1.0
 * Sprint:  outside the roadmap (bug #10, 2026-11-17)
 */
import type { RpcTransport } from "@solana/kit";

const SAFE = BigInt(Number.MAX_SAFE_INTEGER);

const isPlainObject = (value: object): boolean => {
  const proto = Object.getPrototypeOf(value);
  return proto === Object.prototype || proto === null;
};

/** `value` with every bigint within ±(2^53 − 1) as a number, through arrays and plain objects; nothing else changes. */
export function plainIntegers(value: unknown): unknown {
  if (typeof value === "bigint") return value >= -SAFE && value <= SAFE ? Number(value) : value;
  if (Array.isArray(value)) return value.map(plainIntegers);
  if (value !== null && typeof value === "object" && isPlainObject(value))
    return Object.fromEntries(Object.entries(value).map(([key, inner]) => [key, plainIntegers(inner)]));
  return value;
}

/** `transport`, each request's payload handed over with plain numbers (plainIntegers). */
export const withPlainIntegers =
  (transport: RpcTransport): RpcTransport =>
  <TResponse>(request: Parameters<RpcTransport>[0]) =>
    transport<TResponse>({ ...request, payload: plainIntegers(request.payload) });
