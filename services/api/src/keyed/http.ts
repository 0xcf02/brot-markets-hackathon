/**
 * Purpose: the keyed API's answers (Sprint 38): JSON, `cache-control: no-store` (an answer counts against a key's quota
 *          and must never be served from a cache to another key), amounts as strings (bigints written as decimal
 *          text), errors as the read API's `{ "error": { "code", "message" } }` without a stack, and no CORS header:
 *          a key belongs on a server or a bot, never in a web page, so no browser page of another origin may read
 *          these answers. A refusal for a limit names when to try again (`retry-after`, seconds). Since the fix round
 *          every answer says `vary: authorization`, so no cache in between may serve one key's answer to another.
 * Version: 0.2.0 (the fix round: vary)
 * Sprint:  38 (the open API with keys, built switched off)
 */
export const keyedJson = (body: unknown, status = 200, headers: Record<string, string> = {}) =>
  new Response(
    JSON.stringify(body, (_, v) => (typeof v === "bigint" ? v.toString() : v)),
    {
      status,
      headers: { "content-type": "application/json", "cache-control": "no-store", vary: "authorization", ...headers },
    },
  );

export const keyedFail = (status: number, code: string, message: string, headers: Record<string, string> = {}) =>
  keyedJson({ error: { code, message } }, status, headers);

/** Seconds from `now` (Unix seconds) to the next UTC midnight, when a daily quota starts again. */
export const toNextUtcDay = (now: number) => 86_400 - (now % 86_400);
