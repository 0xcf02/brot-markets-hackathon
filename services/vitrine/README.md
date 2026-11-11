# brot-vitrine

The outreach dashboard's private API, for the team panel's **Vitrine** tab (`/dev0x/admin/vitrine`). It reads the
captação database (and Umami's, when set) and serves one overview per email campaign (`mail_campaigns`, since
2026-11-07: a new campaign opens on a clean page, counted from zero): the conveyor from the first email to the table, the
oven (sending, today's cap, the bounce guard), the rates, the investor deck, the leads that bit, the latest events and
the machine's pulse. It also takes four actions, each recorded with the partner who did it: pause or resume the
sending, set today's cap, move a lead to "in conversation", "won" or "lost", and release or deny a Croissant request.
A Croissant goes through n8n's `brot-croissant` flow, so the investor gets the same email as when it is decided from
Discord.

Bun only, no dependency (Bun's own Postgres client). Loopback only: the site's server calls it, the browser never does.

## API

Everything under `/internal/admin` needs `Authorization: Bearer <token>` and the signed-in partner as `X-Brot-Wallet`
(the full address) and `X-Brot-Actor` (URL-encoded, "CTO · 4Evd…aWHn").

| Route                                        | What                                                                                                                                                                                                                                                                                   |
| -------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `GET /healthz`                               | open: the service is up                                                                                                                                                                                                                                                                |
| `GET /internal/admin/overview?campaign=<id>` | everything the tab shows about one campaign, with `campaign` and `stages`; without the parameter, the newest campaign that is not stopped, else the highest id; an unknown one is a 404, a malformed one a 400 (`field: "campaign"`)                                                   |
| `GET /internal/admin/campaigns`              | `{ campaigns: [...] }`: each campaign (id, slug, name, status, categories, maxTouch, ramp, reason, startedAt, stoppedAt) with `totals: { leads, sent, replies }`                                                                                                                       |
| `POST /internal/admin/campaigns/:id/action`  | `{action:"start"}` (a draft or a paused one), `{action:"pause", reason}` (a running one), `{action:"resume"}` (a paused one) or `{action:"cap", cap}` (0 to 5000, today only), through `brot_panel_campaign`; a stopped campaign is a 409, the wrong state a 409, an unknown one a 404 |
| `POST /internal/admin/oven`                  | the master switch, for every campaign: `{action:"pause", reason}`, `{action:"resume"}` or `{action:"cap", cap}` (0 to 3000, today only)                                                                                                                                                |
| `POST /internal/admin/leads/:id/stage`       | `{stage:"call"\|"won"\|"lost"}`                                                                                                                                                                                                                                                        |
| `POST /internal/admin/croissant/:id`         | `{decision:"approve"\|"deny"}`, through n8n with `via:"panel"`                                                                                                                                                                                                                         |

No answer carries an address or a name: a lead is its code and its category. A refusal is `{ error, message, field? }`.

Every read of an overview takes the campaign as `$1` (leads by `leads.mail_campaign`, sends and batches by
`batches.mail_campaign`, events by their lead); only the master switch (`settings.sending`) and the bounce guard's
window are global. Umami, which knows no campaign, is counted within the campaign's dates. This needs migrations
brot-016 to brot-018 (`brot-interno/infra/captacao/initdb/schema/`) applied first: on a database without
`mail_campaigns` every overview fails.

## Settings

`.env.example` lists them. Secrets come as files (`*_FILE`): the two database URLs, the token and n8n's secret.

## Install (the shared VPS; needs the founder's yes)

1. Apply `brot-interno/infra/captacao/initdb/schema/brot-011-vitrine.sql` to `brot` and set the `vitrine` role's
   password (`ALTER ROLE vitrine PASSWORD …`, typed on the server, never in a file in the repository).
2. Give a read-only role `SELECT` on Umami's `website_event` and `session` (the app's own role cannot read them).
3. Rebuild and import n8n's `brot-croissant` flow (`build-brot-croissant.mjs`), so `via:"panel"` is kept.
4. A system user `brot-vitrine`, its root-owned copy of the pinned Bun at `/usr/local/lib/brot-vitrine/bun`, the
   release at `/srv/brot-markets/vitrine/current`, `/etc/brot-markets/vitrine.env`, and the four credential files of
   `deploy/vps/brot-vitrine.service` (root, 0400). The token file is the same as brot-site's
   `/etc/brot-markets/admin-vitrine-token`: create it before a site release with Vitrine is started.
5. `systemd-analyze security brot-vitrine.service`, one start, `curl -s http://127.0.0.1:4320/healthz`, enable; then
   the site release with `ADMIN_VITRINE_URL`.

## Reads that wait on a grant (2026-11-03)

The oven's queue (who is due now, who is past due with no approved text) reads the `brot_due` view, and the counter's
open call requests read `call_requests` (migration brot-014). `brot-011-vitrine.sql` grants neither, so each overview
first asks Postgres (`to_regclass` and `has_table_privilege`, `queries-guarded.ts`) and skips what the `vitrine` role
cannot read: the page then shows the queue as "unknown" and the counter without calls, never a failed page. To turn
them on, on `brot`: `GRANT SELECT ON brot_due TO vitrine;` and, once brot-014 is applied,
`GRANT SELECT ON call_requests TO vitrine;`.

## Tests

`bun test tests/vitrine` (the service) and `bun test app/features/admin/vitrine` (the panel's side).
