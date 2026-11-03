/**
 * Purpose: an artifact's file in the browser (/admin/pretzel-api/artifacts/<id>/file), streamed from Pretzel as it
 *          came, for the signed-in partner's own orders only (Pretzel answers 404 for another's). Refused, in this
 *          order: the panel off (503), no session (401), Pretzel not configured (503), an id that is not a UUID
 *          (404); Pretzel's 404 and 410 (a file removed to free space) keep their status and sentence. The answer keeps
 *          Pretzel's type, length and file name, never cached, `nosniff`, under the closed policy of
 *          artifact-policy.ts; `?download=1` makes it an attachment. Pure of Next's request scope.
 * Version: 0.1.0
 * Sprint:  Pretzel F3 (2026-11-03)
 */
import { reply } from "../access/respond";
import { ARTIFACT_FILE_CSP } from "./artifact-policy";
import { pretzelHeaders } from "./client";
import { REFUSALS } from "./copy";
import type { RouteDeps } from "./handlers";
import { PretzelErrorSchema } from "./schemas";
import { artifactPath } from "./station-writes";

const FILE_MS = 60_000;
const KEEP = ["content-type", "content-length", "content-disposition"] as const;

const refuse = (status: number, code: string, message: string) => reply({ error: { code, message } }, status);

export async function handleArtifactFile(request: Request, id: string, deps: RouteDeps): Promise<Response> {
  const settings = deps.settings();
  if (!settings) return refuse(503, "admin_off", REFUSALS.admin_off);
  const session = await deps.session();
  if (!session) return refuse(401, "signed_out", REFUSALS.signed_out);
  if (!settings.pretzel) return refuse(503, "pretzel_off", REFUSALS.pretzel_off);
  const path = artifactPath(id, "/file");
  if (!path) return refuse(404, "not_found", REFUSALS.not_found);
  const partner = { wallet: session.wallet, role: deps.roleOf(session.wallet) };
  let answer: Response;
  try {
    answer = await (deps.fetcher ?? fetch)(`${settings.pretzel.url}/internal/admin${path}`, {
      headers: pretzelHeaders(settings.pretzel, partner, "*/*"),
      cache: "no-store",
      redirect: "error",
      signal: AbortSignal.timeout(FILE_MS),
    });
  } catch (error) {
    console.warn(`admin: Pretzel's file route failed (${error instanceof Error ? error.name : "Error"})`);
    return refuse(502, "pretzel_unreachable", REFUSALS.pretzel_unreachable);
  }
  if (answer.status === 404 || answer.status === 410 || answer.status === 503) {
    const said = PretzelErrorSchema.safeParse(await answer.json().catch(() => null));
    return refuse(answer.status, "pretzel_rejected", said.success ? said.data.message : REFUSALS.not_found);
  }
  if (!answer.ok || !answer.body) return refuse(502, "pretzel_refused", REFUSALS.pretzel_refused);
  const headers = new Headers({
    "cache-control": "private, no-store",
    "x-content-type-options": "nosniff",
    "content-security-policy": ARTIFACT_FILE_CSP,
  });
  for (const key of KEEP) {
    const value = answer.headers.get(key);
    if (value) headers.set(key, value);
  }
  if (new URL(request.url).searchParams.get("download") === "1") {
    const named = headers.get("content-disposition") ?? 'inline; filename="artifact"';
    headers.set("content-disposition", named.replace(/^inline/, "attachment"));
  }
  return new Response(answer.body, { status: 200, headers });
}
