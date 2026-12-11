import React from 'react';
import { safeHref } from '../lib/format';

const URL_RE = /\b(?:https?:\/\/|www\.)[^\s<>"]+/gi;

/** Drops trailing punctuation that is almost never part of a pasted link. */
function trimUrl(raw: string): string {
  let url = raw.replace(/[.,;:!?'"]+$/, '');
  while (url.endsWith(')') && (url.match(/\(/g)?.length ?? 0) < (url.match(/\)/g)?.length ?? 0)) {
    url = url.slice(0, -1);
  }
  return url;
}

/** Plain text with http(s) and www. links made clickable. Line breaks are kept. */
export function LinkifiedText({
  text,
  className = '',
  inline = false,
  renderText = (t) => t,
}: {
  text: string;
  className?: string;
  inline?: boolean;
  /** Renders the plain (non-link) stretches, e.g. to highlight names. */
  renderText?: (text: string) => React.ReactNode;
}) {
  const parts: React.ReactNode[] = [];
  let last = 0;
  for (const match of text.matchAll(URL_RE)) {
    const start = match.index ?? 0;
    const url = trimUrl(match[0]);
    const href = safeHref(url.startsWith('www.') ? `https://${url}` : url);
    if (!href) continue;
    if (start > last) parts.push(<React.Fragment key={`t${last}`}>{renderText(text.slice(last, start))}</React.Fragment>);
    parts.push(
      <a
        key={start}
        href={href}
        target="_blank"
        rel="noopener noreferrer"
        className="text-[var(--c-accent)] underline underline-offset-2 break-all hover:opacity-80"
      >
        {url}
      </a>,
    );
    last = start + url.length;
  }
  if (last < text.length) parts.push(<React.Fragment key={`t${last}`}>{renderText(text.slice(last))}</React.Fragment>);

  if (inline) return <span className={className}>{parts}</span>;
  return <div className={`whitespace-pre-wrap break-words ${className}`}>{parts}</div>;
}
