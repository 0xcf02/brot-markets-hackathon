/**
 * Purpose: one of the five texts the bot posted on Discord (welcome, rules, links, faq, beta), editable: its channel
 *          and a link to the message, the title (1 to 256 characters) and the body (1 to 4000, with a count), and
 *          "Save", which has the bot edit the message in place (PUT /texts/:key). The bot refuses (409) when it can no
 *          longer find the message, and says so.
 * Version: 0.1.0
 * Sprint:  the admin panel's Bot-Discord tab (2026-10-22)
 */
"use client";

import { useId, useState, type FormEvent } from "react";

import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Field, TextInput } from "@/components/ui/field";
import { DISCORD } from "./copy";
import { TextArea, WriteResult } from "./form-bits";
import type { Text } from "./schemas";
import { useBotWrite } from "./use-bot-write";

const NAME: Record<Text["key"], string> = {
  welcome: "Welcome",
  rules: "Rules",
  links: "Links",
  faq: "FAQ",
  beta: "Beta",
};

export function TextEditor({ text }: { text: Text }) {
  const id = useId();
  const [title, setTitle] = useState(text.title);
  const [body, setBody] = useState(text.body);
  const { state, send } = useBotWrite();
  const [t, b] = [title.trim(), body.trim()];
  const valid = t.length >= 1 && t.length <= 256 && b.length >= 1 && b.length <= 4000;
  const changed = title !== text.title || body !== text.body;

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (valid && changed) await send("PUT", `/texts/${text.key}`, { title: t, body: b });
  }

  return (
    <Card as="section" aria-labelledby={`${id}-name`} className="min-w-0 p-4" data-testid={`bot-text-${text.key}`}>
      <h2 id={`${id}-name`} className="panel-head">
        {NAME[text.key]}
        <span className="hint">
          {text.channel ? `#${text.channel.name}` : "no channel"}
          {text.url ? (
            <>
              {" · "}
              <a href={text.url} target="_blank" rel="noreferrer" className="text-accent-soft">
                open on Discord
              </a>
            </>
          ) : null}
        </span>
      </h2>
      {!text.messageId ? (
        <p className="m-0 mb-3 text-sm text-muted">
          The bot has not posted this text yet, so there is nothing to edit.
        </p>
      ) : null}
      <form onSubmit={submit} className="space-y-4" noValidate>
        <Field label="Title" help="Up to 256 characters.">
          {({ id: fid, describedBy }) => (
            <TextInput
              id={fid}
              aria-describedby={describedBy}
              value={title}
              maxLength={256}
              onChange={(e) => setTitle(e.target.value)}
            />
          )}
        </Field>
        <Field label="Body" help={`${body.trim().length} of 4000 characters. Discord's Markdown works here.`}>
          {({ id: fid, describedBy }) => (
            <TextArea
              id={fid}
              aria-describedby={describedBy}
              value={body}
              maxLength={4000}
              rows={10}
              onChange={(e) => setBody(e.target.value)}
            />
          )}
        </Field>
        <Button type="submit" disabled={!valid || !changed || !text.messageId || state.step === "busy"}>
          {state.step === "busy" ? DISCORD.saving : DISCORD.save}
        </Button>
        <WriteResult state={state} done="Saved. The message on Discord now says this." />
      </form>
    </Card>
  );
}
