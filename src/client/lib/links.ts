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
 * Matches non-whitespace URL body chars, stopping before a ',' or ';' that is
 * immediately followed by another explicit http(s):// URL (e.g. https://a.com,https://b.com).
 */
const URL_TAIL = `(?:(?![,;]https?:\\/\\/)[^\\s<>"])`;

/**
 * Matches:
 * 1. Explicit http(s):// URLs (allowed after ':', '(', '[', quotes, ',', ';', etc.)
 * 2. www.<host> URLs with at least one dot after www.
 * 3. Bare domains ending in a common TLD.
 */
const URL_RE = new RegExp(
  `(?<![a-z0-9_@./\\\\-])https?:\\/\\/${URL_TAIL}+` +
    `|(?<![a-z0-9_@./:\\\\-])(?:` +
    `www\\.[a-z0-9-]+(?:\\.[a-z0-9-]+)+${URL_TAIL}*` +
    `|(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\\.)+(?:${COMMON_TLDS})(?![a-z0-9_@+-]|\\.[a-z0-9])(?::\\d+)?(?:[/?#]${URL_TAIL}*)?` +
    `)`,
  'gi',
);

const UNSAFE_SCHEME_PREFIX_RE = /(?:^|[^a-z0-9])(?:javascript|data|vbscript|mailto|file|ftp)$/i;
const TRAILING_PUNCT = new Set(['.', ',', ';', ':', '!', '?', "'", '"', '”', '’']);

interface AtRun {
  start: number;
  end: number;
  firstAt: number;
  /** Sorted positions of '@' in the run not immediately preceded by '/'. */
  emailAts: number[];
  /** Sorted positions of '?' or '#' in the run. */
  qhIndices: number[];
}

function isRunDelimiter(code: number): boolean {
  if (code <= 32) return true;
  switch (code) {
    case 34: // "
    case 39: // '
    case 40: // (
    case 41: // )
    case 44: // ,
    case 59: // ;
    case 60: // <
    case 62: // >
    case 91: // [
    case 93: // ]
    case 160: // nbsp
      return true;
    default:
      return code > 127 && /\s/.test(String.fromCharCode(code));
  }
}

/** Collects all '@' runs in one linear left-to-right scan (no regex backtracking). */
function findAtRuns(text: string): AtRun[] {
  if (!text.includes('@')) return [];
  const runs: AtRun[] = [];
  const len = text.length;
  let i = 0;

  while (i < len) {
    while (i < len && isRunDelimiter(text.charCodeAt(i))) i++;
    if (i >= len) break;

    const start = i;
    let firstAt = -1;
    const emailAts: number[] = [];
    const qhIndices: number[] = [];

    while (i < len && !isRunDelimiter(text.charCodeAt(i))) {
      const code = text.charCodeAt(i);
      if (code === 63 || code === 35) {
        qhIndices.push(i);
      } else if (code === 64) {
        if (firstAt === -1) firstAt = i;
        if (i === start || text.charCodeAt(i - 1) !== 47) {
          emailAts.push(i);
        }
      }
      i++;
    }

    if (firstAt !== -1) {
      runs.push({ start, end: i, firstAt, emailAts, qhIndices });
    }
  }
  return runs;
}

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

/** Finds all safe clickable links in plain text, preserving their exact positions and typed text. */
export function findLinks(text: string): TextLink[] {
  if (!text) return [];
  const atRuns = findAtRuns(text);
  let atIdx = 0;
  let emailAtPtr = 0;
  let qhPtr = 0;
  const links: TextLink[] = [];

  for (const match of text.matchAll(URL_RE)) {
    const start = match.index ?? 0;
    const url = trimUrl(match[0]);
    if (!url) continue;
    const end = start + url.length;
    const hasScheme = /^https?:\/\//i.test(url);

    // Allow labels like "Map:https://example.com" while rejecting "javascript:https://...".
    if (hasScheme && start > 0 && text[start - 1] === ':') {
      const beforeColon = text.slice(Math.max(0, start - 16), start - 1);
      if (UNSAFE_SCHEME_PREFIX_RE.test(beforeColon)) continue;
    }

    // Advance pointers over precomputed '@' runs in amortized O(1).
    while (atIdx < atRuns.length && atRuns[atIdx]!.end <= start) {
      atIdx++;
      emailAtPtr = 0;
      qhPtr = 0;
    }
    const run = atIdx < atRuns.length && atRuns[atIdx]!.start < end ? atRuns[atIdx]! : null;
    if (run) {
      if (run.firstAt < start) continue;
      if (!hasScheme) {
        while (qhPtr < run.qhIndices.length && run.qhIndices[qhPtr]! < start) qhPtr++;
        const queryOrHash = qhPtr < run.qhIndices.length ? run.qhIndices[qhPtr]! : run.end;
        while (emailAtPtr < run.emailAts.length && run.emailAts[emailAtPtr]! < start) emailAtPtr++;
        if (emailAtPtr < run.emailAts.length && run.emailAts[emailAtPtr]! < queryOrHash) continue;
      }
    }

    const href = safeHref(hasScheme ? url : `https://${url}`);
    if (!href) continue;
    const parsed = new URL(href);
    if (parsed.username || parsed.password) continue;
    links.push({ start, end, text: url, href });
  }
  return links;
}
