/**
 * HMWEB: approval of file writes. The Hermes plugin `hmweb-guarda` (hermes/hmweb-guarda) stops every write and
 * describes it as JSON after MARK. One "yes" covers the task in progress, inside that one folder.
 */
import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import type { ChatDenyOnly, ChatFileAsk, ChatPage } from '../../shared/chat.ts';
import { visible } from '../../shared/chat.ts';

const MARK = 'HMWEB-GRAVACAO ';
/** How Hermes names a tool call stopped by a plugin. A shell command can never start like this one. */
const PLUGIN_COMMAND = /^<(?:write_file|patch)> \(plugin approval rule\)$/;
const MAX_CHARS = 1_000_000;
const MAX_PAGE_BYTES = 500_000;
const MAX_ENTRIES = 2000;
const PAGE_RE = /\.html?$/i;
const ACTIONS = { novo: 'new', substitui: 'replace', corrige: 'edit' } as const;
/** What Hermes leaves in place of something that looks like a key. */
const REDACTED = /\*{3}|«redacted|\[REDACTED/;

const text = (v: unknown) => (typeof v === 'string' ? v : undefined);
const count = (v: unknown) => (typeof v === 'number' && Number.isSafeInteger(v) && v >= 0 ? v : undefined);
/** Paths come from the machine where Hermes runs, so both separators count. */
const baseName = (p: string) => p.split(/[\\/]/).filter(Boolean).at(-1) ?? p;

/** Null when this is not a file write of the plugin: the ordinary approval card is used. */
export function parseFileAsk(command: unknown, description: unknown): { file?: ChatFileAsk; denyOnly?: ChatDenyOnly } | null {
  if (typeof command !== 'string' || !PLUGIN_COMMAND.test(command.trim())) return null;
  if (typeof description !== 'string' || !description.startsWith(MARK)) return null;
  if (description.length > MAX_CHARS) return { denyOnly: 'too_long' };
  let raw: Record<string, unknown>;
  try {
    raw = JSON.parse(description.slice(MARK.length)) as Record<string, unknown>;
  } catch {
    return { denyOnly: 'unreadable' };
  }
  const file = text(raw.arquivo);
  const root = text(raw.pasta);
  const action = ACTIONS[raw.acao as keyof typeof ACTIONS];
  const content = text(raw.conteudo);
  const from = text(raw.de);
  const to = text(raw.para);
  if (!file || !root || !action || raw.vale !== 'tarefa' || (action === 'edit' ? from === undefined || to === undefined : content === undefined)) return { denyOnly: 'unreadable' };
  const lines = Array.isArray(raw.linhas) ? raw.linhas.map(count) : [];
  const [added, removed] = lines;
  return {
    file: {
      path: visible(file),
      name: visible(baseName(file)),
      root: visible(root),
      rootName: visible(baseName(root)),
      action,
      page: PAGE_RE.test(file),
      before: count(raw.antes),
      size: content === undefined ? undefined : Buffer.byteLength(content),
      lines: added === undefined || removed === undefined ? undefined : { added, removed },
      content,
      from,
      to,
      all: raw.todas === true,
      // Hermes hides what looks like a key, so what is shown may not be what will be written.
      hidden: content === undefined ? REDACTED.test(`${from}${to}`) : crypto.createHash('sha256').update(content).digest('hex') !== raw.sha256,
    },
  };
}

/**
 * The page as it is on disk after the task: the newest HTML file written in the approved folder since `since`.
 * Links are never followed out of the folder. Undefined when there is none or it cannot be read.
 */
export async function readPage(root: string, since: number): Promise<ChatPage | undefined> {
  try {
    if (!path.isAbsolute(root)) return undefined;
    const base = await fs.realpath(root);
    const names = (await fs.readdir(base, { recursive: true, withFileTypes: true })).slice(0, MAX_ENTRIES);
    let best: { file: string; at: number } | undefined;
    for (const d of names) {
      if (!d.isFile() || !PAGE_RE.test(d.name)) continue;
      const file = path.join(d.parentPath, d.name);
      const { mtimeMs, size } = await fs.stat(file);
      if (mtimeMs < since || size > MAX_PAGE_BYTES) continue;
      const home = path.join(base, 'index.html') === file;
      if (!best || home || (mtimeMs > best.at && best.at !== Infinity)) best = { file, at: home ? Infinity : mtimeMs };
    }
    if (!best) return undefined;
    const html = await readInside(base, best.file);
    if (html === undefined) return undefined;
    return { name: visible(path.relative(base, best.file)), content: await withStyles(html, base, path.dirname(best.file)) };
  } catch {
    return undefined;
  }
}

async function readInside(base: string, file: string): Promise<string | undefined> {
  try {
    const real = await fs.realpath(file);
    if (!real.startsWith(base + path.sep)) return undefined;
    if ((await fs.stat(real)).size > MAX_PAGE_BYTES) return undefined;
    return await fs.readFile(real, 'utf8');
  } catch {
    return undefined;
  }
}

/** The preview has no address and cannot load files, so the style sheets of the project go inside it. */
async function withStyles(html: string, base: string, dir: string): Promise<string> {
  const parts: string[] = [];
  let at = 0;
  for (const m of html.matchAll(/<link\b[^>]*>/gi)) {
    if (!/\brel\s*=\s*["']?stylesheet\b/i.test(m[0])) continue;
    const href = /\bhref\s*=\s*["']?([^"'\s>?#]+)/i.exec(m[0])?.[1];
    if (!href || /^([a-z][\w+.-]*:|[\\/])/i.test(href)) continue;
    const css = await readInside(base, path.join(dir, href));
    if (css === undefined) continue;
    parts.push(html.slice(at, m.index), `<style>${css.replace(/<\/(style)/gi, '<\\/$1')}</style>`);
    at = m.index + m[0].length;
  }
  return parts.join('') + html.slice(at);
}
