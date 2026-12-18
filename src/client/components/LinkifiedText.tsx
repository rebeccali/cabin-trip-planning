import React, { useState } from 'react';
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
 * An inline-editable text input that displays clickable links when unfocused and
 * its value contains a URL. Clicking a link opens it; clicking anywhere else (or
 * tabbing onto the box) focuses the plain text input for editing.
 */
export function LinkifiedInput({
  value,
  className = '',
  onFocus,
  onBlur,
  autoFocus,
  ...rest
}: Omit<React.InputHTMLAttributes<HTMLInputElement>, 'value'> & { value: string }) {
  const [focused, setFocused] = useState(false);
  const showLinks = !focused && findLinks(value).length > 0;

  if (showLinks) {
    return (
      <div
        role="textbox"
        tabIndex={0}
        aria-label={rest['aria-label']}
        title={rest.title}
        onClick={(e) => {
          if ((e.target as HTMLElement).closest('a')) return;
          setFocused(true);
        }}
        onFocus={(e) => {
          if ((e.target as HTMLElement).closest('a')) return;
          setFocused(true);
        }}
        className={`${className} cursor-text break-words`}
      >
        <LinkifiedText inline text={value} />
      </div>
    );
  }

  return (
    <input
      {...rest}
      value={value}
      autoFocus={focused || autoFocus}
      onFocus={(e) => {
        setFocused(true);
        onFocus?.(e);
      }}
      onBlur={(e) => {
        setFocused(false);
        onBlur?.(e);
      }}
      className={className}
    />
  );
}
