/**
 * Purpose: the Vitrine reads that lean on something the live database may not have yet, so a missing piece shows as
 *          "unknown" on the page and never fails it: the call_requests table (the investor call scheduling, migration
 *          brot-014) and the brot_due view, which the `vitrine` role reads only once it has been granted SELECT on
 *          them. PROBE asks first (to_regclass and has_table_privilege, which cannot fail on a missing name); read.ts
 *          runs the rest only when it says yes. Written on 2026-11-03 against the schema files, not yet run live.
 *          Since 0.2.0 each read but the probe is about one campaign ($1, mail_campaigns.id), like queries.ts.
 * Version: 0.2.0 (2026-11-07: by campaign; 0.1.0, 2026-11-03: the queue, the blocked touches, the open call requests)
 * Sprint:  Vitrine, the outreach dashboard (2026-11-02); Vitrine by campaign (2026-11-07)
 */

/** Whether the role may read call_requests and brot_due (false when either is missing or not granted). */
export const PROBE = `
SELECT coalesce(has_table_privilege(to_regclass('public.call_requests')::oid, 'SELECT'), false) AS calls,
       coalesce(has_table_privilege(to_regclass('public.brot_due')::oid, 'SELECT'), false) AS due`;

/** Who of the campaign ($1) is due now and verified (brot_due: an address in Listmonk and an approved text), the
 *  team's tests out. */
export const DUE = `SELECT count(DISTINCT id)::int AS due FROM brot_due WHERE NOT is_test AND mail_campaign = $1::smallint`;

/** The campaign's leads ($1) past their date but not in brot_due, by the touch they wait for: the same rules as
 *  brot_due's (below the campaign's last touch), so what keeps them out is the text (none approved for their touch,
 *  category, subject variant and audience). Gate leads (no category) never enter the sequence, so are not counted. */
export const BLOCKED = `
SELECT l.touch + 1 AS touch, count(*)::int AS leads
FROM leads l JOIN mail_campaigns c ON c.id = l.mail_campaign
WHERE l.mail_campaign = $1::smallint
  AND l.status = 'active' AND l.touch < c.max_touch AND l.listmonk_id IS NOT NULL AND l.finished_at IS NULL
  AND l.category IS NOT NULL AND l.source <> 'team-test'
  AND (l.next_send_at <= now() OR (l.touch = 0 AND l.next_send_at IS NULL))
  AND NOT EXISTS (SELECT 1 FROM suppression s WHERE s.email = l.email)
  AND NOT EXISTS (SELECT 1 FROM brot_due d WHERE d.id = l.id)
GROUP BY 1 ORDER BY 1`;

/** A person's reply, filed by the mailbox reader (an out-of-office is `auto` and is_machine). */
const PERSON_REPLY = `e.type = 'reply' AND e.origin = 'mailbox' AND NOT e.is_machine
  AND e.details->>'kind' IS DISTINCT FROM 'auto'`;

const CALL_PICK = `
  UNION SELECT q.lead_id FROM call_requests q JOIN leads t ON t.id = q.lead_id
        WHERE q.status = 'requested' AND t.source <> 'team-test' AND t.mail_campaign = $1::smallint`;
const CALL_COLUMNS = "cr.id AS call_id, cr.slot1 AS call_slot1, cr.slot2 AS call_slot2, cr.requested_at AS call_at";
const NO_CALL_COLUMNS =
  "NULL::bigint AS call_id, NULL::timestamptz AS call_slot1, NULL::timestamptz AS call_slot2, NULL::timestamptz AS call_at";
const CALL_JOIN = "\nLEFT JOIN call_requests cr ON cr.lead_id = l.id AND cr.status = 'requested'";

/** The counter, for the campaign ($1): warm and hotter leads, those who replied, every open Croissant request and
 *  (when the table is there) every open call request, those waiting on us first, then the newest move, at most $2. Each with its name, email
 *  and the newest X/Telegram handle it typed in an ask, so a partner knows whom to write to (Lucas, 2026-11-02). */
export function counterSql(calls: boolean): string {
  return `
WITH pick AS (
  SELECT l.id FROM leads l WHERE l.stage IN ('warm', 'hot', 'call') AND l.source <> 'team-test'
    AND l.mail_campaign = $1::smallint
  UNION SELECT c.lead_id FROM croissant_requests c JOIN leads t ON t.id = c.lead_id
        WHERE c.status = 'requested' AND t.source <> 'team-test' AND t.mail_campaign = $1::smallint
  UNION SELECT e.lead_id FROM events e JOIN leads t ON t.id = e.lead_id
        WHERE ${PERSON_REPLY} AND t.source <> 'team-test' AND t.mail_campaign = $1::smallint${calls ? CALL_PICK : ""})
SELECT l.id, l.code, l.name, l.email, l.category, l.stage, l.points, l.profile,
       (SELECT e.details->'fields'->>'handle' FROM events e
         WHERE e.lead_id = l.id AND e.type = 'form' AND btrim(coalesce(e.details->'fields'->>'handle', '')) <> ''
         ORDER BY e.occurred_at DESC LIMIT 1) AS handle,
       (SELECT count(DISTINCT details->>'index') FROM events e WHERE e.lead_id = l.id AND e.type = 'screen')::int AS slides,
       EXISTS (SELECT 1 FROM events e WHERE e.lead_id = l.id AND ${PERSON_REPLY}) AS replied,
       last.type AS last_type, last.details AS last_details, last.occurred_at AS last_at,
       c.id AS croissant_id, c.status AS croissant_status, c.requested_at AS croissant_at,
       ${calls ? CALL_COLUMNS : NO_CALL_COLUMNS}
FROM leads l JOIN pick ON pick.id = l.id
LEFT JOIN croissant_requests c ON c.lead_id = l.id${calls ? CALL_JOIN : ""}
LEFT JOIN LATERAL (SELECT type, details, occurred_at FROM events e
                   WHERE e.lead_id = l.id AND NOT e.is_machine ORDER BY occurred_at DESC LIMIT 1) last ON true
ORDER BY (c.status = 'requested') DESC NULLS LAST, ${calls ? "(cr.id IS NOT NULL) DESC, " : ""}coalesce(last.occurred_at, l.updated_at) DESC
LIMIT $2`;
}
