/**
 * Purpose: an order's artifacts strip (PRETZEL-F3.md §1): under the thread, each image, clip and pitch page the chef's
 *          stations made, with what made it (station, model, prompt), what it cost and whether that cost is metered by
 *          the provider's own counts or estimated, Download and Approve (the folder's cap keeps approved work). A page
 *          opens in a sandboxed frame that can load nothing (artifact-policy.ts). The jobs still running, failed or
 *          refused are listed above; while one runs, the page renders itself again every three seconds. From F5, an
 *          image a Codex chef made on the partner's ChatGPT plan shows that plan as its cost kind.
 * Version: 0.2.0
 * Sprint:  Pretzel F3 (2026-11-03); Pretzel F5 (2026-11-03)
 */
"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";

import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Notice } from "@/components/ui/notice";
import { BASE_PATH } from "@/lib/base-path";
import { WriteResult } from "../discord/form-bits";
import { when } from "./chef-copy";
import { usd } from "./copy";
import type { Artifact, Job, OrderArtifacts } from "./station-schemas";
import { usePretzelWrite } from "./use-write";

const POLL_MS = 3_000;
const LINK =
  "inline-flex min-h-9 items-center rounded-sm border border-line px-3 text-[13px] text-muted hover:text-text";
const STATION_NAMES: Record<string, string> = {
  media_image: "Image",
  media_video: "Clip",
  media_pitch_page: "Pitch page",
  ask_model: "Second opinion",
  codex_image: "Codex image",
};
const COST_KIND: Record<Artifact["costKind"], string> = {
  metered: "metered from the provider's counts",
  estimated: "estimated",
  plan: "the image on your ChatGPT plan; the cost shown is the hub's people check",
};

/** Small costs keep four decimals: a draft image costs about US$ 0.03. */
export const cost = (n: number): string => (n > 0 && n < 1 ? `US$ ${n.toFixed(4)}` : usd(n));

function JobLine({ job }: { job: Job }) {
  const name = STATION_NAMES[job.station] ?? job.station;
  if (job.status === "running")
    return (
      <p
        className="m-0 text-sm text-muted"
        aria-live="polite"
      >{`${name}: being made, since ${when(job.startedAt)}.`}</p>
    );
  return <Notice tone="warn">{`${name} ${job.status}: ${job.error ?? "no reason was given."}`}</Notice>;
}

function Preview({ a, src }: { a: Artifact; src: string }) {
  if (a.removed) return <Notice tone="info">The file was removed to free space; its record stays.</Notice>;
  if (a.kind === "image")
    // eslint-disable-next-line @next/next/no-img-element -- a private file of the panel, never optimised or cached
    return <img src={src} alt={a.title} loading="lazy" className="block w-full rounded-sm border border-line" />;
  if (a.kind === "video")
    return <video src={src} controls preload="metadata" className="block w-full rounded-sm border border-line" />;
  if (a.kind === "page")
    return (
      <iframe
        src={src}
        title={a.title}
        sandbox="allow-scripts"
        referrerPolicy="no-referrer"
        className="block h-96 w-full rounded-sm border border-line bg-white"
      />
    );
  return null;
}

function ArtifactCard({ a }: { a: Artifact }) {
  const { state, send } = usePretzelWrite();
  const src = `${BASE_PATH}/admin/pretzel-api/artifacts/${a.id}/file`;
  const made = `${STATION_NAMES[a.station] ?? a.station} · ${a.model} · ${when(a.at)}`;
  return (
    <Card as="article" className="min-w-0 space-y-2 p-3" data-testid="artifact">
      <Preview a={a} src={src} />
      <h4 className="m-0 text-sm font-semibold break-words">{a.title}</h4>
      <p className="m-0 text-xs text-muted">{made}</p>
      <p className="m-0 text-xs text-muted">
        {`${cost(a.costUsd)} · ${COST_KIND[a.costKind]}`}
        {a.approvedBy ? ` · approved by ${a.approvedBy}` : ""}
      </p>
      <details className="text-xs text-muted">
        <summary>Prompt</summary>
        <pre className="m-0 mt-1 whitespace-pre-wrap break-words">{a.prompt.slice(0, 4_000)}</pre>
      </details>
      <div className="flex flex-wrap gap-1.5">
        {a.removed ? null : (
          <a className={LINK} href={`${src}?download=1`}>
            Download
          </a>
        )}
        {a.approvedBy || a.removed ? null : (
          <Button
            type="button"
            variant="secondary"
            small
            disabled={state.step === "busy"}
            onClick={() => send("POST", `/artifacts/${a.id}/approve`)}
          >
            Approve
          </Button>
        )}
      </div>
      <WriteResult state={state} done="Approved: the folder's cap keeps it." />
    </Card>
  );
}

export function ArtifactStrip({ data }: { data: OrderArtifacts }) {
  const router = useRouter();
  const running = data.jobs.some((j) => j.status === "running");
  const open = data.jobs.filter((j) => j.status !== "done" && j.station !== "ask_model");

  useEffect(() => {
    if (!running) return;
    const timer = setInterval(() => router.refresh(), POLL_MS);
    return () => clearInterval(timer);
  }, [running, router]);

  if (data.artifacts.length === 0 && open.length === 0) return null;
  const spent = data.jobs.reduce((s, j) => s + j.costUsd, 0);
  return (
    <Card as="section" aria-label="Artifacts" className="space-y-3 p-4" data-testid="order-artifacts">
      <header className="space-y-1">
        <h3 className="m-0 text-base font-semibold">Artifacts</h3>
        <p className="m-0 text-xs text-muted">
          {`What the stations made in this order, ${cost(spent)} in all. Nothing leaves the hub until a partner downloads it.`}
        </p>
      </header>
      {open.map((j) => (
        <JobLine key={j.id} job={j} />
      ))}
      <div className="grid grid-cols-1 gap-3 min-[700px]:grid-cols-2 min-[1100px]:grid-cols-3">
        {data.artifacts.map((a) => (
          <ArtifactCard key={a.id} a={a} />
        ))}
      </div>
    </Card>
  );
}
