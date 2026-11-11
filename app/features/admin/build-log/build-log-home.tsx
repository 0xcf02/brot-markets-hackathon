/**
 * Purpose: the Build log page's body: the form on one side and the card on the other, the card redrawn from the form
 *          as it is typed (checked against the saved weeks for the changes and the line), a picker to open a saved
 *          week again, and Save, which sends the checked week to /admin/build-log-api/weeks and renders the page
 *          again from the server, so what is shown is what was stored.
 * Version: 0.1.0
 * Sprint:  the build log (outside the roadmap; asked by Lucas on 2026-11-06)
 */
"use client";

import { useMemo, useState } from "react";
import { useRouter } from "next/navigation";

import { Select } from "@/components/ui/field";
import { BASE_PATH } from "@/lib/base-path";
import { cardModel } from "./card-model";
import { CardPreview } from "./card-preview";
import { BUILD_LOG, NETWORK_FAILURE, REFUSALS } from "./copy";
import { checked, formOf, forPreview, type FormState } from "./form-state";
import type { StoredWeek, WeekInput } from "./schemas";
import { WeekForm } from "./week-form";

type Props = {
  weeks: StoredWeek[];
  draft: WeekInput;
  hasChain: boolean;
  storeProblem: "not_configured" | "unreadable" | null;
};

type Answer = { error?: { message?: string; field?: string } } | undefined;

export function BuildLogHome({ weeks, draft, hasChain, storeProblem }: Props) {
  const router = useRouter();
  const [form, setForm] = useState<FormState>(() => formOf(draft));
  const [error, setError] = useState<{ field: string; message: string } | null>(null);
  const [failure, setFailure] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const preview = useMemo(() => forPreview(form), [form]);
  const model = useMemo(() => cardModel(preview, weeks), [preview, weeks]);
  const saved = weeks.find((w) => w.week === preview.week);

  const notes = [
    hasChain ? BUILD_LOG.chainNote : BUILD_LOG.chainMissing,
    saved ? BUILD_LOG.saved(saved.savedBy, saved.savedAt.slice(0, 16).replace("T", " ")) : BUILD_LOG.unsaved,
    ...(storeProblem === "not_configured" ? [BUILD_LOG.storeOff] : []),
    ...(storeProblem === "unreadable" ? [BUILD_LOG.storeDown] : []),
  ];

  const save = async () => {
    setFailure(null);
    const verdict = checked(form);
    if (!verdict.ok) return setError({ field: verdict.field, message: verdict.message });
    setError(null);
    setBusy(true);
    try {
      const answer = await fetch(`${BASE_PATH}/admin/build-log-api/weeks`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(verdict.week),
        cache: "no-store",
      });
      const json = (await answer.json().catch(() => undefined)) as Answer;
      if (!answer.ok || json === undefined) {
        if (json?.error?.field) setError({ field: json.error.field, message: json.error.message ?? REFUSALS.invalid });
        setFailure(json?.error?.message ?? (answer.redirected ? REFUSALS.signed_out : NETWORK_FAILURE));
        return;
      }
      router.refresh();
    } catch {
      setFailure(NETWORK_FAILURE);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="flex min-w-0 flex-col gap-4">
      {weeks.length > 0 ? (
        <label className="flex items-center gap-2 text-xs text-muted">
          Open a saved week
          <Select
            value=""
            onChange={(e) => {
              const w = weeks.find((s) => String(s.week) === e.target.value);
              if (w) setForm(formOf(w));
            }}
          >
            <option value="">Choose…</option>
            {weeks.map((w) => (
              <option key={w.week} value={w.week}>
                Week {w.week} · {w.starts}
              </option>
            ))}
          </Select>
        </label>
      ) : null}
      <div className="grid min-w-0 grid-cols-1 gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(0,460px)]">
        <WeekForm
          form={form}
          onChange={setForm}
          onSave={() => void save()}
          busy={busy}
          error={error}
          failure={failure}
          notes={notes}
        />
        <CardPreview model={model} week={preview.week} />
      </div>
    </div>
  );
}
