/**
 * Purpose: the notification center's shapes as brot-brioche answers them (services/brioche/README.md, "Q3"): a
 *          notice in the inbox, a page of the inbox, a partner's settings (switches by kind and channel, pause, quiet
 *          hours, time zone, automatic following, whether Discord is linked) with the kinds' labels, the link code,
 *          and what a partner follows on one board. Times are milliseconds since 1970, null when unset.
 * Version: 0.2.0
 * Sprint:  Brioche Q3 (docs/technical/BRIOCHE.md §2), 2026-11-02; Q4 (another service's notices), 2026-11-02
 */
export type Notice = {
  id: number;
  kind: string;
  /** In Portuguese, as the service and Discord write it. */
  title: string;
  lines: string[];
  cardId: string | null;
  boardId: string | null;
  actor: string | null;
  at: number;
  updatedAt: number;
  readAt: number | null;
  /** Q4: who raised it: "brioche" for the boards' own, "pretzel" or "captacao" for another service's. */
  source?: string;
  /** Q4: where another service's notice leads, always under https://brot.markets/ (the service checks). */
  link?: string | null;
};

export type InboxPage = { notices: Notice[]; unread: number };

export type Channel = "panel" | "discord";
export type AutoFollow = { create: boolean; assigned: boolean; comment: boolean };
export type Pause = "1h" | "8h" | "tomorrow" | "always" | "off";

export type NoticeSettings = {
  switches: Record<string, Record<Channel, boolean>>;
  pausedUntil: number | null;
  quietFrom: string | null;
  quietTo: string | null;
  timeZone: string;
  autoFollow: AutoFollow;
  discordLinked: boolean;
  kinds: { kind: string; label: string; source?: string }[];
};

export type LinkCode = { code: string; expiresAt: number };

export type Following = { board: boolean; lists: string[]; cards: string[]; muted: string[] };
export type FollowTarget = "board" | "list" | "card";
/** POST /follows: follow or unfollow a board, list or card, or silence a card. */
export type FollowBody = { kind: FollowTarget; id: string; follow?: boolean; muted?: boolean };
