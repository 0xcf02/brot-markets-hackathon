/**
 * changed-areas.test.js — the path rules of scripts/ci/changed-areas.js, its diff and its fail-closed answers.
 *
 * Purpose: shows which parts of CI each kind of change runs (the program, the SDK, the site, a service, the keeper,
 *          the documents, an unknown path, the pipeline itself), that every run it cannot diff runs everything, and
 *          that no file the TypeScript suite runs reads a document the rules let a change skip.
 * Version: 0.2.0 (questions/integration, 2026-11-24: I28's guard and the expansion's documents; 0.1.0)
 * Sprint:  CI minutes (2026-11-18)
 *
 * Run: node --test scripts/ci/changed-areas.test.js   (from the repository root)
 */

'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { execFileSync } = require('node:child_process');
const fs = require('node:fs');
const { AREAS, areasOf, classify, changedPaths, decide } = require('./changed-areas.js');

const on = (paths) => AREAS.filter((a) => classify(paths).result[a]);
const A = 'a'.repeat(40);
const B = 'b'.repeat(40);
const C = 'c'.repeat(40);

test('a program change runs the Rust tier, the whole suite, the chain scenarios and the supply chain', () => {
  assert.deepEqual(on(['programs/brot-markets/src/lib.rs']), ['rust', 'ts', 'ts_full', 'chain', 'supply']);
  assert.deepEqual(on(['tests/programs/cpi-proxy/src/lib.rs']), ['rust', 'ts', 'ts_full', 'chain', 'supply']);
});

test('whatever turns the Rust tier on also runs every test on its binary and the supply chain', () => {
  assert.deepEqual(on(['scripts/build-idl.ts']), ['rust', 'ts', 'ts_full', 'chain', 'supply']);
  const allButPretzel = AREAS.filter((a) => a !== 'pretzel');
  assert.deepEqual(on(['packages/sdk/src/idl/brot_markets.json']), allButPretzel);
  assert.deepEqual(on(['tests/fixtures/pyth/sol-usd.bin']), ['rust', 'ts', 'ts_full', 'chain', 'supply']);
});

test('an SDK change runs the whole suite, the chain, the site and the mobile bundle, not the Rust tier', () => {
  assert.deepEqual(on(['packages/sdk/src/read/math.ts']), ['ts', 'ts_full', 'chain', 'app', 'mobile']);
});

test('a site change runs the suite without tests/brot, and the App job', () => {
  assert.deepEqual(on(['app/features/home/copy.ts', 'tests/site/home.test.ts']), ['ts', 'app']);
  assert.deepEqual(on(['content/partners.json']), ['ts', 'app']);
});

test('a service, ops or deploy change runs the suite without tests/brot only', () => {
  assert.deepEqual(on(['services/api/src/routes.ts', 'deploy/vps/brot-v5-api.service', 'tests/ops/x.test.ts']), [
    'ts',
  ]);
  assert.deepEqual(on(['scripts/vps/rpc-url-rotate.sh']), ['ts']);
});

test('the keeper also runs the Surfpool scenarios, which drive its cycle; Pretzel runs its Docker check', () => {
  assert.deepEqual(on(['services/keeper/src/cycle.ts']), ['ts', 'chain']);
  assert.deepEqual(on(['services/pretzel/src/sandbox/spec.ts']), ['ts', 'pretzel']);
});

test('what tests/brot imports runs it: the validator RPC, the deploy checks, the slot matrix, the fixtures', () => {
  for (const path of ['scripts/validator/rpc.ts', 'scripts/deploy/fee-recipient.ts', 'scripts/slot-matrix-spec.ts']) {
    assert.ok(classify([path]).result.ts_full, path);
  }
  assert.ok(classify(['tests/vectors/math-vectors.csv']).result.mobile);
});

test('documents run nothing but the Repo job, except those the suite or the site reads', () => {
  const docs = ['docs/technical/TECHNICAL-PLAN.md', 'knowledge-base/x.md', 'session-log/2026-11-18.md', 'README.md'];
  assert.deepEqual(on([...docs, 'CHANGELOG.md', 'prototype-lab/victory-screen/index.html', '.claude/rules/x.md']), []);
  assert.deepEqual(on(['docs/wiki/news/first.md']), ['ts']);
  assert.deepEqual(on(['docs/legal/PRIVACY-POLICY.md']), ['ts', 'app']);
  assert.deepEqual(on(['prototype-lab/campaigns/js/app.js']), ['ts']);
});

test('the pipeline, these rules, the toolchains, the JS lockfile and any path no rule names run everything', () => {
  for (const path of ['.github/workflows/ci.yml', 'scripts/ci/pins.sh', 'scripts/ci/changed-areas.js', 'bun.lock']) {
    assert.deepEqual(areasOf(path), AREAS, path);
  }
  for (const path of ['package.json', 'deploy/vps/bun-1.4.2.sha256', 'Makefile', 'new-folder/x.ts']) {
    assert.deepEqual(areasOf(path), AREAS, path);
  }
});

test('the Rust workspace runs every Rust and binary check and the supply chain, not the site or the bundle', () => {
  for (const path of ['Cargo.lock', 'Cargo.toml', 'rust-toolchain.toml', '.cargo/audit.toml', 'deny.toml']) {
    assert.deepEqual(on([path]), ['rust', 'ts', 'ts_full', 'chain', 'supply'], path);
  }
});

test('the secret scan\'s own files run only the Repo job; the artifact scripts run the Rust tier', () => {
  for (const path of ['scripts/ci/file-rules.js', 'scripts/ci/gitleaks.js', 'scripts/ci-secret-scan.js']) {
    assert.deepEqual(on([path]), [], path);
  }
  assert.ok(classify(['scripts/ci/verifiable-build.sh']).result.rust);
});

test('I28 runs with the Rust tier: its guard, the program, the math vectors and the workspace turn it on', () => {
  const rust = ['rust', 'ts', 'ts_full', 'chain', 'supply'];
  for (const path of ['scripts/i28/BASE', 'scripts/i28/compare.sh', 'scripts/i28/mainnet-build.sh']) {
    assert.deepEqual(on([path]), rust, path);
  }
  const inputs = ['programs/brot-markets/tests/question_formats.rs', 'tests/vectors/x.csv', 'Cargo.lock'];
  for (const path of [...inputs, 'scripts/ci/pins.sh', '.github/workflows/ci.yml']) {
    assert.ok(classify([path]).result.rust, path);
  }
  // A service or the site cannot move the mainnet build; the expansion's two documents are read by the suite.
  assert.ok(!classify(['services/keeper/src/cycle.ts', 'app/features/home/copy.ts', 'tests/sdk/x.test.ts']).result.rust);
  assert.deepEqual(on(['docs/technical/QUESTION-FORMATS-SPEC.md']), ['ts']);
  assert.deepEqual(on(['docs/technical/QUESTION-EXPANSION-INVENTORY.md']), ['ts']);
});

test('a pull request diffs its merge commit against the base tip; a non-merge HEAD runs everything', () => {
  const calls = [];
  const git = (args) => {
    calls.push(args.join(' '));
    return args[0] === 'rev-list' ? `${C} ${A} ${B}\n` : 'app/x.ts\nREADME.md\n';
  };
  assert.deepEqual(changedPaths('pull_request', '', git).paths, ['app/x.ts', 'README.md']);
  assert.equal(calls[1], `diff --name-only --no-renames ${A} HEAD`);
  assert.equal(changedPaths('pull_request', '', () => `${C} ${A}\n`).paths, null);
});

test('a push diffs with the previous tip; a new branch, a forced push and other events run everything', () => {
  const git = (args) => (args[0] === 'diff' ? 'programs/x.rs\n' : '');
  assert.deepEqual(changedPaths('push', A, git).paths, ['programs/x.rs']);
  assert.equal(changedPaths('push', '0'.repeat(40), git).paths, null);
  assert.equal(changedPaths('push', undefined, git).paths, null);
  const notAncestor = (args) => {
    if (args[0] === 'merge-base') throw new Error('exit 1');
    return '';
  };
  assert.equal(changedPaths('push', A, notAncestor).paths, null);
  for (const event of ['workflow_dispatch', 'schedule', undefined]) assert.equal(changedPaths(event, A, git).paths, null);
});

test('a draft pull request runs nothing but the Repo job, whatever it changes; a push is never a draft', () => {
  const git = (args) => (args[0] === 'rev-list' ? `${C} ${A} ${B}\n` : 'programs/x.rs\n');
  assert.ok(AREAS.every((a) => !decide('pull_request', '', git, 'true').result[a]));
  assert.ok(decide('pull_request', '', git, 'false').result.rust);
  assert.ok(decide('pull_request', '', git, '').result.rust);
  assert.ok(decide('push', A, (args) => (args[0] === 'diff' ? 'programs/x.rs\n' : ''), 'true').result.rust);
});

test('a git failure runs everything', () => {
  const broken = () => {
    throw new Error('fatal: bad object');
  };
  assert.ok(AREAS.every((a) => decide('pull_request', '', broken).result[a]));
  assert.ok(AREAS.every((a) => decide('workflow_dispatch', '', broken).result[a]));
});

// Files no CI step runs, or that only the Repo job runs (which runs on every change).
const NOT_IN_THE_SUITE = /^(tests\/e2e(-v5)?\/|scripts\/(ci|test)\/|scripts\/(os-self-test|codemap|run-tests|pre-commit|sync-selfhosted|instruction-drift)\.js$)/;
// Paths code names but no CI step reads: outputs of hand-run scripts, and messages that point a person to a document.
const NAMED_NOT_READ = [
  // The IDL census scripts write their report there; they run by hand and no test reads it.
  /^knowledge-base\/tecnologia(\/idl-census|\/?$)/,
  // The catalogue's notes name each later row's draft for a person to open (packages/sdk/src/read/catalogue); no
  // code or test opens the folder.
  /^docs\/technical\/mainnet-reader-drafts(\/|$)/,
];
const DOC = '(?:docs|knowledge-base|session-log|prototype-lab|templates|stack-packs|android)';
// "docs/wiki/x.md" written out, and join(root, "docs", "wiki"): the second argument a path segment, with no spaces or
// colons, unlike a label such as rule("docs", "docs: no rocket loader") in services/socio/tests/cloudflare-rule.test.ts.
const literal = new RegExp(`["'\`](?:\\.{1,2}/)*(${DOC}/[^"'\`\\s$]*)`, 'g');
const joined = new RegExp(`["'\`](${DOC})["'\`]\\s*,\\s*["'\`]([\\w.@-]+(?:/[\\w.@-]+)*)["'\`]`, 'g');

test('the scan sees a document named in full or joined, and not a label that starts like one', () => {
  const refs = (line) => [
    ...[...line.matchAll(literal)].map((m) => m[1]),
    ...[...line.matchAll(joined)].map((m) => `${m[1]}/${m[2]}`),
  ];
  assert.deepEqual(refs('const WIKI = join(repo, "docs", "wiki");'), ['docs/wiki']);
  assert.deepEqual(refs('readFileSync("../../docs/legal/PRIVACY-POLICY.md")'), ['docs/legal/PRIVACY-POLICY.md']);
  assert.deepEqual(refs('const B = rule("docs", "docs: no rocket loader", { enabled: false });'), []);
});

test('no file the suite runs reads a document the rules let a change skip', () => {
  const files = execFileSync('git', ['ls-files', 'app', 'services', 'packages', 'tests', 'scripts', 'content', 'deploy'], {
    encoding: 'utf8',
  })
    .split('\n')
    .filter((f) => /\.(ts|tsx|js|mjs|cjs)$/.test(f) && !NOT_IN_THE_SUITE.test(f));
  const skipped = [];
  for (const file of files) {
    fs.readFileSync(file, 'utf8')
      .split('\n')
      .forEach((line, i) => {
        if (/^\s*(\/\/|\*|\/\*)/.test(line)) return;
        const refs = [...line.matchAll(literal)].map((m) => m[1]);
        refs.push(...[...line.matchAll(joined)].map((m) => `${m[1]}/${m[2]}`));
        for (const ref of refs) {
          // A folder (a trailing slash, or a last segment with no extension) is probed with a file inside it.
          const folder = ref.endsWith('/') || !/\.[A-Za-z0-9]+\\?$/.test(ref.split('/').pop());
          const probe = folder ? `${ref.replace(/\/$/, '')}/x` : ref;
          if (areasOf(probe).length === 0 && !NAMED_NOT_READ.some((r) => r.test(ref))) skipped.push(`${file}:${i + 1} ${ref}`);
        }
      });
  }
  assert.deepEqual(skipped, [], 'add a rule in changed-areas.js for each path, or NAMED_NOT_READ with the reason');
});
