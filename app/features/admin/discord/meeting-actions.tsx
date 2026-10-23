/**
 * Purpose: what the team can do to a recorded meeting: rename it (1 to 120 characters), put a failed one back in the
 *          transcription queue, and delete its transcript, summary and any audio left, after a confirm step that says
 *          it cannot be undone; then back to the list. Deleting is off while the meeting records (the bot refuses it).
 * Version: 0.1.0
 * Sprint:  the admin panel's Bot-Discord tab (2026-10-22)
 */
"use client";

import { useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { RotateCcw, Trash2 } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Field, TextInput } from "@/components/ui/field";
import { DISCORD } from "./copy";
import { WriteResult } from "./form-bits";
import type { Meeting } from "./schemas";
import { useBotWrite } from "./use-bot-write";

export function MeetingActions({ meeting }: { meeting: Meeting }) {
  const router = useRouter();
  const [title, setTitle] = useState(meeting.title);
  const [confirming, setConfirming] = useState(false);
  const rename = useBotWrite();
  const retry = useBotWrite();
  const remove = useBotWrite();
  const clean = title.trim();
  const titleOk = clean.length >= 1 && clean.length <= 120 && clean !== meeting.title;

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (titleOk) await rename.send("PUT", `/meetings/${meeting.id}`, { title: clean });
  }

  async function erase() {
    if (await remove.send("DELETE", `/meetings/${meeting.id}`, undefined, false))
      router.replace("/admin/discord/meetings");
  }

  return (
    <Card as="section" aria-labelledby="meeting-actions" className="min-w-0 space-y-4 p-4">
      <h2 id="meeting-actions" className="panel-head">
        Manage
      </h2>
      <form onSubmit={submit} className="flex flex-wrap items-end gap-3" noValidate>
        <div className="min-w-0 flex-1 basis-64">
          <Field label="Title" help="Up to 120 characters.">
            {({ id, describedBy }) => (
              <TextInput
                id={id}
                aria-describedby={describedBy}
                value={title}
                maxLength={120}
                onChange={(e) => setTitle(e.target.value)}
              />
            )}
          </Field>
        </div>
        <Button type="submit" variant="secondary" disabled={!titleOk || rename.state.step === "busy"}>
          {rename.state.step === "busy" ? DISCORD.saving : "Rename"}
        </Button>
      </form>
      <WriteResult state={rename.state} done="Renamed." />

      {meeting.status === "failed" ? (
        <div className="space-y-2">
          <Button
            variant="secondary"
            onClick={() => retry.send("POST", `/meetings/${meeting.id}/retry`)}
            disabled={retry.state.step === "busy"}
          >
            <RotateCcw className="size-3.5" aria-hidden="true" />
            Try the transcription again
          </Button>
          <WriteResult state={retry.state} done="Back in the queue." />
        </div>
      ) : null}

      <div className="space-y-2 border-t border-line pt-4">
        {confirming ? (
          <div className="space-y-3" data-testid="meeting-delete-confirm">
            <p className="m-0 text-sm text-text">
              Delete this meeting&apos;s transcript, summary and any audio left? This cannot be undone.
            </p>
            <div className="flex flex-wrap gap-2">
              <Button onClick={erase} disabled={remove.state.step === "busy"}>
                {remove.state.step === "busy" ? "Deleting…" : "Yes, delete it"}
              </Button>
              <Button variant="secondary" onClick={() => setConfirming(false)}>
                {DISCORD.cancel}
              </Button>
            </div>
          </div>
        ) : (
          <Button
            variant="secondary"
            onClick={() => (remove.reset(), setConfirming(true))}
            disabled={meeting.status === "recording"}
          >
            <Trash2 className="size-3.5" aria-hidden="true" />
            Delete the meeting
          </Button>
        )}
        {meeting.status === "recording" ? (
          <p className="m-0 text-xs text-dim">A meeting cannot be deleted while it records.</p>
        ) : null}
        <WriteResult state={remove.state} done="Deleted." />
      </div>
    </Card>
  );
}
