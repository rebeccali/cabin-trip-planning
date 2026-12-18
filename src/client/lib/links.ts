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

function countChar(str: string, ch: string): number {
  let n = 0;
  for (let i = 0; i < str.length; i++) {
    if (str[i] === ch) n++;
  }
  return n;
}

/** Drops trailing punctuation and unbalanced closing brackets rarely belonging to a pasted link. */
function trimUrl(raw: string): string {
  let url = raw;
  while (true) {
    const trimmed = url.replace(/[.,;:!?'"”’]+$/, '');
    if (trimmed !== url) {
      url = trimmed;
      continue;
    }
    if (url.endsWith(')') && countChar(url, '(') < countChar(url, ')')) {
      url = url.slice(0, -1);
      continue;
    }
    if (url.endsWith(']') && countChar(url, '[') < countChar(url, ']')) {
      url = url.slice(0, -1);
      continue;
    }
    break;
  }
  return url;
}

/** Finds all safe clickable links in plain text, preserving their exact positions and typed text. */
export function findLinks(text: string): TextLink[] {
  if (!text) return [];
  const links: TextLink[] = [];
  for (const match of text.matchAll(URL_RE)) {
    const start = match.index ?? 0;
    const url = trimUrl(match[0]);
    if (!url) continue;
    const hasScheme = /^https?:\/\//i.test(url);
    const href = safeHref(hasScheme ? url : `https://${url}`);
    if (!href) continue;
    links.push({
      start,
      end: start + url.length,
      text: url,
      href,
    });
  }
  return links;
}
