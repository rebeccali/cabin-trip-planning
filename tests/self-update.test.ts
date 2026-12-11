import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { SiteUpdater, type Runner } from '../src/server/self-update.js';

function fakeRunner(responses: Record<string, string | Error>, calls: string[]): Runner {
  return async (cmd, args) => {
    const key = `${cmd} ${args.join(' ')}`;
    calls.push(key);
    const r = responses[key] ?? '';
    if (r instanceof Error) throw r;
    return r;
  };
}

const settle = () => new Promise((r) => setTimeout(r, 20));

describe('site self-update', () => {
  it('does nothing when already up to date', async () => {
    const calls: string[] = [];
    let exited = false;
    const u = new SiteUpdater(
      fakeRunner({ 'git rev-parse HEAD': 'aaa', 'git rev-parse @{u}': 'aaa' }, calls),
      { enabled: true, exit: () => (exited = true) },
    );
    const res = await u.start();
    assert.equal(res.upToDate, true);
    assert.ok(!calls.some((c) => c.startsWith('npm')));
    assert.equal(exited, false);
  });

  it('fast-forwards, installs only when the lockfile changed, builds, then exits', async () => {
    const calls: string[] = [];
    let exited = false;
    const u = new SiteUpdater(
      fakeRunner(
        {
          'git rev-parse HEAD': 'aaa',
          'git rev-parse @{u}': 'bbbbbbbbbb',
          'git diff --name-only HEAD bbbbbbbbbb': 'src/a.ts\npackage-lock.json',
        },
        calls,
      ),
      { enabled: true, exit: () => (exited = true) },
    );
    const res = await u.start();
    assert.equal(res.upToDate, false);
    assert.equal(res.status.targetCommit, 'bbbbbbb');
    await settle();
    await new Promise((r) => setTimeout(r, 600));
    assert.ok(calls.includes('git merge --ff-only bbbbbbbbbb'));
    assert.ok(calls.includes('npm ci --no-audit --no-fund'));
    assert.ok(calls.includes('npm run build'));
    assert.equal(u.getStatus().state, 'restarting');
    assert.equal(exited, true);
  });

  it('refuses local edits and diverged history, and keeps running on a failed build', async () => {
    const dirty = new SiteUpdater(
      fakeRunner({ 'git status --porcelain --untracked-files=no': ' M src/x.ts' }, []),
      { enabled: true, exit: () => assert.fail('should not exit') },
    );
    await assert.rejects(dirty.start(), /local edits/);

    const diverged = new SiteUpdater(
      fakeRunner(
        {
          'git rev-parse HEAD': 'aaa',
          'git rev-parse @{u}': 'bbb',
          'git merge-base --is-ancestor aaa bbb': new Error('no'),
        },
        [],
      ),
      { enabled: true, exit: () => assert.fail('should not exit') },
    );
    await assert.rejects(diverged.start(), /diverged/);

    const broken = new SiteUpdater(
      fakeRunner(
        { 'git rev-parse HEAD': 'aaa', 'git rev-parse @{u}': 'bbb', 'npm run build': new Error('tsc failed') },
        [],
      ),
      { enabled: true, exit: () => assert.fail('should not exit') },
    );
    await broken.start();
    await settle();
    assert.equal(broken.getStatus().state, 'error');
    assert.match(broken.getStatus().message, /tsc failed/);
  });

  it('is off unless enabled', async () => {
    const u = new SiteUpdater(fakeRunner({}, []), { enabled: false, exit: () => {} });
    await assert.rejects(u.start(), /turned off/);
  });
});
