/**
 * pre-commit.test.js — integration tests for the git pre-commit hook.
 *
 * Purpose: prove the hook stops a staged credential in a real git repository, and gets
 *          out of the way everywhere else; since v0.5.7, that it warns of a stale or unstaged
 *          CODEMAP.md and still lets the commit through.
 * Version: v0.5.7 (the codemap warning)
 * Sprint:  v0.5.6; Sprint 53's carried lows
 *
 * Run: npm test
 *
 * The "secret" is SYNTHETIC and assembled at runtime, so this file never contains a
 * credential-shaped string and can itself be committed through the gate it tests.
 */

'use strict';

const { test, describe } = require('node:test');
const assert = require('node:assert/strict');
const { execFileSync, spawnSync } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const HOOK = path.join(__dirname, '..', 'pre-commit.js');
const FAKE_KEY = ['AKIA', 'IOSFODNN7', 'EXAMPLE'].join(''); // AWS's documentation placeholder

/** Runs fn inside a throwaway directory, optionally a git repo with `files` staged. */
function inTempDir({ gitRepo, files = {} }, fn) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'aios-precommit-'));
  try {
    if (gitRepo) execFileSync('git', ['init', '-q'], { cwd: dir });
    for (const [name, content] of Object.entries(files)) fs.writeFileSync(path.join(dir, name), content);
    if (gitRepo && Object.keys(files).length) execFileSync('git', ['add', '-A'], { cwd: dir });
    return fn(dir);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

const runHook = (cwd, env = {}) =>
  spawnSync(process.execPath, [HOOK], {
    cwd,
    encoding: 'utf8',
    env: { ...process.env, AIOS_ALLOW_SECRET_COMMIT: '', ...env },
  });

describe('pre-commit: credencial no stage', () => {
  const files = { 'config.js': `const k = '${FAKE_KEY}';\n` };

  test('para o commit e nomeia o arquivo, sem ecoar o valor', () => {
    inTempDir({ gitRepo: true, files }, (dir) => {
      const r = runHook(dir);
      assert.equal(r.status, 1);
      assert.match(r.stderr, /config\.js/);
      assert.ok(!r.stderr.includes(FAKE_KEY), 'o valor não pode aparecer na mensagem');
    });
  });

  test('o escape hatch libera', () => {
    inTempDir({ gitRepo: true, files }, (dir) => {
      assert.equal(runHook(dir, { AIOS_ALLOW_SECRET_COMMIT: '1' }).status, 0);
    });
  });

  test('um .env staged para o commit mesmo sem credencial dentro', () => {
    inTempDir({ gitRepo: true, files: { '.env': 'PORT=3000\n' } }, (dir) => {
      assert.equal(runHook(dir).status, 1);
    });
  });
});

describe('pre-commit: sai do caminho', () => {
  test('stage limpo passa', () => {
    inTempDir({ gitRepo: true, files: { 'index.js': 'module.exports = 1;\n' } }, (dir) => {
      assert.equal(runHook(dir).status, 0);
    });
  });

  // Removing a committed secret file is the fix, not the offence.
  test('remover um .env rastreado continua possível', () => {
    inTempDir({ gitRepo: true, files: { '.env': 'PORT=3000\n' } }, (dir) => {
      const identity = ['-c', 'user.name=test', '-c', 'user.email=test@example.com'];
      execFileSync('git', [...identity, 'commit', '-q', '-m', 'seed'], { cwd: dir });
      execFileSync('git', ['rm', '-q', '.env'], { cwd: dir });
      assert.equal(runHook(dir).status, 0);
    });
  });

  test('fora de um repositório git, falha aberto', () => {
    inTempDir({ gitRepo: false, files: { 'config.js': `const k = '${FAKE_KEY}';\n` } }, (dir) => {
      assert.equal(runHook(dir).status, 0);
    });
  });
});

describe('pre-commit: o aviso do CODEMAP', () => {
  const CODEMAP = path.join(__dirname, '..', 'codemap.js');
  const NEW_FILE = '/** Purpose: b. */\nmodule.exports = 2;\n';
  const map = (dir) => execFileSync(process.execPath, ['scripts/codemap.js'], { cwd: dir, stdio: 'ignore' });

  /** A repo with the real codemap script and one code file, its map written and staged. */
  function withMap(fn) {
    inTempDir({ gitRepo: true, files: { 'a.js': '/** Purpose: a. */\nmodule.exports = 1;\n' } }, (dir) => {
      fs.mkdirSync(path.join(dir, 'scripts'));
      fs.copyFileSync(CODEMAP, path.join(dir, 'scripts', 'codemap.js'));
      execFileSync('git', ['add', '-A'], { cwd: dir });
      map(dir);
      execFileSync('git', ['add', 'CODEMAP.md'], { cwd: dir });
      fn(dir);
    });
  }

  test('mapa em dia e staged: sem aviso', () => {
    withMap((dir) => {
      const r = runHook(dir);
      assert.equal(r.status, 0);
      assert.doesNotMatch(r.stderr, /CODEMAP/);
    });
  });

  // Sprint 53's trap: the map written before the new file was added lists `git ls-files`, so it misses it.
  test('mapa feito antes do git add de um arquivo novo: avisa e deixa passar', () => {
    withMap((dir) => {
      fs.writeFileSync(path.join(dir, 'b.js'), NEW_FILE);
      map(dir);
      execFileSync('git', ['add', 'b.js'], { cwd: dir });
      const r = runHook(dir);
      assert.equal(r.status, 0);
      assert.match(r.stderr, /CODEMAP\.md está desatualizado/);
    });
  });

  test('mapa refeito mas não staged: avisa e deixa passar', () => {
    withMap((dir) => {
      fs.writeFileSync(path.join(dir, 'b.js'), NEW_FILE);
      execFileSync('git', ['add', 'b.js'], { cwd: dir });
      map(dir);
      const r = runHook(dir);
      assert.equal(r.status, 0);
      assert.match(r.stderr, /CODEMAP\.md mudou e não está staged/);
    });
  });
});
