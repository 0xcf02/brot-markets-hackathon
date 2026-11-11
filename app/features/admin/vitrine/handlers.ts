/**
 * Purpose: how the panel's routes under /admin/vitrine-api/ answer the browser. A write is refused, in this order,
 *          when the panel is off (503), the request comes from another origin than ADMIN_ORIGIN (403), no team wallet
 *          is signed in (401), Vitrine is not configured (503), the path names nothing (404) or the body does not match
 *          its schema (400, with the field); only then is it sent to Vitrine as the signed-in partner (wallet and
 *          actor). Vitrine's refusals keep their status and sentence; an unreachable, refusing or malformed service is
 *          a 502 in words. Errors are `{ error: { code, message, field? } }`, never cached. Pure of Next's request
 *          scope: the routes pass in the settings, the session and fetch (routes.ts).
 * Version: 0.2.0 (2026-11-07: a campaign's own action)
 * Sprint:  Vitrine, the outreach dashboard (2026-11-02); Vitrine by campaign (2026-11-07)
 */
import { NextResponse } from "next/server";
import type { z } from "zod";

import { jsonBody, reply } from "../access/respond";
import { fromOwnOrigin, type AdminSession } from "../access/session";
import type { AdminSettings } from "../access/settings";
import { actorOf } from "../discord/actor";
import { callVitrine, type VitrineFailure } from "./client";
import { REFUSALS } from "./copy";
import { CroissantAnswer, CroissantBody, OvenAnswer, OvenBody, StageAnswer, StageBody } from "./schemas";
import { CampaignAnswer, CampaignBody } from "./schemas-campaign";

export type RouteDeps = {
  settings: () => AdminSettings | null;
  session: () => Promise<AdminSession | null>;
  roleOf: (wallet: string) => string | null;
  fetcher?: typeof fetch;
};

export type WriteSpec = { path: `/${string}` | null; body: z.ZodType; answer: z.ZodType };

const ID = /^[1-9]\d{0,9}$/;
const idPath = (id: string, make: (n: string) => `/${string}`) => (ID.test(id) ? make(id) : null);
/** A campaign id is a smallint (mail_campaigns.id). */
const CAMPAIGN = /^[1-9]\d{0,4}$/;
export const campaignOk = (id: string) => CAMPAIGN.test(id) && Number(id) <= 32767;

export const WRITES = {
  oven: (): WriteSpec => ({ path: "/oven", body: OvenBody, answer: OvenAnswer }),
  campaign: (id: string): WriteSpec => ({
    path: campaignOk(id) ? `/campaigns/${id}/action` : null,
    body: CampaignBody,
    answer: CampaignAnswer,
  }),
  stage: (id: string): WriteSpec => ({
    path: idPath(id, (n) => `/leads/${n}/stage`),
    body: StageBody,
    answer: StageAnswer,
  }),
  croissant: (id: string): WriteSpec => ({
    path: idPath(id, (n) => `/croissant/${n}`),
    body: CroissantBody,
    answer: CroissantAnswer,
  }),
};

type Code = keyof typeof REFUSALS | "vitrine_rejected";
const refuse = (status: number, code: Code, message: string, field?: string | null) =>
  reply({ error: { code, message, ...(field ? { field } : {}) } }, status);

export function fromVitrine(failure: VitrineFailure): NextResponse {
  if (failure.reason === "rejected" && failure.status !== null)
    return refuse(failure.status, "vitrine_rejected", failure.message ?? REFUSALS.invalid, failure.field);
  if (failure.reason === "not_configured") return refuse(503, "vitrine_off", REFUSALS.vitrine_off);
  console.warn(`admin: Vitrine failed (${failure.reason}, ${failure.detail})`);
  return refuse(502, "vitrine_down", REFUSALS.vitrine_down);
}

export async function handleVitrineWrite(request: Request, spec: WriteSpec, deps: RouteDeps): Promise<NextResponse> {
  const settings = deps.settings();
  if (!settings) return refuse(503, "admin_off", REFUSALS.admin_off);
  if (!fromOwnOrigin(request, settings)) return refuse(403, "cross_origin", REFUSALS.cross_origin);
  const session = await deps.session();
  if (!session) return refuse(401, "signed_out", REFUSALS.signed_out);
  if (!settings.vitrine) return refuse(503, "vitrine_off", REFUSALS.vitrine_off);
  if (!spec.path) return refuse(404, "not_found", REFUSALS.not_found);
  const parsed = spec.body.safeParse(await jsonBody(request));
  if (!parsed.success) return refuse(400, "invalid", REFUSALS.invalid, parsed.error.issues[0]?.path.join("."));
  const actor = actorOf(session.wallet, deps.roleOf(session.wallet));
  const result = await callVitrine(
    settings.vitrine,
    spec.path,
    spec.answer,
    { wallet: session.wallet, actor, method: "POST", body: parsed.data },
    deps.fetcher,
  );
  return result.ok ? reply(result.data) : fromVitrine(result);
}
