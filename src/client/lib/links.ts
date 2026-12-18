import { safeHref } from './format.js';

export interface TextLink {
  start: number;
  end: number;
  /** The exact substring as typed by the user. */
  text: string;
  /** Safe http(s) URL suitable for an anchor href. */
  href: string;
}

const COMMON_TLDS = 'com|org|net|edu|gov|io|co|us|uk|ca|nz|au|app|dev';

/**
 * Matches http(s):// URLs, www. URLs, and bare domains ending in a common TLD
 * (not part of an email address or non-http scheme like javascript:).
 */
const URL_RE = new RegExp(
  `(?<![a-z0-9_@./:\\\\-])(` +
    `https?:\\/\\/[^\\s<>"]+` +
    `|www\\.[a-z0-9-]+(?:\\.[a-z0-9-]+)+[^\\s<>"]*` +
    `|(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\\.)+(?:${COMMON_TLDS})(?![a-z0-9_@+-]|\\.[a-z0-9])(?::\\d+)?(?:[/?#][^\\s<>"]*)?` +
    `)`,
  'gi',
);

const TRAILING_PUNCT = new Set(['.', ',', ';', ':', '!', '?', "'", '"', '”', '’']);

/** Drops trailing punctuation and unbalanced closing brackets in linear time. */
function trimUrl(raw: string): string {
  let openParen = 0;
  let closeParen = 0;
  let openBracket = 0;
  let closeBracket = 0;
  for (let i = 0; i < raw.length; i++) {
    const ch = raw[i];
    if (ch === '(') openParen++;
    else if (ch === ')') closeParen++;
    else if (ch === '[') openBracket++;
    else if (ch === ']') closeBracket++;
  }

  let end = raw.length;
  while (end > 0) {
    const ch = raw[end - 1]!;
    if (TRAILING_PUNCT.has(ch)) {
      end--;
      continue;
    }
    if (ch === ')' && openParen < closeParen) {
      closeParen--;
      end--;
      continue;
    }
    if (ch === ']' && openBracket < closeBracket) {
      closeBracket--;
      end--;
      continue;
    }
    break;
  }
  return end === raw.length ? raw : raw.slice(0, end);
}

/** Returns true if the whitespace-delimited token containing [start, end) has '@' before any '/?#'. */
function isEmailLikeToken(text: string, start: number, end: number): boolean {
  let tokenStart = start;
  while (tokenStart > 0 && !/\s/.test(text[tokenStart - 1]!)) tokenStart--;
  let tokenEnd = end;
  while (tokenEnd < text.length && !/\s/.test(text[tokenEnd]!)) tokenEnd++;
  for (let i = tokenStart; i < tokenEnd; i++) {
    const ch = text[i];
    if (i >= start && (ch === '/' || ch === '?' || ch === '#')) return false;
    if (ch === '@') return true;
  }
  return false;
}

/** Finds all safe clickable links in plain text, preserving their exact positions and typed text. */
export function findLinks(text: string): TextLink[] {
  if (!text) return [];
  const links: TextLink[] = [];
  for (const match of text.matchAll(URL_RE)) {
    const start = match.index ?? 0;
    const url = trimUrl(match[0]);
    if (!url) continue;
    const end = start + url.length;
    const hasScheme = /^https?:\/\//i.test(url);
    if (!hasScheme && isEmailLikeToken(text, start, end)) continue;
    const href = safeHref(hasScheme ? url : `https://${url}`);
    if (!href) continue;
    links.push({ start, end, text: url, href });
  }
  return links;
}
