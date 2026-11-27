/**
 * Purpose: whether the prototype pages under /prototype are served: always in development, and in a production build
 *          only with BROT_PROTOTYPES=on in its environment. No build config of a public site sets it since the
 *          security hardening (deploy/vps/v5-staging/site-build.conf says off), so they answer 404 there; the code
 *          stays, for a founder to try on a machine of their own.
 * Version: 0.1.0
 * Sprint:  security hardening, 2026-11-17
 */

type Env = Record<string, string | undefined>;

export const prototypesShown = (env: Env = process.env): boolean =>
  env.NODE_ENV !== "production" || env.BROT_PROTOTYPES === "on";
