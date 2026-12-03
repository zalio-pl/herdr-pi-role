import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { openFlags, spec, fork } from '../host.mjs';
import { roleCompletions as complete, roleHint as hint, roleHelp as help } from '../guide.ts';

const main = { mode: 'main', inbox: 0, roles: [] };

test('--work and --fresh lead the name in any order; anything after the name stays the job', () => {
  assert.deepEqual(openFlags('--fresh Critic look for gaps'), { work: false, fresh: true, rest: 'Critic look for gaps' });
  assert.deepEqual(openFlags('--fresh --work Notes'), { work: true, fresh: true, rest: 'Notes' });
  assert.deepEqual(openFlags('--WORK --fresh'), { work: true, fresh: true, rest: '' });
  assert.deepEqual(openFlags('Critic keep --fresh literal'), { work: false, fresh: false, rest: 'Critic keep --fresh literal' });
  assert.deepEqual(openFlags('--freshness Critic'), { work: false, fresh: false, rest: '--freshness Critic' });
});

test('spec keeps fresh on the agent; Historian starts empty anyway, so fresh is not recorded there', () => {
  assert.equal(spec('Critic', '', false, {}, true).fresh, true);
  assert.equal(spec('Critic').fresh, false);
  assert.equal(spec('Historian', '', false, {}, true).fresh, false);
});

function fakeSessions(branch) {
  const calls = [];
  const session = (id, file) => ({
    entries: [], getSessionId: () => id, getSessionFile: () => file, getEntry: () => true, getBranch: () => branch,
    createBranchedSession() { calls.push('branched'); file = file + '.fork'; id = 'child'; return true; },
    appendMessage(m) { this.entries.push(m); }, appendSessionInfo() {}, appendCustomEntry(type, data) { this.owner = data; },
  });
  const SessionManager = {
    create: () => { calls.push('create'); return session('empty', '/s/empty.jsonl'); },
    open: () => { calls.push('open'); return session('main', parent); },
  };
  const dir = mkdtempSync(join(tmpdir(), 'fresh-')), parent = join(dir, 'main.jsonl');
  writeFileSync(parent, '');
  const ctx = { cwd: dir, sessionManager: { getSessionFile: () => parent, getSessionDir: () => dir, getLeafId: () => 'leaf', getSessionId: () => 'main', getBranch: () => branch } };
  return { SessionManager, ctx, calls };
}

test('a fresh agent starts from an empty session linked to Main; a normal one copies the branch', () => {
  const branch = [{ type: 'message', message: { role: 'user', content: 'earlier decision' } }];
  const freshRun = fakeSessions(branch);
  const { owner } = fork(freshRun.SessionManager, freshRun.ctx, spec('Critic', '', false, {}, true));
  assert.deepEqual(freshRun.calls, ['create']);
  assert.equal(owner.fresh, true);

  const normal = fakeSessions(branch);
  fork(normal.SessionManager, normal.ctx, spec('Critic'));
  assert.deepEqual(normal.calls, ['open', 'branched']);
});

test('menus, hints and help offer --fresh next to --work', () => {
  const values = (prefix) => complete(prefix, main)?.map((x) => x.value) ?? [];
  assert(values('--f').includes('--fresh'));
  assert(values('--fresh ').includes('--fresh Critic'));
  assert(values('--fresh ').includes('--fresh --work'));
  assert(!values('--fresh --work ').includes('--fresh --work --fresh'));
  assert(values('--work --fresh ').includes('--work --fresh Critic'));
  assert.equal(complete('--fresh Critic look for gaps', main), null);
  assert.match(hint('/agent --fresh Critic', main).join(' '), /without Main’s history/);
  assert.match(hint('/agent --fresh --work Notes', main).join(' '), /edit files/);
  assert.match(help(main, 'fresh'), /starts empty/);
});
