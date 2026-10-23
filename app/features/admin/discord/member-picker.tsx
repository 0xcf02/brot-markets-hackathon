/**
 * Purpose: the "who" picker of the Invites and Points forms: type two letters of a member's name and pick from the
 *          bot's matches (GET /admin/bot/members?q=, at most 25, through the panel's own route; the browser never calls
 *          the bot). A pause of 300 ms before each search; an answer that arrives after a newer one is dropped. The
 *          picked member shows with a "Change" button.
 * Version: 0.1.0
 * Sprint:  the admin panel's Bot-Discord tab (2026-10-22)
 */
"use client";

import { useEffect, useId, useState } from "react";

import { Button } from "@/components/ui/button";
import { TextInput } from "@/components/ui/field";
import { BASE_PATH } from "@/lib/base-path";
import type { Member } from "./schemas";

export type Picked = { id: string; name: string } | null;

type Search = { q: string; members: Member[]; failed: boolean };

export function MemberPicker(props: { label: string; help?: string; value: Picked; onChange: (m: Picked) => void }) {
  const id = useId();
  const [q, setQ] = useState("");
  const [found, setFound] = useState<Search>({ q: "", members: [], failed: false });
  const term = q.trim();

  useEffect(() => {
    if (term.length < 2) return;
    let live = true;
    const timer = window.setTimeout(async () => {
      try {
        const answer = await fetch(`${BASE_PATH}/admin/bot/members?q=${encodeURIComponent(term)}`, {
          cache: "no-store",
        });
        const json = (await answer.json()) as { members?: Member[] };
        if (live) setFound({ q: term, members: answer.ok ? (json.members ?? []) : [], failed: !answer.ok });
      } catch {
        if (live) setFound({ q: term, members: [], failed: true });
      }
    }, 300);
    return () => {
      live = false;
      window.clearTimeout(timer);
    };
  }, [term]);

  if (props.value)
    return (
      <div className="flex flex-col gap-1.5">
        <span className="text-xs font-medium text-muted">{props.label}</span>
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-sm font-medium">{props.value.name}</span>
          <code className="text-xs text-dim">{props.value.id}</code>
          <Button variant="quiet" small onClick={() => props.onChange(null)}>
            Change
          </Button>
        </div>
      </div>
    );
  const shown = term.length >= 2 && found.q === term ? found : null;
  return (
    <div className="flex flex-col gap-1.5">
      <label htmlFor={id} className="text-xs font-medium text-muted">
        {props.label}
      </label>
      <TextInput
        id={id}
        value={q}
        onChange={(e) => setQ(e.target.value)}
        placeholder="Type a name"
        autoComplete="off"
        aria-describedby={`${id}-help`}
      />
      <p id={`${id}-help`} className="m-0 text-xs text-muted" aria-live="polite">
        {shown?.failed
          ? "The members could not be read."
          : shown && shown.members.length === 0
            ? "No member matches."
            : (props.help ?? "Two letters at least.")}
      </p>
      {shown && shown.members.length > 0 ? (
        <ul className="m-0 max-h-56 list-none overflow-y-auto rounded-sm border border-line p-1" aria-label="Matches">
          {shown.members.map((m) => (
            <li key={m.id}>
              <button
                type="button"
                onClick={() => (props.onChange({ id: m.id, name: m.name }), setQ(""))}
                className="flex w-full min-h-10 items-baseline gap-2 rounded-sm px-2 text-left text-sm hover:bg-row-hover"
              >
                <span className="font-medium">{m.name}</span>
                <span className="truncate text-xs text-dim">@{m.username}</span>
              </button>
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}
