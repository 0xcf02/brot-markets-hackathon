/**
 * Purpose: the team panel's house campaigns page (/admin/house; Sprint 33; V5-PROGRAM-SPEC 1.0.5 §5.3, §10): the house
 *          campaigns not closed (the indexer), each with its cancel (`creator_cancel_campaign`, signed by the house
 *          opener or a team key in the browser; Brot's part of any added prize returns to its sponsor, §5.5), the team's
 *          count (the only team key cannot open a house campaign: no other key could judge it), and the opener's
 *          schedule: pasted, checked by the very schema the keeper's house opener reads (`HouseScheduleSchema`), each
 *          item's next period shown, and saved as the `house-schedule.json` the keeper's unit loads. The file reaches
 *          the server by the server's owner (G-server): the panel writes nothing there and holds no key.
 *          Since Sprint 45's fix round, a gold or stock item is refused on the site's calendar too (./house-hours.ts).
 * Version: 0.1.1 (Sprint 45's fix round: the calendar)
 * Sprint:  33 (the team panel for v5); 45
 */
"use client";

import { useMemo, useState } from "react";
import { address, createNoopSigner } from "@solana/kit";
import type { HouseSchedule } from "@brot/sdk/schemas";
import { HouseScheduleSchema } from "@brot/sdk/schemas";
import { buildCreatorCancelCampaign } from "@brot/sdk/tx";

import { Card } from "@/components/ui/card";
import { Notice } from "@/components/ui/notice";
import { SITE_CLUSTER } from "@/lib/config";
import { houseHoursProblems } from "./house-hours";
import { TextArea } from "../discord/form-bits";
import { ActPanel } from "../ops/act-panel";
import { Short, when } from "../ops/frame";
import type { HouseSlice } from "../ops/slices";
import { useConfig } from "../ops/use-config";

/** Each item's next period at `now`: its start and deadline (the keeper's `dueOf` rule). */
function nextOf(schedule: HouseSchedule, now: number) {
  return schedule.items.map((i) => {
    const period = now < i.start_at ? 0 : Math.floor((now - i.start_at) / i.every_secs) + 1;
    const start = i.start_at + period * i.every_secs;
    return { name: i.name, kind: i.kind, start, deadline: start + i.duration_secs };
  });
}

export function HousePage({ house }: HouseSlice) {
  const { read } = useConfig();
  const [text, setText] = useState("");
  const [checkedAt, setCheckedAt] = useState(0);
  const parsed = useMemo((): { ok: HouseSchedule } | { bad: string } | null => {
    if (text.trim() === "") return null;
    try {
      const r = HouseScheduleSchema.safeParse(JSON.parse(text));
      return r.success ? { ok: r.data } : { bad: r.error.issues[0]?.message ?? "does not match the schema" };
    } catch {
      return { bad: "not JSON" };
    }
  }, [text]);
  const team = read.state === "ok" ? read.config.teamLen : null;
  // Sprint 45's fix round: gold and stock items against the site's calendar; a problem refuses the save.
  const closed = parsed && "ok" in parsed ? houseHoursProblems(parsed.ok, checkedAt, SITE_CLUSTER) : [];
  const download =
    parsed && "ok" in parsed && closed.length === 0
      ? `data:application/json;charset=utf-8,${encodeURIComponent(`${JSON.stringify(parsed.ok, null, 2)}\n`)}`
      : null;
  return (
    <div className="space-y-5">
      {team === 1 ? (
        <Notice tone="warn">
          The team has one key: it cannot open a house campaign (no other key could judge it). The house opener can.
        </Notice>
      ) : null}
      <Card as="section" aria-labelledby="house-open" className="space-y-3 p-4">
        <h2 id="house-open" className="panel-head">
          Open house campaigns <span className="hint">{house.length} not closed</span>
        </h2>
        {house.length === 0 ? <p className="m-0 text-sm text-muted">No house campaign is open.</p> : null}
        {house.map((c) => (
          <div key={`${c.address}${c.opening}`} className="space-y-1 border-t border-line pt-2 text-sm">
            <div>
              {c.question || c.kind} · <Short value={c.address} /> · {c.status} · deadline {when(c.deadline_at)}
            </div>
            {read.state === "ok" && c.status === "Open" ? (
              <ActPanel
                act="houseCancel"
                config={read.config}
                label="cancel this house campaign"
                build={(signer) =>
                  buildCreatorCancelCampaign({
                    canceller: createNoopSigner(address(signer)),
                    campaign: address(c.address),
                  })
                }
              />
            ) : null}
          </div>
        ))}
      </Card>
      <Card as="section" aria-labelledby="house-schedule" className="space-y-3 p-4">
        <h2 id="house-schedule" className="panel-head">
          The opener&apos;s schedule <span className="hint">checked by the keeper&apos;s own schema</span>
        </h2>
        <TextArea
          aria-label="The house schedule, as JSON"
          rows={8}
          value={text}
          spellCheck={false}
          onChange={(e) => (setText(e.target.value), setCheckedAt(Math.floor(Date.now() / 1_000)))}
        />
        {parsed && "bad" in parsed ? <Notice tone="danger">The schedule is refused: {parsed.bad}</Notice> : null}
        {parsed && "ok" in parsed ? (
          <>
            <ul className="m-0 list-none p-0 text-sm">
              {nextOf(parsed.ok, checkedAt).map((n) => (
                <li key={n.name}>
                  {n.name} ({n.kind}): next opening {when(n.start)}, deadline {when(n.deadline)}
                </li>
              ))}
            </ul>
            {closed.length > 0 ? (
              <Notice tone="danger">The schedule is refused: {closed.join("; ")}.</Notice>
            ) : (
              <a className="text-sm text-accent-soft underline" href={download!} download="house-schedule.json">
                Save house-schedule.json for the house opener&apos;s unit
              </a>
            )}
          </>
        ) : null}
      </Card>
    </div>
  );
}
