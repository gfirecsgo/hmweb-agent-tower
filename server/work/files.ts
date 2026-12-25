/**
 * HMWEB: what Development really wrote, for Review to read. Review has no access to files: the
 * office reads the one folder where Development may write and puts the text in the request.
 */
import fs from 'node:fs/promises';
import path from 'node:path';
import type { ChainFile } from '../../shared/building.ts';
import { redact, secretsIn, type SecretKind } from './redact.ts';

/** `text` is absent when the file is not text. */
export interface WorkFile extends ChainFile {
  text?: string;
  /** Credentials the office hid in `text`. */
  secrets?: { kind: SecretKind; line: number }[];
}
/** Files changed since `since`, or null when the folder cannot be read. */
export type FileReader = (since: number) => Promise<WorkFile[] | null>;

const TEXT = new Set(['.html', '.htm', '.css', '.js', '.mjs', '.ts', '.tsx', '.jsx', '.json', '.md', '.txt', '.svg', '.xml', '.webmanifest']);
/** Files whose text is read. The others come with name and size only. */
const MAX_READ = 200;
const MAX_ENTRIES = 2000;
const MAX_DEPTH = 5;
const MAX_BYTES = 2_000_000;
const MAX_CHARS = 1_000_000;
/** What goes to Review, all files together, so the request fits the free model. */
const REVIEW_FILES = 40;
const REVIEW_CHARS = 40_000;
/** File times can be a little behind the clock. */
const CLOCK_SLACK_MS = 100;

export function folderReader(root: string): FileReader {
  return async (since) => {
    try {
      const found: { name: string; full: string; size: number }[] = [];
      let seen = 0;
      const walk = async (dir: string, depth: number): Promise<void> => {
        for (const e of await fs.readdir(dir, { withFileTypes: true })) {
          // A partial list would call an old file new.
          if (++seen > MAX_ENTRIES) throw new Error('too many files');
          // Hidden files (.env, .git) stay out. Links are neither file nor directory here, so they do too.
          if (e.name.startsWith('.') || e.name === 'node_modules') continue;
          const full = path.join(dir, e.name);
          if (e.isDirectory()) {
            if (depth < MAX_DEPTH) await walk(full, depth + 1);
          } else if (e.isFile()) {
            const st = await fs.lstat(full);
            if (st.mtimeMs >= since - CLOCK_SLACK_MS) found.push({ name: path.relative(root, full).split(path.sep).join('/'), full, size: st.size });
          }
        }
      };
      await walk(root, 0);
      found.sort((a, b) => (a.name < b.name ? -1 : 1));
      let left = MAX_CHARS;
      const out: WorkFile[] = [];
      for (const [i, { name, full, size }] of found.entries()) {
        if (i >= MAX_READ || !TEXT.has(path.extname(name).toLowerCase())) {
          out.push({ name, size });
          continue;
        }
        const raw = size > MAX_BYTES ? '' : await fs.readFile(full, 'utf8');
        const secrets = secretsIn(raw);
        const all = redact(raw);
        const text = all.slice(0, left);
        left -= text.length;
        out.push({ name, size, text, ...(secrets.length ? { secrets } : {}), ...(text.length < all.length || size > MAX_BYTES ? { cut: true } : {}) });
      }
      return out;
    } catch {
      return null;
    }
  };
}

/** The part of the files that Review receives. */
export function forReview(files: readonly WorkFile[]): WorkFile[] {
  let left = REVIEW_CHARS;
  return files.slice(0, REVIEW_FILES).map((f) => {
    if (f.text === undefined) return f;
    const text = f.text.slice(0, left);
    left -= text.length;
    return text.length < f.text.length ? { ...f, text, cut: true } : f;
  });
}
