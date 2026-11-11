/**
 * Purpose: every read the Vitrine tab makes on the captação database, as plain SQL with numbered parameters. Test
 *          batches never count; a person counts once per step (distinct leads), and machine opens (is_machine) never
 *          count, nor do the team's own test leads (source 'team-test'). Times are read in Brasília, the team's
 *          clock and the ramp's (brot_claim_batch). "Visited" and "people" count only a /welcome event the page's own
 *          script fired: the server writes `visit` when the link is fetched, and corporate link scanners fetch it
 *          too. The reads that need call_requests or brot_due, which the database may lack, are in
 *          queries-guarded.ts. The 0.2.0 queries were run on the live database, read only, on 2026-11-02 and 03.
 *          Since 0.4.0 every read is about one campaign, always `$1` (mail_campaigns.id): leads by l.mail_campaign,
 *          sends and batches by b.mail_campaign, events by their lead's campaign. Only the master switch
 *          (settings.sending) and the bounce guard's window stay global, since both hold every campaign. The 0.4.0
 *          queries were written against brot-016 to brot-018, not yet run live.
 * Version: 0.4.0 (2026-11-07: every read by campaign; 0.3.0, 2026-11-03: link scanners out of Visited, people per
 *          rate, Call asked, replies and the mailbox; 0.2.0, 2026-11-03: "Asked" split; 0.1.0, 2026-11-02)
 * Sprint:  Vitrine, the outreach dashboard (2026-11-02); Vitrine by campaign (2026-11-07)
 */

/** The campaign's own leads ($1), the team's test leads out. */
const MINE = `SELECT id FROM leads WHERE mail_campaign = $1::smallint AND source IS DISTINCT FROM 'team-test'`;

/** The journey, step by step: each a count of people (sends for the first two). "Deck" is a deck opened past the
 *  gate, "Croissant" a Croissant asked for and "Call asked" a call asked for on the investor page (Lucas,
 *  2026-11-03: the old "Asked" also counted gate emails and forms, and read as seven Croissant requests when there
 *  was one). */
export const CONVEYOR = `
WITH real AS (SELECT s.* FROM sends s JOIN batches b ON b.id = s.batch_id
              WHERE NOT b.is_test AND b.mail_campaign = $1::smallint),
     mine AS (${MINE}),
     human AS (SELECT * FROM events WHERE NOT is_machine AND lead_id IN (SELECT id FROM mine))
SELECT
  (SELECT count(*) FROM real)::int AS sent,
  (SELECT count(*) FROM real WHERE result = 'delivered')::int AS delivered,
  (SELECT count(DISTINCT lead_id) FROM human WHERE type = 'open')::int AS opened,
  (SELECT count(DISTINCT lead_id) FROM human WHERE type = 'click')::int AS clicked,
  (SELECT count(DISTINCT lead_id) FROM human WHERE origin = 'welcome' AND type <> 'visit')::int AS welcome,
  (SELECT count(DISTINCT lead_id) FROM human WHERE type = 'gate' AND details->>'step' = 'opened')::int AS deck,
  (SELECT count(DISTINCT lead_id) FROM human WHERE type = 'croissant' AND details->>'step' = 'asked')::int AS croissant,
  (SELECT count(DISTINCT lead_id) FROM human WHERE type = 'schedule' AND details->>'step' = 'asked')::int AS call_,
  (SELECT count(*) FROM leads WHERE stage IN ('hot', 'call', 'won') AND id IN (SELECT id FROM mine))::int AS hot,
  (SELECT count(*) FROM leads WHERE stage IN ('call', 'won') AND id IN (SELECT id FROM mine))::int AS table_,
  (SELECT count(*) FROM leads WHERE stage = 'warm' AND id IN (SELECT id FROM mine))::int AS warm`;

/** The oven: the master switch and the guard (both global), the campaign's ramp ($1), what it sent today and its last
 *  batch, and the guard's window over every campaign (the guard pulls the master switch). */
export const OVEN = `
WITH g AS (SELECT value FROM settings WHERE key = 'guard'),
     since AS (SELECT greatest(now() - interval '24 hours', coalesce(((SELECT value FROM g)->>'since')::timestamptz, '-infinity')) AS t),
     win AS (SELECT s.result FROM sends s JOIN batches b ON b.id = s.batch_id
             WHERE NOT b.is_test AND s.sent_at >= (SELECT t FROM since) AND s.result <> 'pending')
SELECT
  (SELECT value FROM settings WHERE key = 'sending') AS sending,
  (SELECT value FROM g) AS guard,
  (SELECT ramp FROM mail_campaigns WHERE id = $1::smallint) AS ramp,
  (now() AT TIME ZONE 'America/Sao_Paulo')::date::text AS today,
  (SELECT count(*) FROM sends s JOIN batches b ON b.id = s.batch_id WHERE NOT b.is_test AND b.mail_campaign = $1::smallint
     AND (s.sent_at AT TIME ZONE 'America/Sao_Paulo')::date = (now() AT TIME ZONE 'America/Sao_Paulo')::date)::int AS sent_today,
  (SELECT max(created_at) FROM batches WHERE NOT is_test AND mail_campaign = $1::smallint) AS last_batch_at,
  (SELECT count(*) FROM win)::int AS window_total,
  (SELECT count(*) FROM win WHERE result = 'bounced')::int AS window_bounced,
  (SELECT count(*) FROM win WHERE result = 'deferred')::int AS window_deferred`;

/** The campaign's sends per Brasília day, the last $2 days. */
export const DAYS = `
SELECT (s.sent_at AT TIME ZONE 'America/Sao_Paulo')::date::text AS day, count(*)::int AS sent
FROM sends s JOIN batches b ON b.id = s.batch_id
WHERE NOT b.is_test AND b.mail_campaign = $1::smallint AND s.sent_at > now() - make_interval(days => $2::int)
GROUP BY 1 ORDER BY 1`;

/** Open, click and people rates by category and by text (A/B, brot_variant), for the leads that got touch 1. A
 *  person is a lead whose browser ran /welcome (any welcome event but the server's `visit`). */
export const RATES = `
WITH sent AS (SELECT DISTINCT s.lead_id FROM sends s JOIN batches b ON b.id = s.batch_id
              WHERE NOT b.is_test AND b.mail_campaign = $1::smallint AND s.touch = 1),
     l AS (SELECT l.id, l.category, brot_variant(l.code) AS variant,
                  EXISTS (SELECT 1 FROM events e WHERE e.lead_id = l.id AND e.type = 'open' AND NOT e.is_machine) AS opened,
                  EXISTS (SELECT 1 FROM events e WHERE e.lead_id = l.id AND e.type = 'click' AND NOT e.is_machine) AS clicked,
                  EXISTS (SELECT 1 FROM events e WHERE e.lead_id = l.id AND e.origin = 'welcome' AND e.type <> 'visit'
                            AND NOT e.is_machine) AS people
           FROM leads l JOIN sent ON sent.lead_id = l.id WHERE l.mail_campaign = $1::smallint)
SELECT 'category' AS kind, category::text AS key, count(*)::int AS sent,
       count(*) FILTER (WHERE opened)::int AS opened, count(*) FILTER (WHERE clicked)::int AS clicked,
       count(*) FILTER (WHERE people)::int AS people
FROM l WHERE category IS NOT NULL GROUP BY category
UNION ALL
SELECT 'variant', variant, count(*)::int, count(*) FILTER (WHERE opened)::int, count(*) FILTER (WHERE clicked)::int,
       count(*) FILTER (WHERE people)::int
FROM l GROUP BY variant`;

/** Hours from a hot lead's first email to the moment it turned hot. */
export const TO_HOT = `
SELECT extract(epoch FROM (l.hot_at - min(s.sent_at))) / 3600 AS hours
FROM leads l JOIN sends s ON s.lead_id = l.id JOIN batches b ON b.id = s.batch_id
WHERE NOT b.is_test AND b.mail_campaign = $1::smallint AND l.mail_campaign = $1::smallint AND l.hot_at IS NOT NULL
GROUP BY l.id, l.hot_at HAVING l.hot_at > min(s.sent_at)`;

/** How far the campaign's leads went in a deck ($2: investor, project…): people per slide, with its label. */
export const DECK = `
SELECT (details->>'index')::int AS idx, max(details->>'label') AS label, count(DISTINCT lead_id)::int AS leads
FROM events
WHERE type = 'screen' AND NOT is_machine AND lead_id IN (${MINE}) AND details->>'deck' = $2
  AND details->>'index' ~ '^[0-9]{1,3}$'
GROUP BY 1 ORDER BY 1`;

/** The profile each of the campaign's leads last picked on /welcome. */
export const PROFILES = `
SELECT value AS profile, count(*)::int AS people FROM (
  SELECT DISTINCT ON (lead_id) details->>'value' AS value FROM events
  WHERE type = 'profile' AND lead_id IN (${MINE}) ORDER BY lead_id, occurred_at DESC) p
WHERE value IS NOT NULL GROUP BY 1 ORDER BY 2 DESC`;

/** The campaign's newest moves on the journey, for the feed: type, when, category, no address, at most $2. A reply
 *  counts only from a person (the mailbox reader marks an out-of-office `auto`, and is_machine). */
export const FEED = `
SELECT e.type, e.details, e.occurred_at, l.code, l.category FROM events e JOIN leads l ON l.id = e.lead_id
WHERE NOT e.is_machine AND e.type IN ('click', 'gate', 'form', 'croissant', 'schedule', 'reply', 'unsubscribe')
  AND NOT (e.type = 'reply' AND e.details->>'kind' IS NOT DISTINCT FROM 'auto')
  AND l.mail_campaign = $1::smallint AND l.source IS DISTINCT FROM 'team-test'
ORDER BY e.occurred_at DESC LIMIT $2`;

/** The machine for the campaign: the collector's mark (one for all), the newest event of each origin among the
 *  campaign's leads, the replies the mailbox reader filed (people who replied, and the leads whose only answer was
 *  automatic) and the campaign's suppressed addresses; the team's test leads out. */
export const MACHINE = `
WITH mine AS (SELECT id, email FROM leads WHERE mail_campaign = $1::smallint AND source IS DISTINCT FROM 'team-test'),
     reply AS (SELECT e.lead_id, (NOT e.is_machine AND e.details->>'kind' IS DISTINCT FROM 'auto') AS person
               FROM events e JOIN mine ON mine.id = e.lead_id
               WHERE e.type = 'reply' AND e.origin = 'mailbox')
SELECT (SELECT value->>'since' FROM settings WHERE key = 'collector') AS collector_since,
       (SELECT max(created_at) FROM events WHERE origin = 'listmonk' AND lead_id IN (SELECT id FROM mine)) AS last_listmonk,
       (SELECT max(created_at) FROM events WHERE origin = 'welcome' AND lead_id IN (SELECT id FROM mine)) AS last_welcome,
       (SELECT max(created_at) FROM events WHERE origin = 'mailbox' AND lead_id IN (SELECT id FROM mine)) AS last_mailbox,
       (SELECT count(DISTINCT lead_id) FROM reply WHERE person)::int AS replies_person,
       (SELECT count(DISTINCT lead_id) FROM reply r WHERE NOT r.person
          AND NOT EXISTS (SELECT 1 FROM reply p WHERE p.person AND p.lead_id = r.lead_id))::int AS replies_auto,
       (SELECT count(*) FROM suppression WHERE email IN (SELECT email FROM mine))::int AS suppressed`;

/** Umami, on its own database, which knows no campaign: pageviews, visits and the visitors that carried a lead code,
 *  within the campaign's dates ($2 its start, $3 its end, null while it runs). */
const WINDOW = "created_at >= $2::timestamptz AND ($3::timestamptz IS NULL OR created_at < $3::timestamptz)";
export const UMAMI = `
SELECT (SELECT count(*) FROM website_event WHERE website_id = $1::uuid AND event_type = 1 AND ${WINDOW})::int AS pageviews,
       (SELECT count(DISTINCT session_id) FROM website_event WHERE website_id = $1::uuid AND ${WINDOW})::int AS visits,
       (SELECT count(DISTINCT distinct_id) FROM session WHERE website_id = $1::uuid AND distinct_id IS NOT NULL
          AND ${WINDOW})::int AS known`;
