/**
 * Purpose: a partner's notice settings (/admin/brioche/settings, docs/technical/BRIOCHE.md §2.3), only his own: the
 *          table of switches (notice-switches.tsx), "Pause everything" (1 hour, 8 hours, until tomorrow, until turned
 *          back on, or resume), Discord's quiet hours, his time zone, the automatic following rules, and the Discord
 *          link (discord-link.tsx). Every change goes to the service at once, and the screen shows its answer.
 * Version: 0.1.0
 * Sprint:  Brioche Q3, 2026-11-02
 */
"use client";

import { type ReactNode, useState } from "react";

import { Button } from "@/components/ui/button";
import { Notice as Banner } from "@/components/ui/notice";
import { api } from "./api";
import { when } from "./bits";
import { NOTICES } from "./copy-notices";
import { DiscordLink } from "./discord-link";
import { pausedForGood } from "./notice-logic";
import { NoticeSwitches } from "./notice-switches";
import type { AutoFollow, Channel, NoticeSettings, Pause } from "./notice-types";

const T = NOTICES.settings;
const PAUSES: Pause[] = ["1h", "8h", "tomorrow", "always", "off"];
const field = "min-h-9 rounded-sm border border-field-line bg-panel px-2 text-sm text-text [color-scheme:inherit]";

const zones = (current: string): string[] => {
  const all = typeof Intl.supportedValuesOf === "function" ? Intl.supportedValuesOf("timeZone") : [];
  return all.includes(current) ? all : [current, ...all];
};

function Part({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="grid min-w-0 grid-cols-1 gap-3 rounded-[var(--r-lg)] border border-line px-4 py-4">
      <h2 className="m-0 font-display text-xl font-bold">{title}</h2>
      {children}
    </section>
  );
}

export function NoticeSettingsView({ initial }: { initial: NoticeSettings }) {
  const [s, setS] = useState(initial);
  const [error, setError] = useState<string | null>(null);
  const [quiet, setQuiet] = useState({ from: initial.quietFrom ?? "23:00", to: initial.quietTo ?? "08:00" });

  const send = async (method: "GET" | "PATCH" | "POST", path: string, body?: unknown) => {
    const r = await api<Omit<NoticeSettings, "kinds">>(method, path, body);
    if (!r.ok) return setError(r.refusal.message);
    setError(null);
    setS((old) => ({ ...old, ...r.data }));
  };
  const patch = (body: Record<string, unknown>) => void send("PATCH", "me/settings", body);
  const onSwitch = (kind: string, channel: Channel, enabled: boolean) => {
    setS((old) => ({ ...old, switches: { ...old.switches, [kind]: { ...old.switches[kind], [channel]: enabled } } }));
    void send("POST", "me/switches", { kind, channel, enabled });
  };

  const until = s.pausedUntil;
  const paused = until === null ? T.notPaused : pausedForGood(until) ? T.pausedAlways : T.pausedUntil(when(until));
  return (
    <div className="grid min-w-0 grid-cols-1 gap-4" data-testid="brioche-notice-settings">
      {error ? (
        <Banner tone="warn" onClose={() => setError(null)}>
          {error}
        </Banner>
      ) : null}
      <Part title={T.table}>
        <NoticeSwitches settings={s} onSwitch={onSwitch} />
      </Part>
      <Part title={T.pause}>
        <p className="m-0 text-sm text-muted" role="status" suppressHydrationWarning>
          {paused}
        </p>
        <span className="flex flex-wrap gap-2">
          {PAUSES.map((p) => (
            <Button
              key={p}
              variant="secondary"
              small
              disabled={p === "off" && until === null}
              onClick={() => patch({ pause: p })}
            >
              {T.pauses[p]}
            </Button>
          ))}
        </span>
      </Part>
      <Part title={T.quiet}>
        <p className="m-0 text-sm text-muted">{T.quietText}</p>
        <div className="flex flex-wrap items-end gap-3">
          {(["from", "to"] as const).map((k) => (
            <label key={k} className="grid gap-1 text-xs text-dim">
              {T[k]}
              <input
                type="time"
                value={quiet[k]}
                onChange={(e) => setQuiet((q) => ({ ...q, [k]: e.target.value }))}
                className={field}
              />
            </label>
          ))}
          <Button small onClick={() => patch({ quietFrom: quiet.from, quietTo: quiet.to })}>
            {T.saveQuiet}
          </Button>
          <Button
            variant="quiet"
            small
            disabled={s.quietFrom === null}
            onClick={() => patch({ quietFrom: null, quietTo: null })}
          >
            {T.clearQuiet}
          </Button>
        </div>
        <label className="grid max-w-sm gap-1 text-xs text-dim">
          {T.zone}
          <select value={s.timeZone} onChange={(e) => patch({ timeZone: e.target.value })} className={field}>
            {zones(s.timeZone).map((z) => (
              <option key={z} value={z}>
                {z}
              </option>
            ))}
          </select>
        </label>
      </Part>
      <Part title={T.auto}>
        {(Object.keys(T.autoRules) as (keyof AutoFollow)[]).map((rule) => (
          <label key={rule} className="flex min-h-9 items-center gap-2 text-sm text-text">
            <input
              type="checkbox"
              className="size-5 accent-[var(--accent)]"
              checked={s.autoFollow[rule]}
              onChange={(e) => patch({ autoFollow: { [rule]: e.target.checked } })}
            />
            {T.autoRules[rule]}
          </label>
        ))}
      </Part>
      <Part title={NOTICES.discord.title}>
        <DiscordLink linked={s.discordLinked} onChanged={() => void send("GET", "me/settings")} onError={setError} />
      </Part>
    </div>
  );
}
