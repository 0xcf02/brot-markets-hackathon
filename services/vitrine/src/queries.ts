/**
 * Purpose: every read the Vitrine tab makes on the captação database, as plain SQL with numbered parameters. Test
 *          batches never count; a person counts once per step (distinct leads), and machine opens (is_machine) never
 *          count, nor do the team's own test leads (source 'team-test'). Times are read in Brasília, the team's
 *          clock and the ramp's (brot_claim_batch). Each query was run against the live database, read only, on
 *          2026-11-02 and again on 2026-11-03.
 * Version: 0.2.0 (2026-11-03: "Asked" split into Deck and Croissant, test leads out; 0.1.0, 2026-11-02)
 * Sprint:  Vitrine, the outreach dashboard (2026-11-02)
 */

/** The journey, step by step: each a count of people (sends for the first two). "Deck" is a deck opened past the
 *  gate and "Croissant" a Croissant asked for, the two moments the bot tells the partners about (Lucas, 2026-11-03:
 *  the old "Asked" also counted gate emails and forms, and read as seven Croissant requests when there was one). */
export const CONVEYOR = `
WITH real AS (SELECT s.* FROM sends s JOIN batches b ON b.id = s.batch_id WHERE NOT b.is_test),
     team AS (SELECT id FROM leads WHERE source = 'team-test'),
     human AS (SELECT * FROM events WHERE NOT is_machine AND (lead_id IS NULL OR lead_id NOT IN (SELECT id FROM team)))
SELECT
  (SELECT count(*) FROM real)::int AS sent,
  (SELECT count(*) FROM real WHERE result = 'delivered')::int AS delivered,
  (SELECT count(DISTINCT lead_id) FROM human WHERE type = 'open')::int AS opened,
  (SELECT count(DISTINCT lead_id) FROM human WHERE type = 'click')::int AS clicked,
  (SELECT count(DISTINCT lead_id) FROM human WHERE origin = 'welcome' AND lead_id IS NOT NULL)::int AS welcome,
  (SELECT count(DISTINCT lead_id) FROM human WHERE type = 'gate' AND details->>'step' = 'opened')::int AS deck,
  (SELECT count(DISTINCT lead_id) FROM human WHERE type = 'croissant' AND details->>'step' = 'asked')::int AS croissant,
  (SELECT count(*) FROM leads WHERE stage IN ('hot', 'call', 'won') AND id NOT IN (SELECT id FROM team))::int AS hot,
  (SELECT count(*) FROM leads WHERE stage IN ('call', 'won') AND id NOT IN (SELECT id FROM team))::int AS table_,
  (SELECT count(*) FROM leads WHERE stage = 'warm' AND id NOT IN (SELECT id FROM team))::int AS warm`;

/** The oven: the sending and guard settings, what went out today, the last batch and the guard's window. */
export const OVEN = `
WITH g AS (SELECT value FROM settings WHERE key = 'guard'),
     since AS (SELECT greatest(now() - interval '24 hours', coalesce(((SELECT value FROM g)->>'since')::timestamptz, '-infinity')) AS t),
     win AS (SELECT s.result FROM sends s JOIN batches b ON b.id = s.batch_id
             WHERE NOT b.is_test AND s.sent_at >= (SELECT t FROM since) AND s.result <> 'pending')
SELECT
  (SELECT value FROM settings WHERE key = 'sending') AS sending,
  (SELECT value FROM g) AS guard,
  (SELECT value FROM settings WHERE key = 'ramp') AS ramp,
  (now() AT TIME ZONE 'America/Sao_Paulo')::date::text AS today,
  (SELECT count(*) FROM sends s JOIN batches b ON b.id = s.batch_id WHERE NOT b.is_test
     AND (s.sent_at AT TIME ZONE 'America/Sao_Paulo')::date = (now() AT TIME ZONE 'America/Sao_Paulo')::date)::int AS sent_today,
  (SELECT max(created_at) FROM batches WHERE NOT is_test) AS last_batch_at,
  (SELECT count(*) FROM win)::int AS window_total,
  (SELECT count(*) FROM win WHERE result = 'bounced')::int AS window_bounced,
  (SELECT count(*) FROM win WHERE result = 'deferred')::int AS window_deferred`;

/** Sends per Brasília day, the last $1 days. */
export const DAYS = `
SELECT (s.sent_at AT TIME ZONE 'America/Sao_Paulo')::date::text AS day, count(*)::int AS sent
FROM sends s JOIN batches b ON b.id = s.batch_id
WHERE NOT b.is_test AND s.sent_at > now() - make_interval(days => $1::int)
GROUP BY 1 ORDER BY 1`;

/** Open and click rates by category and by text (A/B, brot_variant), for the leads that got touch 1. */
export const RATES = `
WITH sent AS (SELECT DISTINCT s.lead_id FROM sends s JOIN batches b ON b.id = s.batch_id WHERE NOT b.is_test AND s.touch = 1),
     l AS (SELECT l.id, l.category, brot_variant(l.code) AS variant,
                  EXISTS (SELECT 1 FROM events e WHERE e.lead_id = l.id AND e.type = 'open' AND NOT e.is_machine) AS opened,
                  EXISTS (SELECT 1 FROM events e WHERE e.lead_id = l.id AND e.type = 'click' AND NOT e.is_machine) AS clicked
           FROM leads l JOIN sent ON sent.lead_id = l.id)
SELECT 'category' AS kind, category::text AS key, count(*)::int AS sent,
       count(*) FILTER (WHERE opened)::int AS opened, count(*) FILTER (WHERE clicked)::int AS clicked
FROM l WHERE category IS NOT NULL GROUP BY category
UNION ALL
SELECT 'variant', variant, count(*)::int, count(*) FILTER (WHERE opened)::int, count(*) FILTER (WHERE clicked)::int
FROM l GROUP BY variant`;

/** Hours from a hot lead's first email to the moment it turned hot. */
export const TO_HOT = `
SELECT extract(epoch FROM (l.hot_at - min(s.sent_at))) / 3600 AS hours
FROM leads l JOIN sends s ON s.lead_id = l.id JOIN batches b ON b.id = s.batch_id
WHERE NOT b.is_test AND l.hot_at IS NOT NULL GROUP BY l.id, l.hot_at HAVING l.hot_at > min(s.sent_at)`;

/** How far known leads went in a deck ($1: investor, project…): people per slide, with the slide's label. */
export const DECK = `
SELECT (details->>'index')::int AS idx, max(details->>'label') AS label, count(DISTINCT lead_id)::int AS leads
FROM events
WHERE type = 'screen' AND NOT is_machine AND lead_id IS NOT NULL AND details->>'deck' = $1
  AND details->>'index' ~ '^[0-9]{1,3}$'
GROUP BY 1 ORDER BY 1`;

/** The profile each known lead last picked on /welcome. */
export const PROFILES = `
SELECT value AS profile, count(*)::int AS people FROM (
  SELECT DISTINCT ON (lead_id) details->>'value' AS value FROM events
  WHERE type = 'profile' AND lead_id IS NOT NULL ORDER BY lead_id, occurred_at DESC) p
WHERE value IS NOT NULL GROUP BY 1 ORDER BY 2 DESC`;

/** The counter: warm and hotter leads and every open Croissant request, the newest move first, at most $1. Each with
 *  its name, email and the newest X/Telegram handle it typed in an ask, so a partner knows whom to write to (Lucas,
 *  2026-11-02). */
export const COUNTER = `
WITH pick AS (
  SELECT l.id FROM leads l WHERE l.stage IN ('warm', 'hot', 'call') AND l.source <> 'team-test'
  UNION SELECT c.lead_id FROM croissant_requests c JOIN leads t ON t.id = c.lead_id
        WHERE c.status = 'requested' AND t.source <> 'team-test')
SELECT l.id, l.code, l.name, l.email, l.category, l.stage, l.points, l.profile,
       (SELECT e.details->'fields'->>'handle' FROM events e
         WHERE e.lead_id = l.id AND e.type = 'form' AND btrim(coalesce(e.details->'fields'->>'handle', '')) <> ''
         ORDER BY e.occurred_at DESC LIMIT 1) AS handle,
       (SELECT count(DISTINCT details->>'index') FROM events e WHERE e.lead_id = l.id AND e.type = 'screen')::int AS slides,
       last.type AS last_type, last.details AS last_details, last.occurred_at AS last_at,
       c.id AS croissant_id, c.status AS croissant_status, c.requested_at AS croissant_at
FROM leads l JOIN pick ON pick.id = l.id
LEFT JOIN croissant_requests c ON c.lead_id = l.id
LEFT JOIN LATERAL (SELECT type, details, occurred_at FROM events e
                   WHERE e.lead_id = l.id AND NOT e.is_machine ORDER BY occurred_at DESC LIMIT 1) last ON true
ORDER BY (c.status = 'requested') DESC NULLS LAST, coalesce(last.occurred_at, l.updated_at) DESC
LIMIT $1`;

/** The newest moves on the journey, for Baked's line and the feed: type, when, category, no address. */
export const FEED = `
SELECT e.type, e.details, e.occurred_at, l.code, l.category FROM events e LEFT JOIN leads l ON l.id = e.lead_id
WHERE NOT e.is_machine AND e.type IN ('click', 'gate', 'form', 'croissant', 'schedule', 'reply', 'unsubscribe')
  AND l.source IS DISTINCT FROM 'team-test'
ORDER BY e.occurred_at DESC LIMIT $1`;

/** The machine: the collector's mark and the newest event of each origin. */
export const MACHINE = `
SELECT (SELECT value->>'since' FROM settings WHERE key = 'collector') AS collector_since,
       (SELECT max(created_at) FROM events WHERE origin = 'listmonk') AS last_listmonk,
       (SELECT max(created_at) FROM events WHERE origin = 'welcome') AS last_welcome,
       (SELECT count(*) FROM suppression)::int AS suppressed`;

/** Umami, on its own database: pageviews, visits and the visitors that carried a lead code. */
export const UMAMI = `
SELECT (SELECT count(*) FROM website_event WHERE website_id = $1::uuid AND event_type = 1)::int AS pageviews,
       (SELECT count(DISTINCT session_id) FROM website_event WHERE website_id = $1::uuid)::int AS visits,
       (SELECT count(DISTINCT distinct_id) FROM session WHERE website_id = $1::uuid AND distinct_id IS NOT NULL)::int AS known`;
