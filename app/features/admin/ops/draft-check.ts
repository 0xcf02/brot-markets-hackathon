/**
 * Purpose: the check a record's draft passes in the browser before the team wallet signs it (Sprint 33's fix round): the
 *          ledger writes the text to sign, and the panel reads it back (its first line's format and domain, then its
 *          record) and compares the domain, the kind, the subject (a new subject must be the registry's own kind of
 *          id) and the body, key by key in a canonical order, with what the form asked for. Any difference refuses
 *          the signature, so a ledger or a route that changed the draft is never signed for. Pure.
 * Version: 0.1.0
 * Sprint:  33 (the team panel for v5, its fix round)
 */

export type DraftAsk = { domain: "bd" | "sponsors" | "levain"; kind: string; subject: string; body: unknown };

const PREFIX: Record<DraftAsk["domain"], string> = { bd: "bd", sponsors: "sponsor", levain: "kol" };

/** JSON with every object's keys sorted, as the ledger signs it. */
export function canonicalJson(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(",")}]`;
  if (value !== null && typeof value === "object")
    return `{${Object.keys(value)
      .sort()
      .map((k) => `${JSON.stringify(k)}:${canonicalJson((value as Record<string, unknown>)[k])}`)
      .join(",")}}`;
  return JSON.stringify(value);
}

/** Why the draft `message` is not what `ask` asked for, or null when it is. */
export function draftMismatch(message: string, ask: DraftAsk): string | null {
  const newline = message.indexOf("\n");
  const head = newline < 0 ? "" : message.slice(0, newline);
  if (!head.startsWith(`brot-ledger-record/2 ${ask.domain} `)) return "the draft is not a record of this registry";
  let record: { domain?: unknown; kind?: unknown; subject?: unknown; body?: unknown };
  try {
    record = JSON.parse(message.slice(newline + 1)) as typeof record;
  } catch {
    return "the draft's record is not JSON";
  }
  if (record.domain !== ask.domain || record.kind !== ask.kind) return "the draft names another registry or kind";
  const subject = typeof record.subject === "string" ? record.subject : "";
  const fits =
    ask.subject === "new" ? new RegExp(`^${PREFIX[ask.domain]}-[1-9][0-9]*$`).test(subject) : subject === ask.subject;
  if (!fits) return "the draft names another subject";
  if (canonicalJson(record.body) !== canonicalJson(ask.body)) return "the draft's body is not the form's";
  return null;
}
