#!/usr/bin/env node
/**
 * changed-areas.js — which of CI's jobs a change needs.
 *
 * Purpose: reads the files a pull request or a push to main changes and answers, for each part of CI, whether it
 *          must run: the Rust tier (`rust`), the TypeScript suite (`ts`), that suite's program tests in tests/brot
 *          (`ts_full`), the Surfpool scenarios and the mainnet binary's LiteSVM check (`chain`), the Pretzel sandbox
 *          on Docker (`pretzel`), the site (`app`), the mobile bundle (`mobile`) and the Rust supply chain
 *          (`supply`). It fails closed: a path no rule names, a push it cannot diff, a manual or scheduled run, an
 *          empty answer from git and any error run every part. The Repo job runs on every change regardless; a
 *          draft pull request runs nothing else until it is marked ready.
 * Version: 0.2.0 (questions/integration, 2026-11-24: I28's guard and the documents the catalogue test reads; 0.1.0)
 * Sprint:  CI minutes (2026-11-18), after the Actions billing block of PR #173
 *
 * Usage: node scripts/ci/changed-areas.js   (in the Repo job; reads GITHUB_EVENT_NAME, BEFORE and DRAFT, writes
 *        GITHUB_OUTPUT and GITHUB_STEP_SUMMARY). The rules are the RULES table below; changed-areas.test.js
 *        holds them to the code that reads documents.
 */

'use strict';

const { execFileSync } = require('node:child_process');
const fs = require('node:fs');

const AREAS = ['rust', 'ts', 'ts_full', 'chain', 'pretzel', 'app', 'mobile', 'supply'];
const ALL = AREAS;
const NONE = [];

// First match wins. Each rule says which parts a file under it can break; the comment says why.
const RULES = [
  // The secret scan and the lockfile registry check: only the Repo job runs them, on every change.
  [/^scripts\/ci\/(file-rules|gitleaks|solana-keys|secret-scan\.test|lockfile-registry(\.test)?)\.js$/, NONE],
  [/^scripts\/ci-secret-scan\.js$/, NONE],
  // The artifact layout and the verifiable build: the Rust tier and the jobs that publish.
  [/^scripts\/ci\/(artifact-layout\.ts|assemble-artifacts\.sh|compare-builds\.sh|verifiable-build\.sh)$/, ['rust']],
  // I28's guard (scripts/i28: the base and the scripts that build and compare the mainnet variant). The I28 job
  // follows the Rust tier, so a change to the guard runs both; every other input of that build is `rust` below.
  [/^scripts\/i28\//, ['rust']],
  // The pipeline, these rules, the pinned toolchains and every JavaScript lockfile or config: everything. bun.lock
  // also pins the Codama packages the Rust tier's IDL check regenerates the client with.
  [/^\.github\//, ALL],
  [/^scripts\/ci\//, ALL],
  [/^deploy\/vps\/bun-[^/]+\.sha256$/, ALL],
  [/^(package\.json|bun\.lock|bunfig\.toml|tsconfig(\.[\w-]+)?\.json|\.dependency-cruiser\.cjs)$/, ALL],
  [/^(\.prettierrc(\.\w+)?|\.prettierignore)$/, ALL],
  // The Rust workspace, its lockfile, toolchain and supply-chain policy: every Rust and binary check, not the site.
  [/^(\.cargo\/|rust-toolchain\.toml$|Cargo\.toml$|Cargo\.lock$|deny\.toml$)/, ['rust', 'supply']],
  // The programs: every build, every test that loads the binary, and the crates cargo-deny reads.
  [/^(programs|tests\/programs)\//, ['rust', 'ts', 'ts_full', 'chain', 'supply']],
  // The committed IDL and Codama client: checked against the source, read by every consumer of the SDK.
  [/^packages\/sdk\/src\/idl\//, ['rust', 'ts', 'ts_full', 'chain', 'app', 'mobile']],
  // Mainnet bytes read by the Rust tests and tests/brot; the math vectors are also replayed on Hermes.
  [/^tests\/fixtures\//, ['rust', 'ts', 'ts_full', 'chain']],
  [/^tests\/vectors\//, ['rust', 'ts', 'ts_full', 'chain', 'mobile']],
  [/^tests\/fixtures\.test\.ts$/, ['ts', 'ts_full']],
  // `bun run idl` (Rust tier); the deploy checks (artifact layout) that tests/brot also imports.
  [/^scripts\/build-idl\.ts$/, ['rust', 'ts']],
  [/^scripts\/deploy\//, ['rust', 'ts', 'ts_full']],
  [/^scripts\/slot-matrix[\w-]*\.ts$/, ['ts', 'ts_full']],
  // The SDK: everything that consumes it.
  [/^packages\//, ['ts', 'ts_full', 'chain', 'app', 'mobile']],
  // The program's own TypeScript tests and kit, and what the kit and the Surfpool scenarios import.
  [/^tests\/brot\//, ['ts', 'ts_full', 'chain']],
  [/^scripts\/(surfpool|validator)\//, ['ts', 'ts_full', 'chain']],
  [/^services\/keeper\//, ['ts', 'chain']],
  [/^(tests|services)\/pretzel\//, ['ts', 'pretzel']],
  [/^tests\/react-native\//, ['mobile']],
  // The site, and the content it renders.
  [/^app\//, ['ts', 'app']],
  [/^content\//, ['ts', 'app']],
  [/^docs\/legal\//, ['ts', 'app']],
  // Everything else the TypeScript suite runs or reads.
  [/^(services|tests|scripts|deploy)\//, ['ts']],
  // Documents a test or a service reads (changed-areas.test.js finds new ones).
  [/^docs\/wiki\//, ['ts']],
  [/^docs\/technical\/(V5-MONEY-AND-POINTS-FLOWS|relay-allowlist)\.md$/, ['ts']],
  [/^docs\/product\/poses\//, ['ts']],
  // The question expansion's inventory and specification, which tests/sdk/catalogue.test.ts reads.
  [/^docs\/technical\/QUESTION-(EXPANSION-INVENTORY|FORMATS-SPEC)\.md$/, ['ts']],
  [/^knowledge-base\/tecnologia\/lighthouse\.md$/, ['ts']],
  [/^prototype-lab\/campaigns\//, ['ts']],
  // Read by no CI step but the Repo job's (codemap, os-self-test, the secret scan), which always runs.
  [/^(docs|knowledge-base|session-log|prototype-lab|templates|stack-packs|android|\.claude|\.husky)\//, NONE],
  [/^[^/]+\.md$/, NONE],
  [/^(LICENSE|\.gitignore|\.gitattributes|\.gitleaks\.toml|skills-lock\.json|CLAUDE\.local\.md\.example)$/, NONE],
];

/** The parts one path can break; a path no rule names can break all of them. */
function areasOf(path) {
  for (const [pattern, areas] of RULES) if (pattern.test(path)) return areas;
  return ALL;
}

/** The parts a list of changed paths needs, each as true or false, and the paths that set each one. */
function classify(paths) {
  const result = Object.fromEntries(AREAS.map((a) => [a, false]));
  const because = Object.fromEntries(AREAS.map((a) => [a, []]));
  for (const path of paths) {
    for (const area of areasOf(path)) {
      result[area] = true;
      because[area].push(path);
    }
  }
  // A run that builds a binary it may publish runs every test on that binary and the supply chain (Sprint 36's rule:
  // no artifact from a run whose supply chain did not pass).
  if (result.rust) for (const area of ['ts', 'ts_full', 'chain', 'supply']) result[area] = true;
  return { result, because };
}

const lines = (text) => text.split('\n').filter(Boolean);
const SHA = /^[0-9a-f]{40}$/;

/**
 * The paths this run changes, or null with the reason every part must run. `git` runs a git command and returns its
 * output; it throws when git fails.
 */
function changedPaths(event, before, git) {
  if (event === 'pull_request') {
    // actions/checkout checks out refs/pull/<n>/merge: its first parent is the base branch's tip, so the diff with
    // it is the pull request's net change against the branch it would merge into.
    const [, base, head] = git(['rev-list', '--parents', '-n', '1', 'HEAD']).trim().split(/\s+/);
    if (!SHA.test(base ?? '') || !SHA.test(head ?? '')) return { paths: null, why: 'HEAD is not the pull request merge' };
    return { paths: lines(git(['diff', '--name-only', '--no-renames', base, 'HEAD'])), why: `diff with ${base.slice(0, 12)}` };
  }
  if (event === 'push') {
    if (!SHA.test(before ?? '') || /^0+$/.test(before)) return { paths: null, why: 'the push names no previous commit' };
    try {
      git(['merge-base', '--is-ancestor', before, 'HEAD']);
    } catch {
      return { paths: null, why: `${before.slice(0, 12)} is not an ancestor of HEAD (a forced push)` };
    }
    return { paths: lines(git(['diff', '--name-only', '--no-renames', before, 'HEAD'])), why: `diff with ${before.slice(0, 12)}` };
  }
  return { paths: null, why: `a ${event || 'unknown'} run` };
}

/**
 * The decision: nothing but the Repo job on a draft pull request, every part when the paths are unknown, otherwise
 * the rules over the paths. Marking a draft ready for review runs it again (`ready_for_review`), in full.
 */
function decide(event, before, git, draft) {
  if (event === 'pull_request' && draft === 'true') {
    const result = Object.fromEntries(AREAS.map((a) => [a, false]));
    return { result, because: null, paths: null, why: 'a draft pull request: the Repo job only, the rest once ready' };
  }
  let changed;
  try {
    changed = changedPaths(event, before, git);
  } catch (error) {
    changed = { paths: null, why: `git failed (${String(error.message).split('\n')[0]})` };
  }
  if (changed.paths === null) {
    const result = Object.fromEntries(AREAS.map((a) => [a, true]));
    return { result, because: null, paths: null, why: `${changed.why}: every part runs` };
  }
  return { ...classify(changed.paths), paths: changed.paths, why: changed.why };
}

function summary({ result, because, paths, why }) {
  const out = [`### Parts of CI this change needs`, '', `${why}.`, ''];
  out.push('| Part | Runs | First paths that need it |', '|---|---|---|');
  for (const area of AREAS) {
    const firsts = because ? because[area].slice(0, 3).map((p) => `\`${p}\``).join(', ') : '';
    out.push(`| \`${area}\` | ${result[area] ? 'yes' : 'no'} | ${firsts} |`);
  }
  if (paths) out.push('', `${paths.length} changed path(s).`);
  return `${out.join('\n')}\n`;
}

function main() {
  const git = (args) => execFileSync('git', args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
  const decision = decide(process.env.GITHUB_EVENT_NAME, process.env.BEFORE, git, process.env.DRAFT);
  const outputs = AREAS.map((a) => `${a}=${decision.result[a]}`).join('\n');
  console.log(`${decision.why}\n${outputs}`);
  if (process.env.GITHUB_OUTPUT) fs.appendFileSync(process.env.GITHUB_OUTPUT, `${outputs}\n`);
  if (process.env.GITHUB_STEP_SUMMARY) fs.appendFileSync(process.env.GITHUB_STEP_SUMMARY, summary(decision));
}

if (require.main === module) main();

module.exports = { AREAS, RULES, areasOf, classify, changedPaths, decide };
