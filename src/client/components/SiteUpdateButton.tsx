import React, { useEffect, useRef, useState } from 'react';
import { AlertTriangle, Check, RefreshCw } from 'lucide-react';
import { api, ApiError } from '../lib/api';

type Phase =
  | { kind: 'idle' }
  | { kind: 'checking' }
  | { kind: 'upToDate' }
  | { kind: 'deploying'; message: string; target: string }
  | { kind: 'error'; message: string };

/**
 * Admin-only: asks the server to pull new commits from GitHub, rebuild and restart,
 * then reloads the page once the new version is running.
 */
export function SiteUpdateButton() {
  const [phase, setPhase] = useState<Phase>({ kind: 'idle' });
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => () => {
    if (timer.current) clearTimeout(timer.current);
  }, []);

  const poll = (target: string, startedAt: number) => {
    timer.current = setTimeout(async () => {
      if (Date.now() - startedAt > 10 * 60 * 1000) {
        setPhase({ kind: 'error', message: 'Update is taking too long. Check the server.' });
        return;
      }
      try {
        const s = await api.getSiteUpdate();
        if (s.runningCommit === target) {
          window.location.reload();
          return;
        }
        if (s.state === 'error') {
          setPhase({ kind: 'error', message: s.message });
          return;
        }
        setPhase({ kind: 'deploying', message: s.message || 'Updating…', target });
      } catch {
        // Server is restarting; keep waiting.
        setPhase({ kind: 'deploying', message: 'Restarting…', target });
      }
      poll(target, startedAt);
    }, 2000);
  };

  const start = async () => {
    setPhase({ kind: 'checking' });
    try {
      const res = await api.startSiteUpdate();
      if (res.upToDate) {
        setPhase({ kind: 'upToDate' });
        timer.current = setTimeout(() => setPhase({ kind: 'idle' }), 2500);
        return;
      }
      setPhase({ kind: 'deploying', message: res.status.message, target: res.status.targetCommit });
      poll(res.status.targetCommit, Date.now());
    } catch (err) {
      setPhase({ kind: 'error', message: err instanceof ApiError ? err.message : 'Update failed' });
    }
  };

  const busy = phase.kind === 'checking' || phase.kind === 'deploying';
  const label =
    phase.kind === 'checking'
      ? 'Checking…'
      : phase.kind === 'deploying'
        ? phase.message.replace(/…$/, '') + '…'
        : phase.kind === 'upToDate'
          ? 'Up to date'
          : phase.kind === 'error'
            ? `Failed: ${phase.message}`
            : 'Update';

  return (
    <button
      type="button"
      onClick={() => void start()}
      disabled={busy}
      title={
        phase.kind === 'error'
          ? phase.message
          : 'Check GitHub for a new version of the site and deploy it'
      }
      className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full border bg-white hover:bg-[var(--c-surface)] transition-colors cursor-pointer disabled:cursor-wait max-w-[11rem] ${
        phase.kind === 'error'
          ? 'border-[#E7B9A8] text-[#8F3A1E]'
          : 'border-[var(--c-border)] text-[var(--c-ink)]'
      }`}
    >
      {phase.kind === 'upToDate' ? (
        <Check className="w-3.5 h-3.5 text-[var(--c-accent)] shrink-0" />
      ) : phase.kind === 'error' ? (
        <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
      ) : (
        <RefreshCw
          className={`w-3.5 h-3.5 text-[var(--c-accent)] shrink-0 ${busy ? 'animate-spin' : ''}`}
        />
      )}
      <span className="truncate">{label}</span>
    </button>
  );
}
