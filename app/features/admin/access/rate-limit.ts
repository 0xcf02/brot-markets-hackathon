/**
 * Purpose: the team sign-in's rate limits, in this process's memory (the one `next start` the site runs): a fixed window
 *          per client and one for everyone together. A request over its client's limit is refused without counting
 *          against the global one, so one address can never lock the team out; a request without a client (no
 *          Cloudflare header: local development, or a process on the server itself) meets the global limit alone. A
 *          client is remembered only once admitted, and forgotten when the global window turns, so the map holds at
 *          most twice the global limit. Nothing is written to a disk or a log.
 * Version: 0.1.0
 * Sprint:  security hardening, 2026-11-17
 */

export type LimitRule = { perClient: number; global: number; windowMs: number };
export type Verdict = { ok: true } | { ok: false; retryAfterSeconds: number };
export type Limiter = { take: (client: string | null, nowMs: number) => Verdict };

type Window = { start: number; count: number };

/** Each sign-in POST, per client address and in all, per minute: the team signs in a few times a day. */
export const SIGN_IN_RULE: LimitRule = { perClient: 10, global: 60, windowMs: 60_000 };

export function createLimiter(rule: LimitRule): Limiter {
  let all: Window = { start: Number.NEGATIVE_INFINITY, count: 0 };
  const clients = new Map<string, Window>();
  const current = (w: Window | undefined, now: number) => w !== undefined && now - w.start < rule.windowMs;
  const wait = (w: Window, now: number): Verdict => ({
    ok: false,
    retryAfterSeconds: Math.max(1, Math.ceil((w.start + rule.windowMs - now) / 1_000)),
  });
  return {
    take(client, now) {
      if (!current(all, now)) {
        all = { start: now, count: 0 };
        for (const [key, w] of clients) if (!current(w, now)) clients.delete(key);
      }
      const mine = client === null ? undefined : clients.get(client);
      const own = current(mine, now) ? mine : undefined;
      if (client !== null && (own?.count ?? 0) >= rule.perClient) return wait(own ?? { start: now, count: 0 }, now);
      if (all.count >= rule.global) return wait(all, now);
      all.count += 1;
      if (client !== null) {
        if (own) own.count += 1;
        else clients.set(client, { start: now, count: 1 });
      }
      return { ok: true };
    },
  };
}

/** The process's limiters, one per sign-in POST. */
export const SIGN_IN_LIMITS = { challenge: createLimiter(SIGN_IN_RULE), session: createLimiter(SIGN_IN_RULE) };
