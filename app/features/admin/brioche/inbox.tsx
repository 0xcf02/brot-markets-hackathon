/**
 * Purpose: the partner's inbox (/admin/brioche/avisos, docs/technical/BRIOCHE.md §2.2): his notices grouped by day,
 *          newest first, 50 at a time with "Show older"; All or Unread, and one kind; "Mark all as read"; a notice
 *          read here also counts as read in Discord, and the bell is told the new number at once. Opening a notice
 *          goes to its card's own link, which opens the card and marks its other notices read too.
 * Version: 0.2.0
 * Sprint:  Brioche Q3, 2026-11-02; Q4 (a link from another service opens the site), 2026-11-02
 */
"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { CheckCheck } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Notice as Banner } from "@/components/ui/notice";
import { Segmented } from "@/components/ui/segmented";
import { api } from "./api";
import { tellUnread } from "./bell";
import { Baked } from "./bits";
import { NOTICES } from "./copy-notices";
import { byDay, type InboxFilter, inboxPath, noticeHref } from "./notice-logic";
import { NoticeRow } from "./notice-row";
import type { InboxPage, Notice } from "./notice-types";
import type { Member } from "./types";

const T = NOTICES.inbox;
const PAGE = 50;

type Props = { initial: InboxPage; members: Member[]; kinds: { kind: string; label: string }[] };

const dayName = (label: "today" | "yesterday" | number) =>
  label === "today"
    ? T.today
    : label === "yesterday"
      ? T.yesterday
      : new Date(label).toLocaleDateString(undefined, { weekday: "long", day: "numeric", month: "long" });

export function Inbox({ initial, members, kinds }: Props) {
  const router = useRouter();
  const [filter, setFilter] = useState<InboxFilter>({ unread: false, kind: null });
  const [notices, setNotices] = useState(initial.notices);
  const [more, setMore] = useState(initial.notices.length === PAGE);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [now, setNow] = useState(() => Date.now());

  useEffect(() => tellUnread(initial.unread), [initial.unread]);
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 60_000);
    return () => clearInterval(t);
  }, []);

  const load = async (next: InboxFilter, before?: number) => {
    setBusy(true);
    const r = await api<InboxPage>("GET", inboxPath(next, before));
    setBusy(false);
    if (!r.ok) return setError(r.refusal.message);
    setError(null);
    setNotices((old) => (before === undefined ? r.data.notices : [...old, ...r.data.notices]));
    setMore(r.data.notices.length === PAGE);
    tellUnread(r.data.unread);
  };

  const refilter = (next: InboxFilter) => {
    setFilter(next);
    void load(next);
  };

  const markRead = async (body: { ids: number[] } | { all: true }) => {
    const r = await api<{ unread: number }>("POST", "notices/read", body);
    if (!r.ok) return setError(r.refusal.message);
    const at = Date.now();
    const hit = (n: Notice) => "all" in body || body.ids.includes(n.id);
    setNotices((old) =>
      filter.unread ? old.filter((n) => !hit(n)) : old.map((n) => (hit(n) && !n.readAt ? { ...n, readAt: at } : n)),
    );
    tellUnread(r.data.unread);
  };

  const open = async (n: Notice) => {
    if (n.readAt === null) await markRead({ ids: [n.id] });
    const href = noticeHref(n);
    if (href?.startsWith("https://")) window.location.assign(href);
    else if (href) router.push(href);
  };

  const days = byDay(notices, now);
  return (
    <div className="grid min-w-0 grid-cols-1 gap-4" data-testid="brioche-inbox">
      <div className="flex flex-wrap items-center gap-2">
        <Segmented
          label={T.title}
          items={[
            { id: "all", label: T.all },
            { id: "unread", label: T.unread },
          ]}
          value={filter.unread ? "unread" : "all"}
          onChange={(id) => refilter({ ...filter, unread: id === "unread" })}
        />
        <label className="flex items-center gap-2 text-sm text-muted">
          <span className="sr-only">{T.kind}</span>
          <select
            value={filter.kind ?? ""}
            onChange={(e) => refilter({ ...filter, kind: e.target.value || null })}
            className="min-h-9 rounded-sm border border-field-line bg-panel px-2 text-sm text-text"
          >
            <option value="">{T.anyKind}</option>
            {kinds.map((k) => (
              <option key={k.kind} value={k.kind}>
                {k.label}
              </option>
            ))}
          </select>
        </label>
        <Button variant="secondary" small className="ml-auto" onClick={() => void markRead({ all: true })}>
          <CheckCheck className="size-3.5" aria-hidden="true" />
          {T.readAll}
        </Button>
      </div>
      {error ? (
        <Banner tone="warn" onClose={() => setError(null)}>
          {error}
        </Banner>
      ) : null}
      {notices.length === 0 && !busy ? (
        <div className="flex items-center gap-4 rounded-[var(--r-lg)] border border-dashed border-line-strong px-4 py-3">
          <Baked pose="deadpan" width={96} />
          <div>
            <p className="m-0 font-display text-xl font-bold">{T.none}</p>
            <p className="m-0 text-sm text-muted">{T.noneText}</p>
          </div>
        </div>
      ) : null}
      {days.map((day) => (
        <section key={day.key} className="grid min-w-0 grid-cols-1 gap-2" aria-label={dayName(day.label)}>
          <h2 className="m-0 text-xs font-semibold uppercase tracking-wide text-dim" suppressHydrationWarning>
            {dayName(day.label)}
          </h2>
          <ol className="m-0 grid min-w-0 list-none grid-cols-1 gap-2 p-0">
            {day.notices.map((n) => (
              <NoticeRow
                key={n.id}
                notice={n}
                members={members}
                onOpen={(x) => void open(x)}
                onRead={(x) => void markRead({ ids: [x.id] })}
              />
            ))}
          </ol>
        </section>
      ))}
      {busy ? <p className="m-0 text-sm text-dim">{T.loading}</p> : null}
      {more && !busy ? (
        <Button variant="secondary" onClick={() => void load(filter, notices[notices.length - 1]?.id)}>
          {T.more}
        </Button>
      ) : null}
    </div>
  );
}
