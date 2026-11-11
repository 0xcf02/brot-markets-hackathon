/**
 * Purpose: the Settings table of notices (docs/technical/BRIOCHE.md §2.3): one row per kind (the service's label),
 *          one switch per channel (Panel, Discord), each a checkbox named for its row and column. A switch changes at
 *          once and is put right from the service's answer.
 * Version: 0.1.0
 * Sprint:  Brioche Q3, 2026-11-02
 */
"use client";

import { NOTICES } from "./copy-notices";
import type { Channel, NoticeSettings } from "./notice-types";

const T = NOTICES.settings;
const CHANNELS: { id: Channel; label: string }[] = [
  { id: "panel", label: T.panel },
  { id: "discord", label: T.discord },
];

type Props = { settings: NoticeSettings; onSwitch: (kind: string, channel: Channel, enabled: boolean) => void };

export function NoticeSwitches({ settings, onSwitch }: Props) {
  return (
    <table className="w-full border-collapse text-sm">
      <caption className="sr-only">{T.table}</caption>
      <thead>
        <tr className="border-b border-line text-left text-xs uppercase tracking-wide text-dim">
          <th scope="col" className="py-2 pr-2 font-semibold">
            {T.kind}
          </th>
          {CHANNELS.map((c) => (
            <th key={c.id} scope="col" className="w-20 py-2 text-center font-semibold">
              {c.label}
            </th>
          ))}
        </tr>
      </thead>
      <tbody>
        {settings.kinds.map((k) => (
          <tr key={k.kind} className="border-b border-line last:border-0">
            <th scope="row" className="py-2 pr-2 text-left font-normal text-text">
              {k.label}
            </th>
            {CHANNELS.map((c) => (
              <td key={c.id} className="py-1 text-center">
                <input
                  type="checkbox"
                  className="size-5 accent-[var(--accent)]"
                  aria-label={T.on(k.label, c.label)}
                  checked={settings.switches[k.kind]?.[c.id] ?? true}
                  onChange={(e) => onSwitch(k.kind, c.id, e.target.checked)}
                />
              </td>
            ))}
          </tr>
        ))}
      </tbody>
    </table>
  );
}
