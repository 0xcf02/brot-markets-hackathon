// Purpose: the browser side of preview.ts: the week from /data drawn with the admin's own card model and drawing code,
//          the caption shown beside it, and the PNG posted back to /save. The page title says how it went, so the
//          skill can wait on it.
// Version: 0.1.0
// Sprint:  the build log (outside the roadmap; asked by Lucas on 2026-11-06)

import { cardModel } from "@/features/admin/build-log/card-model";
import { drawCard } from "@/features/admin/build-log/draw-card";
import type { WeekInput } from "@/features/admin/build-log/schemas";

const data = (await (await fetch("/data")).json()) as { week: WeekInput; saved: WeekInput[] };
const model = cardModel(data.week, data.saved);
const canvas = document.getElementById("card") as HTMLCanvasElement;
await drawCard(canvas, model);
document.getElementById("caption")!.textContent = model.caption;
const png = await new Promise<Blob | null>((done) => canvas.toBlob(done, "image/png"));
const sent = png ? await fetch("/save", { method: "POST", body: png }) : null;
document.title = sent?.ok ? "card saved" : "card not saved";
