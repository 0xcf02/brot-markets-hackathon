/**
 * Purpose: where the build log's weeks live: one JSON file, `weeks.json`, in BUILD_LOG_DIR, else the unit's state
 *          directory (STATE_DIRECTORY, /var/lib/brot-v5-site on the server), else, outside production only, a folder
 *          in the system's temp. Read and checked against StoredLog (a missing file is an empty log, a broken one an
 *          error, never silently emptied); a save replaces the week with the same number, keeps the list in order and
 *          writes a temporary file renamed over the old one, so a crash never leaves half a file. Server only.
 * Version: 0.1.0
 * Sprint:  the build log (outside the roadmap; asked by Lucas on 2026-11-06)
 */
import "server-only";

import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { StoredLog, type StoredWeek } from "./schemas";

type Env = Record<string, string | undefined>;

/** The folder of the log, or null when none is configured (in production without BUILD_LOG_DIR or a state dir). */
export function logDir(env: Env = process.env): string | null {
  const set = env.BUILD_LOG_DIR?.trim() || env.STATE_DIRECTORY?.split(":")[0]?.trim();
  if (set) return set;
  return env.NODE_ENV === "production" ? null : join(tmpdir(), "brot-build-log");
}

export type LogRead = { ok: true; weeks: StoredWeek[] } | { ok: false; reason: "not_configured" | "unreadable" };

export async function readLog(dir: string | null = logDir()): Promise<LogRead> {
  if (!dir) return { ok: false, reason: "not_configured" };
  let text: string;
  try {
    text = await readFile(join(dir, "weeks.json"), "utf8");
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return { ok: true, weeks: [] };
    return { ok: false, reason: "unreadable" };
  }
  try {
    const parsed = StoredLog.safeParse(JSON.parse(text));
    return parsed.success ? { ok: true, weeks: parsed.data.weeks } : { ok: false, reason: "unreadable" };
  } catch {
    return { ok: false, reason: "unreadable" };
  }
}

/** The weeks with `week` in place of the one with its number, sorted by number. */
export const upsert = (weeks: readonly StoredWeek[], week: StoredWeek): StoredWeek[] =>
  [...weeks.filter((w) => w.week !== week.week), week].sort((a, b) => a.week - b.week);

export async function saveWeek(week: StoredWeek, dir: string | null = logDir()): Promise<LogRead> {
  const current = await readLog(dir);
  if (!current.ok) return current;
  if (!dir) return { ok: false, reason: "not_configured" };
  const weeks = upsert(current.weeks, week);
  const body: StoredLog = { version: 1, weeks };
  await mkdir(dir, { recursive: true });
  const temp = join(dir, `weeks.json.${process.pid}.${Date.now()}.tmp`);
  await writeFile(temp, `${JSON.stringify(body, null, 2)}\n`, { mode: 0o600 });
  await rename(temp, join(dir, "weeks.json"));
  return { ok: true, weeks };
}
