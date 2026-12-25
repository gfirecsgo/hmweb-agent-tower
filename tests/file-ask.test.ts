import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { parseFileAsk, readPage } from '../server/chat/file-ask.ts';
import { formatBytes, isolated, outsideHosts, runsScripts } from '../src/app/fileFacts.ts';

const CMD = '<write_file> (plugin approval rule)';
const sha = (s: string) => crypto.createHash('sha256').update(s).digest('hex');
const page = '<h1>Olá</h1>';
const base = { v: 1, arquivo: 'C:\\projetos\\site-teste\\index.html', pasta: 'C:\\projetos\\site-teste', antes: null, vale: 'tarefa', acao: 'novo', conteudo: page, sha256: sha(page) };
const say = (o: object) => `HMWEB-GRAVACAO ${JSON.stringify(o)}`;

describe('file write approval', () => {
  it('describes a new page, an overwrite and an edit', () => {
    expect(parseFileAsk(CMD, say(base))).toMatchObject({ file: { name: 'index.html', rootName: 'site-teste', action: 'new', page: true, before: undefined, size: 13, content: page, hidden: false } });
    expect(parseFileAsk(CMD, say({ ...base, acao: 'substitui', antes: 90, linhas: [3, 1] }))).toMatchObject({ file: { action: 'replace', before: 90, lines: { added: 3, removed: 1 } } });
    const edit = { ...base, acao: 'corrige', antes: 9, de: 'a', para: 'b', conteudo: undefined, sha256: undefined };
    expect(parseFileAsk('<patch> (plugin approval rule)', say(edit))).toMatchObject({ file: { action: 'edit', from: 'a', to: 'b', size: undefined, hidden: false } });
  });

  it('only believes the plugin, never a command that looks like it', () => {
    expect(parseFileAsk('rm -rf x', say(base))).toBeNull();
    expect(parseFileAsk(`${CMD}; rm -rf x`, say(base))).toBeNull();
    expect(parseFileAsk(CMD, 'Gravar em C:\\x (3 caracteres): abc')).toBeNull();
  });

  it('can only be denied when it cannot be checked', () => {
    expect(parseFileAsk(CMD, say(base).slice(0, -5))).toEqual({ denyOnly: 'unreadable' });
    expect(parseFileAsk(CMD, say({ ...base, vale: 'sempre' }))).toEqual({ denyOnly: 'unreadable' });
    expect(parseFileAsk(CMD, say({ ...base, conteudo: undefined }))).toEqual({ denyOnly: 'unreadable' });
    expect(parseFileAsk(CMD, say({ ...base, conteudo: 'a'.repeat(1_000_001) }))).toEqual({ denyOnly: 'too_long' });
  });

  it('says when Hermes hid part of it, and shows disguised names', () => {
    expect(parseFileAsk(CMD, say({ ...base, conteudo: '<h1>***</h1>' }))?.file?.hidden).toBe(true);
    expect(parseFileAsk(CMD, say({ ...base, arquivo: '/s/a\u202elmth.exe' }))?.file?.name).toBe('a\\u{202e}lmth.exe');
  });

  it('reads the facts from the text', () => {
    expect(outsideHosts('<link href="https://fonts.googleapis.com/x"><a href="//a.b.com">x</a> xmlns="http://www.w3.org/2000/svg" // nota')).toEqual(['fonts.googleapis.com', 'a.b.com']);
    expect([runsScripts('<script>'), runsScripts('<a onclick="x()">'), runsScripts('<p>on = "sale"</p>')]).toEqual([true, true, false]);
    expect([formatBytes(900, 'pt-BR'), formatBytes(4300, 'pt-BR')]).toEqual(['900 bytes', '4,2 KB']);
    expect(isolated('<script>')).toMatch(/^<!doctype html><meta http-equiv="Content-Security-Policy" content="default-src 'none';/);
  });
});

describe('the finished page', () => {
  let dir: string;
  beforeEach(() => (dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pagina-'))));
  afterEach(() => fs.rmSync(dir, { recursive: true, force: true }));
  const write = (name: string, text: string) => {
    fs.mkdirSync(path.dirname(path.join(dir, name)), { recursive: true });
    fs.writeFileSync(path.join(dir, name), text);
  };

  it('comes from disk with its own style sheets inside', async () => {
    write('css/a.css', 'h1{color:red}</style>');
    write('index.html', '<link rel="stylesheet" href="css/a.css"><link rel=stylesheet href="https://x.com/b.css"><h1>Oi</h1>');
    write('outra.html', 'x');
    expect(await readPage(dir, Date.now() - 5000)).toEqual({ name: 'index.html', content: '<style>h1{color:red}<\\/style></style><link rel=stylesheet href="https://x.com/b.css"><h1>Oi</h1>' });
  });

  it('is not an old page, nor anything outside the folder', async () => {
    write('p/index.html', '<link rel="stylesheet" href="../../fora.css"><p>');
    expect(await readPage(path.join(dir, 'p'), Date.now() + 60_000)).toBeUndefined();
    const out = path.join(dir, 'fora.css');
    fs.writeFileSync(out, 'segredo');
    fs.symlinkSync(out, path.join(dir, 'p', 'z.html'));
    const found = await readPage(path.join(dir, 'p'), 0);
    expect(found?.name).toBe('index.html');
    expect(JSON.stringify(found)).not.toContain('segredo');
    fs.rmSync(path.join(dir, 'p', 'index.html'));
    expect(await readPage(path.join(dir, 'p'), 0)).toBeUndefined();
    expect(await readPage('relativa', 0)).toBeUndefined();
  });
});
