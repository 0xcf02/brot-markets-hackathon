/**
 * Purpose: the shapes the Discord bot's admin API answers (ADMIN-API.md, beside this file, is the contract), as zod
 *          schemas: every answer is checked against its schema on the server before the panel draws a byte of it, so a
 *          bot released from another contract shows "malformed", never a broken page. Unknown fields are dropped, so
 *          the bot may add one without breaking the panel; a missing or mistyped one is refused. Times are milliseconds
 *          since 1970, Discord ids strings.
 * Version: 0.1.0
 * Sprint:  the admin panel's Bot-Discord tab (2026-10-22)
 */
import { z } from "zod";

const whole = z.number().int();
const count = whole.nonnegative();
const ms = whole.nonnegative();

export const PersonSchema = z.object({ id: z.string(), name: z.string().nullable() });

export const MEETING_STATUSES = ["recording", "queued", "transcribing", "summarizing", "done", "failed"] as const;
export const MeetingSchema = z.object({
  id: whole.positive(),
  title: z.string(),
  channelName: z.string(),
  startedAt: ms,
  endedAt: ms.nullable(),
  status: z.enum(MEETING_STATUSES),
  durationS: count,
  speakers: z.array(PersonSchema),
  hasSummary: z.boolean(),
  error: z.string().nullable(),
  startedBy: PersonSchema,
});

export const LANGUAGES = ["pt", "en", "auto"] as const;
export const MODELS = ["small", "medium", "large-v3-turbo"] as const;
export const SettingsSchema = z.object({
  gate: z.object({ minAccountDays: whole, raidJoins: whole, raidSeconds: whole, autoLockdown: z.boolean() }),
  tickets: z.object({ perHour: whole }),
  points: z.object({ bugFixed: whole, securityFixed: whole, ideaAdopted: whole }),
  meet: z.object({
    language: z.enum(LANGUAGES),
    model: z.enum(MODELS),
    summary: z.boolean(),
    postToTeam: z.boolean(),
    emailPartners: z.boolean(),
    aloneMinutes: whole,
    maxHours: whole,
    audioDays: whole,
  }),
});

export const SettingsReadSchema = z.object({
  settings: SettingsSchema,
  limits: z.record(z.string(), z.object({ min: whole, max: whole })),
  updatedAt: ms.nullable(),
  updatedBy: z.string().nullable(),
});

export const OverviewSchema = z.object({
  release: z.string().nullable(),
  startedAt: ms,
  gateway: z.enum(["ready", "connecting", "stopped", "off"]),
  modules: z.object({
    tickets: z.boolean(),
    invites: z.boolean(),
    gate: z.boolean(),
    points: z.boolean(),
    meet: z.boolean(),
    summary: z.boolean(),
  }),
  lockdown: z.boolean().nullable(),
  counts: z.object({
    ticketsOpen: count,
    ticketsClosed: count,
    trackedLinks: count,
    trackedJoins: count,
    pointHolders: count,
    meetings: count,
  }),
  activeMeeting: MeetingSchema.nullable(),
});

export const LockdownSchema = z.object({ lockdown: z.boolean() });

export const TICKET_STATUSES = ["open", "closed", "all"] as const;
export const TicketsSchema = z.object({
  tickets: z.array(
    z.object({
      id: whole,
      kind: z.enum(["bug", "idea", "security"]),
      status: z.string(),
      /** The status in words, as the bot shows it ("Fixed on devnet"). */
      statusLabel: z.string(),
      title: z.string(),
      author: PersonSchema,
      url: z.string().nullable(),
      createdAt: ms,
      updatedAt: ms,
      closedAt: ms.nullable(),
    }),
  ),
  counts: z.object({ open: count, closed: count, byStatus: z.record(z.string(), count) }),
});

export const InviteLinkSchema = z.object({
  code: z.string(),
  url: z.string(),
  label: z.string(),
  owner: PersonSchema.nullable(),
  createdBy: PersonSchema,
  createdAt: ms,
  joined: count,
  stayed: count,
  left: count,
  rejoins: count,
});
export const InvitesSchema = z.object({ links: z.array(InviteLinkSchema), untracked: count });
export const InviteCreatedSchema = z.object({ link: InviteLinkSchema });

export const PointsSchema = z.object({
  leaderboard: z.array(z.object({ person: PersonSchema, total: whole, rank: whole.positive() })),
  recent: z.array(
    z.object({
      person: PersonSchema,
      delta: whole,
      reason: z.string(),
      ref: z.string(),
      by: z.string().nullable(),
      at: ms,
    }),
  ),
  pays: SettingsSchema.shape.points,
});
export const PointsAwardedSchema = z.object({ total: whole });

export const MembersSchema = z.object({
  members: z.array(z.object({ id: z.string(), name: z.string(), username: z.string() })).max(25),
});

export const TEXT_KEYS = ["welcome", "rules", "links", "faq", "beta"] as const;
export const TextSchema = z.object({
  key: z.enum(TEXT_KEYS),
  channel: z.object({ id: z.string(), name: z.string() }).nullable(),
  messageId: z.string().nullable(),
  url: z.string().nullable(),
  title: z.string(),
  body: z.string(),
});
export const TextsSchema = z.object({ texts: z.array(TextSchema) });
export const TextSavedSchema = z.object({ text: TextSchema });

export const MeetingsSchema = z.object({ meetings: z.array(MeetingSchema) });
export const MeetingDetailSchema = z.object({
  meeting: MeetingSchema,
  summary: z.string().nullable(),
  lines: z.array(z.object({ atMs: ms, speaker: PersonSchema, text: z.string() })),
});
export const MeetingSavedSchema = z.object({ meeting: MeetingSchema });

export const AuditSchema = z.object({
  entries: z.array(z.object({ id: whole, at: ms, actor: z.string(), action: z.string(), detail: z.string() })),
});

/** A refusal's body: `message` is a short English sentence the panel may show as it is. */
export const BotErrorSchema = z.object({ error: z.string(), field: z.string().optional(), message: z.string() });

export type Person = z.infer<typeof PersonSchema>;
export type Meeting = z.infer<typeof MeetingSchema>;
export type MeetingStatus = Meeting["status"];
export type Settings = z.infer<typeof SettingsSchema>;
export type SettingsRead = z.infer<typeof SettingsReadSchema>;
export type Limits = SettingsRead["limits"];
export type Overview = z.infer<typeof OverviewSchema>;
export type Tickets = z.infer<typeof TicketsSchema>;
export type TicketStatus = (typeof TICKET_STATUSES)[number];
export type Invites = z.infer<typeof InvitesSchema>;
export type Points = z.infer<typeof PointsSchema>;
export type Member = z.infer<typeof MembersSchema>["members"][number];
export type Text = z.infer<typeof TextSchema>;
export type TextKey = Text["key"];
export type MeetingDetail = z.infer<typeof MeetingDetailSchema>;
export type AuditEntry = z.infer<typeof AuditSchema>["entries"][number];
