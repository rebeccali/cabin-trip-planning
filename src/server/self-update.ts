import { execFile } from 'node:child_process';

export type SiteUpdateState = 'idle' | 'checking' | 'updating' | 'restarting' | 'error';

export interface SiteUpdateStatus {
  enabled: boolean;
  state: SiteUpdateState;
  /** Commit the running server was started from. */
  runningCommit: string;
  /** Commit being deployed, once known. */
  targetCommit: string;
  message: string;
  updatedAt: string;
}

/** Runs a command in the repo and resolves with trimmed stdout. Injectable for tests. */
export type Runner = (cmd: string, args: string[], timeoutMs: number) => Promise<string>;

export function makeRunner(cwd: string): Runner {
  return (cmd, args, timeoutMs) =>
    new Promise((resolve, reject) => {
      execFile(cmd, args, { cwd, timeout: timeoutMs, maxBuffer: 8 * 1024 * 1024 }, (err, stdout, stderr) => {
        if (err) {
          const tail = `${stderr}`.trim().split('\n').slice(-3).join(' ');
          reject(new Error(`${cmd} ${args.join(' ')} failed${tail ? `: ${tail}` : ''}`));
        } else {
          resolve(`${stdout}`.trim());
        }
      });
    });
}

/**
 * Pulls new commits from the checkout's upstream branch, rebuilds and restarts.
 * Fast-forward only, no user input reaches any command, one run at a time.
 * The restart is an exit: launchd's KeepAlive starts the new build.
 */
export class SiteUpdater {
  private status: SiteUpdateStatus;
  /** Full commit the running server was started from, or '' if unknown. */
  private runningFull = '';

  constructor(
    private readonly run: Runner,
    private readonly opts: { enabled: boolean; exit: () => void },
  ) {
    this.status = {
      enabled: opts.enabled,
      state: 'idle',
      runningCommit: '',
      targetCommit: '',
      message: '',
      updatedAt: new Date().toISOString(),
    };
  }

  async init(): Promise<void> {
    try {
      this.runningFull = await this.run('git', ['rev-parse', 'HEAD'], 10_000);
      this.status.runningCommit = this.runningFull.slice(0, 7);
    } catch {
      this.status.runningCommit = 'unknown';
    }
  }

  getStatus(): SiteUpdateStatus {
    return { ...this.status };
  }

  private set(patch: Partial<SiteUpdateStatus>): void {
    this.status = { ...this.status, ...patch, updatedAt: new Date().toISOString() };
  }

  /**
   * Checks for new commits. Resolves once the check is done: either already up to
   * date, or the update has started in the background.
   */
  async start(): Promise<{ upToDate: boolean; status: SiteUpdateStatus }> {
    if (!this.opts.enabled) throw new Error('Site updates are turned off on this server');
    if (['checking', 'updating', 'restarting'].includes(this.status.state)) {
      return { upToDate: false, status: this.getStatus() };
    }
    this.set({ state: 'checking', message: 'Checking GitHub for changes…', targetCommit: '' });
    let target: string;
    try {
      const dirty = await this.run('git', ['status', '--porcelain', '--untracked-files=no'], 15_000);
      if (dirty) throw new Error('The server copy has local edits, so it was left alone');
      await this.run('git', ['fetch', '--quiet'], 60_000);
      const head = await this.run('git', ['rev-parse', 'HEAD'], 10_000);
      target = await this.run('git', ['rev-parse', '@{u}'], 10_000);
      // A checkout already at the target can still be ahead of the running build,
      // e.g. when a previous update pulled but then failed to build: rebuild it.
      const builtCurrent = !this.runningFull || head === this.runningFull;
      if (head === target && builtCurrent) {
        this.set({ state: 'idle', message: 'Already up to date' });
        return { upToDate: true, status: this.getStatus() };
      }
      if (head !== target) {
        // Refuse anything that isn't a straight fast-forward.
        await this.run('git', ['merge-base', '--is-ancestor', head, target], 10_000).catch(() => {
          throw new Error('The server copy has diverged from GitHub, so it was left alone');
        });
      }
    } catch (err) {
      this.set({ state: 'error', message: (err as Error).message });
      throw err;
    }
    this.set({ state: 'updating', targetCommit: target.slice(0, 7), message: 'Pulling and building…' });
    void this.deploy(target);
    return { upToDate: false, status: this.getStatus() };
  }

  private async deploy(target: string): Promise<void> {
    try {
      // Compare with what is running, not HEAD, so a retry after a failed build
      // still reinstalls packages that changed.
      const from = this.runningFull || 'HEAD';
      const changed = await this.run('git', ['diff', '--name-only', from, target], 10_000);
      await this.run('git', ['merge', '--ff-only', target], 60_000);
      if (changed.split('\n').some((f) => f === 'package.json' || f === 'package-lock.json')) {
        this.set({ message: 'Installing packages…' });
        // The service runs with NODE_ENV=production, where npm ci skips devDependencies;
        // the build needs them (vite, typescript).
        await this.run('npm', ['ci', '--include=dev', '--no-audit', '--no-fund'], 10 * 60_000);
      }
      this.set({ message: 'Building…' });
      await this.run('npm', ['run', 'build'], 10 * 60_000);
      this.set({ state: 'restarting', message: 'Restarting…' });
      setTimeout(() => this.opts.exit(), 500);
    } catch (err) {
      this.set({ state: 'error', message: (err as Error).message });
    }
  }
}
