/**
 * HMWEB: what the office itself can say about the work, without trusting anybody's word: what changed since before it
 * began, and simple checks of the pages. Review and the director get these as facts.
 */
import type { ChainChange, ChainCheck, ChainReport } from '../../shared/building.ts';
import type { WorkFile } from './files.ts';

const MAX_DIFF = 6000;
const MAX_LINE = 400;
/** Above this many cells, the middle of the file counts as replaced as a whole. */
const MAX_CELLS = 4_000_000;
const MAX_CHECKS = 30;

/** `before`: the folder as it was, or null when there is no copy. */
export function inspect(before: readonly WorkFile[] | null, files: readonly WorkFile[]): ChainReport {
  const changes: ChainChange[] = [];
  const checks: ChainCheck[] = [];
  const names = new Set([...(before ?? []), ...files].map((f) => f.name));
  for (const f of files) {
    const old = before?.find((b) => b.name === f.name);
    if (before) changes.push(change(old, f));
    const known = new Set((old ? checksOf(old, names) : []).map(keyOf));
    // The list of files is only complete when there is a copy from before.
    for (const c of checksOf(f, before ? names : null)) checks.push(known.has(keyOf(c)) ? { ...c, old: true } : c);
  }
  checks.sort((a, b) => Number(a.old ?? false) - Number(b.old ?? false));
  return { compared: before !== null, changes, checks: checks.slice(0, MAX_CHECKS) };
}

const keyOf = (c: ChainCheck) => `${c.code} ${c.detail ?? ''}`;

function change(old: WorkFile | undefined, now: WorkFile): ChainChange {
  const lines = now.text === undefined ? 0 : now.text.split('\n').length;
  if (!old) return { name: now.name, kind: 'new', added: lines, removed: 0 };
  // Not text, or only part of it was read: say that it was touched, not how.
  if (old.text === undefined || now.text === undefined || old.cut || now.cut) return { name: now.name, kind: 'unknown', added: 0, removed: 0 };
  const hunks = diff(old.text.split(/\r?\n/), now.text.split(/\r?\n/));
  if (!hunks.length) return { name: now.name, kind: 'same', added: 0, removed: 0 };
  const text = hunks.map(show).join('\n');
  return {
    name: now.name,
    kind: 'changed',
    added: hunks.reduce((n, h) => n + h.added.length, 0),
    removed: hunks.reduce((n, h) => n + h.removed.length, 0),
    diff: text.slice(0, MAX_DIFF),
    ...(text.length > MAX_DIFF ? { cut: true } : {}),
  };
}

interface Hunk {
  /** Line in the new file, from 1. */
  at: number;
  removed: string[];
  added: string[];
}

function diff(a: string[], b: string[]): Hunk[] {
  let start = 0;
  while (start < a.length && start < b.length && a[start] === b[start]) start++;
  let endA = a.length;
  let endB = b.length;
  while (endA > start && endB > start && a[endA - 1] === b[endB - 1]) {
    endA--;
    endB--;
  }
  const n = endA - start;
  const m = endB - start;
  if (!n && !m) return [];
  if (!n || !m || n * m > MAX_CELLS) return [{ at: start + 1, removed: a.slice(start, endA), added: b.slice(start, endB) }];
  // Longest common subsequence of the middle.
  const w = m + 1;
  const lcs = new Uint32Array((n + 1) * w);
  for (let i = n - 1; i >= 0; i--)
    for (let j = m - 1; j >= 0; j--) lcs[i * w + j] = a[start + i] === b[start + j] ? lcs[(i + 1) * w + j + 1] + 1 : Math.max(lcs[(i + 1) * w + j], lcs[i * w + j + 1]);
  const hunks: Hunk[] = [];
  let open: Hunk | undefined;
  let i = 0;
  let j = 0;
  while (i < n || j < m) {
    if (i < n && j < m && a[start + i] === b[start + j]) {
      open = undefined;
      i++;
      j++;
      continue;
    }
    if (!open) hunks.push((open = { at: start + j + 1, removed: [], added: [] }));
    if (j >= m || (i < n && lcs[(i + 1) * w + j] >= lcs[i * w + j + 1])) open.removed.push(a[start + i++]);
    else open.added.push(b[start + j++]);
  }
  return hunks;
}

function show({ at, removed, added }: Hunk): string {
  const out = [`@ ${at}`];
  // Side by side, a long line starts near the point where it changed.
  const from = (k: number) => {
    const x = removed[k];
    const y = added[k];
    if (x === undefined || y === undefined || removed.length !== added.length || Math.max(x.length, y.length) <= MAX_LINE) return 0;
    let p = 0;
    while (p < x.length && x[p] === y[p]) p++;
    return Math.max(0, p - 80);
  };
  const part = (s: string, k: number) => `${from(k) ? '…' : ''}${s.slice(from(k), from(k) + MAX_LINE)}${s.length > from(k) + MAX_LINE ? '…' : ''}`;
  removed.forEach((s, k) => out.push(`- ${part(s, k)}`));
  added.forEach((s, k) => out.push(`+ ${part(s, k)}`));
  return out.join('\n');
}

/* -------------------------------------------------------------------------- */

const PAGE_RE = /\.html?$/i;
/** Elements whose end tag is never optional in HTML. */
const PAIRED = ['div', 'section', 'main', 'header', 'footer', 'nav', 'article', 'aside', 'ul', 'ol', 'table', 'form', 'button', 'a', 'span', 'strong', 'em', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'title', 'style', 'script'];

function checksOf(f: WorkFile, names: ReadonlySet<string> | null): ChainCheck[] {
  const out: ChainCheck[] = (f.secrets ?? []).map((s) => ({ file: f.name, code: 'secret', line: s.line, detail: s.kind }));
  if (f.text === undefined || f.cut || !PAGE_RE.test(f.name)) return out;
  const add = (code: ChainCheck['code'], detail?: string, at?: number) =>
    out.push({ file: f.name, code, ...(detail ? { detail: detail.slice(0, 120) } : {}), ...(at === undefined ? {} : { line: f.text!.slice(0, at).split('\n').length }) });
  // Same length as the original, so positions still give the right line.
  const blank = (s: string) => s.replace(/[^\n]/g, ' ');
  const html = f.text.replace(/<!--[\s\S]*?-->/g, blank).replace(/(<(script|style)\b[^>]*>)([\s\S]*?)(<\/\2\s*>)/gi, (_m, open: string, _t, body: string, close: string) => open + blank(body) + close);

  if (/<html\b/i.test(html)) {
    if (!/<title\b[^>]*>\s*[^<\s]/i.test(html)) add('title');
    if (!/<html\b[^>]*\slang\s*=/i.test(html)) add('lang');
    if (!/<meta\b[^>]*name\s*=\s*["']?viewport/i.test(html)) add('viewport');
  }
  for (const tag of PAIRED) {
    const opened = html.match(new RegExp(`<${tag}(?=[\\s>/])`, 'gi'))?.length ?? 0;
    const closed = html.match(new RegExp(`</${tag}\\s*>`, 'gi'))?.length ?? 0;
    // Drawings may close these in the tag itself.
    if (opened !== closed && !/<svg\b/i.test(html)) add('unclosed', `<${tag}>`);
  }
  const ids = new Set<string>();
  const twice = new Set<string>();
  for (const m of html.matchAll(/<[a-z][^>]*?\sid\s*=\s*["']([^"']+)["']/gi)) {
    if (ids.has(m[1]) && !twice.has(m[1])) {
      twice.add(m[1]);
      add('dup_id', m[1], m.index);
    }
    ids.add(m[1]);
  }
  for (const m of html.matchAll(/<img\b[^>]*>/gi)) if (!/\salt\s*(=|\s|>|\/)/i.test(m[0])) add('img_alt', attr(m[0], 'src'), m.index);
  for (const m of html.matchAll(/<(?:a|link|img|script|source|video|audio|iframe)\b[^>]*>/gi)) {
    const ref = attr(m[0], 'href') ?? attr(m[0], 'src');
    if (!ref || /^([a-z][\w+.-]*:|\/|\\)|[{}$]/i.test(ref)) continue;
    const [target, anchor] = ref.split('#');
    const file = target.split('?')[0];
    if (file) {
      const full = resolve(f.name, file);
      if (names && full !== undefined && !names.has(full) && !names.has(`${full.replace(/\/$/, '')}/index.html`)) add('broken_link', ref, m.index);
    } else if (anchor && anchor !== 'top' && !ids.has(decode(anchor)) && !new RegExp(`\\sname\\s*=\\s*["']${anchor.replace(/[^\w-]/g, '\\$&')}["']`, 'i').test(html)) add('broken_anchor', ref, m.index);
  }
  return out;
}

const attr = (tag: string, name: string): string | undefined => new RegExp(`\\s${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)'|([^\\s>]+))`, 'i').exec(tag)?.slice(1).find((x) => x !== undefined);

const decode = (s: string) => {
  try {
    return decodeURIComponent(s);
  } catch {
    return s;
  }
};

/** Undefined when it leaves the folder. */
function resolve(from: string, ref: string): string | undefined {
  const parts = from.split('/').slice(0, -1);
  for (const p of decode(ref).split('/')) {
    if (p === '..') {
      if (!parts.length) return undefined;
      parts.pop();
    } else if (p && p !== '.') parts.push(p);
  }
  return parts.join('/');
}
