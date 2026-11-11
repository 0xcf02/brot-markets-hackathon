/**
 * Purpose: the Discord part of the notice settings (docs/technical/BRIOCHE.md §2.5): whether this partner's Discord
 *          account is linked; "Link Discord" asks the service for a 6-digit code (10 minutes, once) and shows the
 *          command to type in Discord; "I typed it" reads the settings again; "Unlink" asks first, then erases the link.
 * Version: 0.1.0
 * Sprint:  Brioche Q3, 2026-11-02
 */
"use client";

import { useState } from "react";
import { Link2, Unlink } from "lucide-react";

import { Button } from "@/components/ui/button";
import { api } from "./api";
import { NOTICES } from "./copy-notices";
import type { LinkCode } from "./notice-types";

const T = NOTICES.discord;
const clock = (ms: number) => new Date(ms).toLocaleTimeString(undefined, { hour: "2-digit", minute: "2-digit" });

type Props = { linked: boolean; onChanged: () => void; onError: (message: string) => void };

export function DiscordLink({ linked, onChanged, onError }: Props) {
  const [code, setCode] = useState<LinkCode | null>(null);

  const ask = async () => {
    const r = await api<LinkCode>("POST", "me/discord/code");
    if (r.ok) setCode(r.data);
    else onError(r.refusal.message);
  };

  const unlink = async () => {
    if (!window.confirm(T.unlinkAsk)) return;
    const r = await api("DELETE", "me/discord");
    if (!r.ok) return onError(r.refusal.message);
    setCode(null);
    onChanged();
  };

  return (
    <div className="grid min-w-0 grid-cols-1 gap-3">
      <p className="m-0 text-sm text-muted" role="status">
        {linked ? T.linked : T.unlinked}
      </p>
      {linked ? (
        <span>
          <Button variant="secondary" onClick={() => void unlink()}>
            <Unlink className="size-4" aria-hidden="true" />
            {T.unlink}
          </Button>
        </span>
      ) : code ? (
        <div className="grid min-w-0 grid-cols-1 gap-2 rounded-[var(--r)] border border-line-strong bg-raised px-3 py-3">
          <code className="break-all font-display text-lg font-bold text-text" data-testid="brioche-link-code">
            {T.code(code.code)}
          </code>
          <span className="text-xs text-dim" suppressHydrationWarning>
            {T.expires(clock(code.expiresAt))}
          </span>
          <span className="flex flex-wrap gap-2">
            <Button small onClick={onChanged}>
              {T.refresh}
            </Button>
            <Button variant="secondary" small onClick={() => void ask()}>
              {T.link}
            </Button>
          </span>
        </div>
      ) : (
        <span>
          <Button onClick={() => void ask()}>
            <Link2 className="size-4" aria-hidden="true" />
            {T.link}
          </Button>
        </span>
      )}
    </div>
  );
}
