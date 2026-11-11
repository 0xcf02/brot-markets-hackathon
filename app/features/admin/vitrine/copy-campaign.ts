/**
 * Purpose: the Vitrine's words about campaigns, in plain Brazilian Portuguese (o Brot, masculine): each state's name
 *          and chip, the dates as dd/mm in Brasília, the archive's banner, the ramp in a sentence, the campaign's own
 *          switches (start with a confirmation, pause with a reason, resume, today's cap), the master switch's label,
 *          the stages of a send, and Baked's line about the campaign's state. Kept apart from copy.ts so the campaign
 *          words can change without touching the rest of the tab.
 * Version: 0.1.0 (2026-11-07)
 * Sprint:  Vitrine by campaign (2026-11-07)
 */
import type { Campaign, CampaignStatus, Ramp, StageName } from "./schemas-campaign";

export const STATUS: Record<CampaignStatus, { label: string; tone: "open" | "paid" | "review" | "closed" }> = {
  draft: { label: "Rascunho", tone: "review" },
  running: { label: "Rodando", tone: "paid" },
  paused: { label: "Pausada", tone: "open" },
  stopped: { label: "Encerrada", tone: "closed" },
};

const DAY = new Intl.DateTimeFormat("pt-BR", { day: "2-digit", month: "2-digit", timeZone: "America/Sao_Paulo" });
/** A moment (ISO) or a ramp's date (YYYY-MM-DD) as dd/mm in Brasília; a dash when there is none. */
export function ddmm(v: string | null): string {
  if (!v) return "—";
  const date = /^(\d{4})-(\d{2})-(\d{2})$/.exec(v);
  if (date) return `${date[3]}/${date[2]}`;
  const ms = Date.parse(v);
  return Number.isFinite(ms) ? DAY.format(ms) : "—";
}

/** "31/10 a 06/11", "desde 07/11" or "ainda não começou". */
export function datesOf(c: Pick<Campaign, "startedAt" | "stoppedAt">): string {
  if (!c.startedAt) return "ainda não começou";
  return c.stoppedAt ? `${ddmm(c.startedAt)} a ${ddmm(c.stoppedAt)}` : `desde ${ddmm(c.startedAt)}`;
}

const NUMBER = new Intl.NumberFormat("pt-BR");
const n = (v: number) => NUMBER.format(v);

export const CAMPAIGN = {
  switcher: "Campanhas",
  archived: (c: Campaign) => `Campanha encerrada em ${ddmm(c.stoppedAt)} · arquivo só de leitura`,
  archivedNote:
    "Os envios desta campanha não voltam. Quem respondeu ainda pode virar parceiro: marque a conversa no balcão.",
  title: "A campanha",
  touches: (t: number) => `${t} ${t === 1 ? "toque" : "toques"}`,
  categories: (list: number[]) =>
    list.length === 0 ? "sem categorias" : `categorias ${list[0]} a ${list[list.length - 1]}`,
  totals: (leads: number, sent: number, replies: number) =>
    `${n(leads)} leads · ${n(sent)} envios · ${n(replies)} ${replies === 1 ? "resposta" : "respostas"}`,
  pausedBecause: (reason: string | null) => `Pausada${reason ? `: ${reason}` : "."}`,
  start: "Iniciar campanha",
  confirm: (name: string) =>
    `Iniciar "${name}" agora? A rampa começa hoje e o primeiro lote pode sair nos próximos dez minutos.`,
  confirmYes: "Sim, iniciar",
  cancel: "Cancelar",
  masterOff: "A chave geral está desligada: a campanha só envia quando ela for religada.",
  pauseReason: "Por que pausar? (obrigatório)",
  pause: "Pausar campanha",
  resume: "Retomar campanha",
  cap: "Teto de hoje",
  capSet: "Valer para hoje",
  capNote: "Só baixa o teto da rampa, e vale até a meia-noite de Brasília.",
  master: "Chave geral (vale para todas as campanhas)",
  masterNote: "Desligada, nenhuma campanha envia. A guarda de devoluções desliga esta chave sozinha.",
} as const;

/** The ramp in a few sentences, from brot_claim_campaign's own keys. */
export function rampLines(r: Ramp): string[] {
  const lines = [
    r.start ? `A rampa começou em ${ddmm(r.start)}.` : "A rampa começa no dia em que a campanha for iniciada.",
  ];
  if (r.step !== null) {
    const upTo = r.maxTouch1 !== null ? `, até ${n(r.maxTouch1)} por dia` : "";
    lines.push(`Toque 1: ${n(r.step)} no primeiro dia, mais ${n(r.step)} a cada dia${upTo}.`);
  }
  if (r.maxTotal !== null) lines.push(`No máximo ${n(r.maxTotal)} envios por dia, somando todos os toques.`);
  if (r.batchesPerDay !== null && r.firstHour !== null && r.lastHour !== null)
    lines.push(`Em até ${r.batchesPerDay} lotes por dia, das ${r.firstHour}h às ${r.lastHour}h (Brasília).`);
  const plan = Object.entries(r.plan).sort(([a], [b]) => a.localeCompare(b));
  if (plan.length) lines.push(`Dias com teto marcado: ${plan.map(([d, v]) => `${ddmm(d)} ${n(v)}`).join(" · ")}.`);
  return lines;
}

export const STAGES_TITLE = "As etapas de cada envio";
export const STAGES_HINT = "por toque, quantos envios chegaram a cada etapa";
export const STAGES_EMPTY = "Nenhum envio nesta campanha ainda.";
export const STAGE: Record<StageName, string> = {
  claimed: "Reservado",
  handed: "Entregue ao Listmonk",
  delivered: "Entregue",
  bounced: "Devolvido",
  opened: "Aberto",
  clicked: "Clicado",
  visited: "Na /welcome",
  replied: "Respondeu",
  unsubscribed: "Saiu da lista",
};
export const touchLabel = (t: number) => `Toque ${t}`;

/** Baked's line when the campaign itself, not the oven, is what matters; null while it runs. */
export function campaignLine(c: Campaign): { pose: "deadpan" | "sulking" | "point"; text: string } | null {
  if (c.status === "stopped")
    return { pose: "deadpan", text: `Esta campanha acabou em ${ddmm(c.stoppedAt)}. Aqui é só arquivo.` };
  if (c.status === "draft")
    return { pose: "point", text: "Esta campanha ainda é rascunho. Confira a rampa e inicie quando quiser." };
  if (c.status === "paused")
    return { pose: "sulking", text: `Esta campanha está pausada${c.reason ? `: ${c.reason}` : ""}. Nada dela sai.` };
  return null;
}
