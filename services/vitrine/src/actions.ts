/**
 * Purpose: the things a partner can do from the Vitrine tab, each checked here before it reaches the database or
 *          n8n, and each recorded with who did it (panel_actions, brot-011-vitrine.sql):
 *          - pause the sending (with a reason) or resume it, and set today's cap (0 to 3,000), on the master switch
 *            (settings.sending, brot_panel_oven), which holds every campaign;
 *          - start a draft campaign, pause one (with a reason), resume it, or set its cap for today (0 to 5,000),
 *            through brot_panel_campaign (brot-018-etapas.sql); a stopped campaign is a read-only archive (409);
 *          - mark a lead as in conversation, won or lost (its sequence stops);
 *          - release or deny a Croissant request, through n8n's brot-croissant, the same path as the Discord buttons,
 *            so a release mails the investor the link.
 *          A refusal is a `Refusal` with its HTTP status and a sentence the panel shows as is.
 * Version: 0.2.0 (2026-11-07: the campaign's own controls)
 * Sprint:  Vitrine, the outreach dashboard (2026-11-02); Vitrine by campaign (2026-11-07)
 */
import type { Db } from "./read";

export class Refusal extends Error {
  constructor(
    readonly status: number,
    message: string,
    readonly field?: string,
  ) {
    super(message);
  }
}

export type N8n = { base: string; secret: string; fetcher?: typeof fetch } | null;
type Body = Record<string, unknown>;

/** The day's own cap only lowers the ramp's (brot_claim_batch takes the smaller); 3,000 is above any plan so far. */
export const MAX_CAP = 3000;
export const STAGES = ["call", "won", "lost"] as const;

export function ovenChange(body: Body): {
  action: "pause" | "resume" | "cap";
  reason: string | null;
  cap: number | null;
} {
  const action = body.action;
  if (action === "pause") {
    const reason = typeof body.reason === "string" ? body.reason.trim().slice(0, 200) : "";
    return { action, reason: reason || null, cap: null };
  }
  if (action === "resume") return { action, reason: null, cap: null };
  if (action === "cap") {
    const cap = body.cap;
    if (typeof cap !== "number" || !Number.isInteger(cap) || cap < 0 || cap > MAX_CAP)
      throw new Refusal(400, `Today's cap is a whole number from 0 to ${MAX_CAP}.`, "cap");
    return { action, reason: null, cap };
  }
  throw new Refusal(400, "Pause, resume or set today's cap.", "action");
}

export async function changeOven(db: Db, actor: string, body: Body) {
  const c = ovenChange(body);
  const [row] = (await db.unsafe("SELECT brot_panel_oven($1, $2, $3, $4) AS sending", [
    c.action,
    c.reason,
    c.cap,
    actor,
  ])) as {
    sending: Record<string, unknown>;
  }[];
  return { action: c.action, sending: row?.sending ?? null };
}

/** A campaign's own cap for today, as brot_panel_campaign accepts it. */
export const MAX_CAMPAIGN_CAP = 5000;
type CampaignAction = "start" | "pause" | "resume" | "cap";
/** The states each action may start from; brot_panel_campaign itself refuses only a stopped campaign. */
const FROM: Record<CampaignAction, readonly string[]> = {
  start: ["draft", "paused"],
  pause: ["running"],
  resume: ["paused"],
  cap: ["running", "paused"],
};
const IN: Record<string, string> = { draft: "em rascunho", running: "rodando", paused: "pausada" };

export function campaignChange(body: Body): { action: CampaignAction; reason: string | null; cap: number | null } {
  const action = body.action;
  if (action === "pause") {
    const reason = typeof body.reason === "string" ? body.reason.trim().slice(0, 200) : "";
    return { action, reason: reason || null, cap: null };
  }
  if (action === "start" || action === "resume") return { action, reason: null, cap: null };
  if (action === "cap") {
    const cap = body.cap;
    if (typeof cap !== "number" || !Number.isInteger(cap) || cap < 0 || cap > MAX_CAMPAIGN_CAP)
      throw new Refusal(400, `O teto de hoje é um número inteiro de 0 a ${MAX_CAMPAIGN_CAP}.`, "cap");
    return { action, reason: null, cap };
  }
  throw new Refusal(400, "Iniciar, pausar, retomar ou mudar o teto de hoje.", "action");
}

export async function changeCampaign(db: Db, actor: string, campaign: number, body: Body) {
  const c = campaignChange(body);
  const [now] = (await db.unsafe("SELECT status FROM mail_campaigns WHERE id = $1::smallint", [campaign])) as {
    status?: string;
  }[];
  if (!now?.status) throw new Refusal(404, `Não há campanha ${campaign}.`);
  if (now.status === "stopped") throw new Refusal(409, "Esta campanha está encerrada: o arquivo é só de leitura.");
  if (!FROM[c.action].includes(now.status))
    throw new Refusal(
      409,
      `A campanha está ${IN[now.status] ?? now.status}: isso não vale agora. Atualize a página.`,
      "action",
    );
  const [row] = (await db.unsafe(
    "SELECT brot_panel_campaign($1::smallint, $2::text, $3::text, $4::integer, $5::text) AS campaign",
    [campaign, c.action, c.reason, c.cap, actor],
  )) as { campaign: Record<string, unknown> | null }[];
  const r = row?.campaign ?? {};
  return {
    action: c.action,
    campaign: {
      id: Number(r.id ?? campaign),
      status: typeof r.status === "string" ? r.status : null,
      reason: typeof r.reason === "string" ? r.reason : null,
    },
  };
}

export async function setStage(db: Db, actor: string, lead: number, body: Body) {
  const stage = body.stage;
  if (typeof stage !== "string" || !(STAGES as readonly string[]).includes(stage))
    throw new Refusal(400, "In conversation, won or lost.", "stage");
  const [row] = (await db.unsafe("SELECT brot_panel_stage($1, $2, $3) AS stage", [lead, stage, actor])) as {
    stage: string | null;
  }[];
  if (!row?.stage) throw new Refusal(404, "That lead is no longer there.");
  return { stage: row.stage };
}

export async function decideCroissant(db: Db, n8n: N8n, actor: string, request: number, body: Body) {
  const decision = body.decision;
  if (decision !== "approve" && decision !== "deny") throw new Refusal(400, "Release or deny.", "decision");
  if (!n8n)
    throw new Refusal(503, "The panel cannot reach n8n: set N8N_WEBHOOK_BASE and N8N_WEBHOOK_SECRET for Vitrine.");
  const answer = await (n8n.fetcher ?? fetch)(`${n8n.base}/brot-croissant`, {
    method: "POST",
    headers: { "content-type": "application/json", "x-brot-secret": n8n.secret },
    body: JSON.stringify({ action: "decide", request_id: request, decision, by: actor.slice(0, 80), via: "panel" }),
    signal: AbortSignal.timeout(10_000),
  });
  if (!answer.ok) throw new Error(`n8n answered HTTP ${answer.status}`);
  const d = (await answer.json().catch(() => null)) as Record<string, unknown> | null;
  if (!d || typeof d.status !== "string") throw new Refusal(404, "That request is no longer there.");
  const changed = d.changed === true;
  if (changed)
    await db.unsafe("SELECT brot_panel_log($1, 'croissant', $2, $3::jsonb)", [
      actor,
      String(request),
      JSON.stringify({ decision }),
    ]);
  return { changed, status: d.status, decidedBy: typeof d.decided_by === "string" ? d.decided_by : null };
}
