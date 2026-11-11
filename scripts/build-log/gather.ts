// Purpose: the build-log skill's first step: what a Build log week can read without anyone's login. The v5 beta's
//          public API (campaigns from /health, bakers from the leaderboard's wallet count), the Discord server's
//          member count from its public invite, and the week's commits on the team's branches (fix and feat, one
//          line per subject, so a cherry-pick counts once). Prints one JSON object; the figures it cannot read (X,
//          the waitlist, partner projects) come back as null with where to find them. Reads only.
// Version: 0.1.0
// Sprint:  the build log (outside the roadmap; asked by Lucas on 2026-11-06)
//
// Usage:   bun run scripts/build-log/gather.ts [--monday YYYY-MM-DD] [--remote lglucas] [--no-fetch]
//          The week is that Monday 00:00 UTC to the next one; by default the Monday of today (UTC).

const API = "https://v5.brot.markets/api/v1";
const INVITE = "Z5wYEUBR9a"; // the public invite on brot.markets
const AGENT = "brot-build-log/0.1";
const DAY = 86_400_000;

type Read<T> = { ok: true; value: T } | { ok: false; why: string };
type Commit = { hash: string; author: string; subject: string };

function arg(name: string): string | undefined {
  const at = process.argv.indexOf(`--${name}`);
  return at > 0 ? process.argv[at + 1] : undefined;
}

export function mondayUtc(ms: number): string {
  const d = new Date(ms);
  const back = (d.getUTCDay() + 6) % 7;
  return new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate() - back)).toISOString().slice(0, 10);
}

async function json<T>(url: string, pick: (body: unknown) => T): Promise<Read<T>> {
  try {
    const res = await fetch(url, { headers: { "user-agent": AGENT }, signal: AbortSignal.timeout(8_000) });
    if (!res.ok) return { ok: false, why: `HTTP ${res.status}` };
    return { ok: true, value: pick(await res.json()) };
  } catch (error) {
    return { ok: false, why: error instanceof Error ? error.name : "Error" };
  }
}

const num = (body: unknown, key: string): number => {
  const v = (body as Record<string, unknown>)[key];
  if (typeof v !== "number") throw new TypeError(`no ${key}`);
  return v;
};

function git(args: string[]): string {
  const run = Bun.spawnSync(["git", ...args], { stdout: "pipe", stderr: "pipe" });
  if (run.exitCode !== 0) throw new Error(`git ${args[0]} failed: ${run.stderr.toString().trim()}`);
  return run.stdout.toString();
}

/** The week's commits of one type (fix, feat), one per subject, oldest first. A commit counts by when it was
 *  written (author date): a rebase or a cherry-pick gives an old commit a new commit date, never a new author date. */
export function commitsOf(log: string, type: string, from: string, to: string): Commit[] {
  const seen = new Set<string>();
  const out: Commit[] = [];
  for (const line of log.split("\n").reverse()) {
    const [hash, author, written, subject] = line.split("\x1f");
    if (!hash || !subject || !written || seen.has(subject)) continue;
    const at = Date.parse(written);
    if (!(at >= Date.parse(`${from}T00:00:00Z`) && at < Date.parse(`${to}T00:00:00Z`))) continue;
    if (!new RegExp(`^${type}(\\(|!?:)`).test(subject)) continue;
    seen.add(subject);
    out.push({ hash, author: author ?? "", subject });
  }
  return out;
}

/** Fixes nobody outside the code meets: the build and its checks, records, tests, review rounds, headers, types. */
const NOT_A_BUG: readonly [RegExp, string][] = [
  [/^fix\((ci|docs|e2e[\w-]*|integracao|tests?)\)/, "scope"],
  [/review|\blows\b|fix round/i, "review round"],
  [/\btests?\b|fixture/i, "tests"],
  [/cabeçalho|header|\btipos\b|\btypes\b|200 lines/i, "code upkeep"],
];

export function splitFixes(fixes: readonly Commit[]) {
  const counted: Commit[] = [];
  const leftOut: (Commit & { why: string })[] = [];
  for (const c of fixes) {
    const rule = NOT_A_BUG.find(([re]) => re.test(c.subject));
    if (rule) leftOut.push({ ...c, why: rule[1] });
    else counted.push(c);
  }
  return { counted, leftOut };
}

async function main() {
  const monday = arg("monday") ?? mondayUtc(Date.now());
  if (!/^\d{4}-\d{2}-\d{2}$/.test(monday)) throw new Error("--monday takes YYYY-MM-DD");
  const next = new Date(Date.parse(`${monday}T00:00:00Z`) + 7 * DAY).toISOString().slice(0, 10);
  const remote = arg("remote") ?? "lglucas";
  if (!process.argv.includes("--no-fetch")) git(["fetch", remote, "--quiet"]);
  const log = git([
    "log",
    `--remotes=${remote}`,
    `--since=${monday}T00:00:00Z`,
    `--until=${next}T00:00:00Z`,
    "--no-merges",
    "--format=%h%x1f%an%x1f%aI%x1f%s",
  ]);

  const [campaigns, bakers, discord] = await Promise.all([
    json(`${API}/health`, (b) => num(b, "campaigns_total")),
    json(`${API}/leaderboard?limit=1`, (b) => num(b, "total")),
    json(`https://discord.com/api/v10/invites/${INVITE}?with_counts=true`, (b) => num(b, "approximate_member_count")),
  ]);

  const report = {
    week: { starts: monday, ends: next, read_at: new Date().toISOString() },
    chain: { bakers, campaigns, note: "the admin form fills both from the indexer; when they differ, the form wins" },
    community: { discord, x: null, waitlist: null },
    by_hand: {
      x: "followers on x.com/brotmarkets (the app's browser, read only)",
      waitlist: "lines of /var/lib/brot-markets/leads/leads.jsonl, counted on the server, never read",
      partners: "talking and confirmed partner projects, from the week's records; Lucas confirms",
    },
    fixes: splitFixes(commitsOf(log, "fix", monday, next)),
    features: commitsOf(log, "feat", monday, next),
  };
  console.log(JSON.stringify(report, null, 2));
}

if (import.meta.main) await main();
