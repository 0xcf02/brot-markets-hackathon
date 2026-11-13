/**
 * Purpose: what every indexer read route shares to refuse a request (moved out of routes.ts, 2026-11-12, so a route
 *          can live in its own file): the `Refusal` that becomes a 400 or a 404, `params` (only the query parameters a
 *          route knows; anything else is a 400, so a typo is not a silent default), `whole` (a whole number in a range)
 *          and `addressOf` (a base58 address of 32 bytes). Pure; no state.
 * Version: 0.1.0
 * Sprint:  08 (indexer, API, relay and points), slice 2; the closed campaigns' history (2026-11-12)
 */
import { isAddress } from "@solana/kit";

export class Refusal extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
  ) {
    super(message);
  }
}

/** Only the parameters a route knows; anything else is a 400, so a typo is not a silent default. */
export function params(url: URL, known: readonly string[]): Map<string, string> {
  for (const key of url.searchParams.keys())
    if (!known.includes(key)) throw new Refusal(400, "unknown_parameter", `Unknown query parameter: ${key}`);
  return new Map([...url.searchParams.entries()]);
}

export function whole(text: string | undefined, name: string, min: number, max: number): number | undefined {
  if (text === undefined) return undefined;
  if (!/^\d{1,9}$/.test(text) || Number(text) < min || Number(text) > max)
    throw new Refusal(400, "bad_parameter", `${name} must be a whole number from ${min} to ${max}`);
  return Number(text);
}

export function addressOf(text: string): string {
  if (!isAddress(text)) throw new Refusal(400, "bad_address", "Not a base58 address of 32 bytes");
  return text;
}
