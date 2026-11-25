/**
 * session-budget.test.js — unit tests for the Stop hook that warns about a long session.
 *
 * Purpose: pin when the warning fires (a threshold crossed, then every tenth turn), that
 *          the hook never blocks, and that a malformed payload leaves the session alone.
 * Version: v0.5.7 · Sprint: question expansion (2026-11-24)
 * Run: node --test scripts/test/
 */

'use strict';

const { test, describe } = require('node:test');
const assert = require('node:assert/strict');
const { spawnSync } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const HOOK = path.join(__dirname, '..', '..', '.claude', 'hooks', 'session-budget.js');
const { evaluate, limits, startTime, REPEAT_EVERY_TURNS } = require(HOOK);

const MIN = 60000;
const LIM = { minutes: 50, turns: 40 };

describe('session-budget: limits', () => {
  test('defaults are 50 minutes and 40 turns', () => {
    assert.deepEqual(limits({}), LIM);
  });

  test('the environment overrides them, and nonsense falls back', () => {
    assert.deepEqual(limits({ SESSION_BUDGET_MINUTES: '30', SESSION_BUDGET_TURNS: '12' }), { minutes: 30, turns: 12 });
    assert.deepEqual(limits({ SESSION_BUDGET_MINUTES: 'soon', SESSION_BUDGET_TURNS: '-3' }), LIM);
  });
});

describe('session-budget: evaluate', () => {
  test('a young session counts the turn and says nothing', () => {
    const out = evaluate({ startedAt: 0, turns: 4 }, 10 * MIN, LIM);
    assert.equal(out.message, null);
    assert.equal(out.state.turns, 5);
  });

  test('warns at 50 minutes, naming the three commands', () => {
    const out = evaluate({ startedAt: 0, turns: 4 }, 50 * MIN, LIM);
    assert.match(out.message, /50 min and 5 turns/);
    assert.match(out.message, /\/handoff, then \/clear, then \/pickup/);
    assert.equal(out.state.warnedAtTurn, 5);
  });

  test('warns at the turn threshold whatever the clock says', () => {
    const out = evaluate({ startedAt: 0, turns: 39 }, 5 * MIN, LIM);
    assert.match(out.message, /40 turns/);
  });

  test('stays quiet after a warning, then repeats every tenth turn', () => {
    let state = evaluate({ startedAt: 0, turns: 0 }, 55 * MIN, LIM).state;
    for (let i = 1; i < REPEAT_EVERY_TURNS; i++) {
      const out = evaluate(state, 56 * MIN, LIM);
      assert.equal(out.message, null, `turn ${out.state.turns} should be quiet`);
      state = out.state;
    }
    assert.notEqual(evaluate(state, 57 * MIN, LIM).message, null);
  });
});

describe('session-budget: startTime', () => {
  test('falls back to now when there is no transcript', () => {
    assert.equal(startTime(path.join(os.tmpdir(), 'no-such-transcript.jsonl'), 1234), 1234);
    assert.equal(startTime(undefined, 99), 99);
  });
});

describe('session-budget: the process', () => {
  const run = (input, env = {}) =>
    spawnSync(process.execPath, [HOOK], { input, encoding: 'utf8', env: { ...process.env, ...env } });

  test('never blocks: exit 0 on a malformed payload, with no output', () => {
    const out = run('not json');
    assert.equal(out.status, 0);
    assert.equal(out.stdout, '');
  });

  test('keeps a count per session and warns in JSON at the threshold', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'session-budget-'));
    const env = { CLAUDE_PROJECT_DIR: dir, SESSION_BUDGET_TURNS: '2', AIOS_SKIP_SESSION_BUDGET: '' };
    const payload = JSON.stringify({ session_id: 'abc-123', hook_event_name: 'Stop' });

    assert.equal(run(payload, env).stdout, '');
    const second = run(payload, env);
    assert.equal(second.status, 0);
    assert.match(JSON.parse(second.stdout).systemMessage, /2 turns/);

    const state = JSON.parse(fs.readFileSync(path.join(dir, '.claude', '.session-budget', 'abc-123.json'), 'utf8'));
    assert.equal(state.turns, 2);
    assert.equal(run(JSON.stringify({ session_id: 'other' }), env).stdout, '', 'a new session starts at zero');
    fs.rmSync(dir, { recursive: true, force: true });
  });

  test('the escape hatch writes nothing', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'session-budget-'));
    const out = run(JSON.stringify({ session_id: 'abc' }), { CLAUDE_PROJECT_DIR: dir, AIOS_SKIP_SESSION_BUDGET: '1' });
    assert.equal(out.status, 0);
    assert.equal(fs.existsSync(path.join(dir, '.claude')), false);
    fs.rmSync(dir, { recursive: true, force: true });
  });
});
