import React from 'react';
import { findLinks } from '../lib/links';

/** Plain text with http(s), www., and bare-domain links made clickable. Line breaks are kept. */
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
  for (const link of findLinks(text)) {
    if (link.start > last) {
      parts.push(
        <React.Fragment key={`t${last}`}>{renderText(text.slice(last, link.start))}</React.Fragment>,
      );
    }
    parts.push(
      <a
        key={link.start}
        href={link.href}
        target="_blank"
        rel="noopener noreferrer"
        onClick={(e) => e.stopPropagation()}
        className="text-[var(--c-accent)] underline underline-offset-2 break-all hover:opacity-80"
      >
        {link.text}
      </a>,
    );
    last = link.end;
  }
  if (last < text.length) {
    parts.push(<React.Fragment key={`t${last}`}>{renderText(text.slice(last))}</React.Fragment>);
  }

  if (inline) return <span className={className}>{parts}</span>;
  return <div className={`whitespace-pre-wrap break-words ${className}`}>{parts}</div>;
}

/**
 * Renders clickable links found in an always-mounted input/textarea value as a
 * compact wrapping row directly below the field. Renders nothing when no links exist.
 */
export function FieldLinks({ text, className = '' }: { text: string; className?: string }) {
  const links = findLinks(text);
  if (links.length === 0) return null;
  return (
    <div className={`flex flex-wrap gap-x-2 gap-y-0.5 text-xs leading-snug ${className}`}>
      {links.map((link) => (
        <a
          key={link.start}
          href={link.href}
          target="_blank"
          rel="noopener noreferrer"
          className="text-[var(--c-accent)] underline underline-offset-2 break-all hover:opacity-80"
        >
          {link.text}
        </a>
      ))}
    </div>
  );
}
