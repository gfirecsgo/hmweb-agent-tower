import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { completeEnv, hermesHome, hiredProfiles, officeEnv, prepare, readEnv } from '../scripts/pc.mjs';

let home: string;
const env = (p: string) => path.join(home, 'profiles', p, '.env');

beforeEach(() => {
  home = fs.mkdtempSync(path.join(os.tmpdir(), 'hermes-pc-'));
  for (const p of ['ceo', 'qa']) {
    fs.mkdirSync(path.join(home, 'profiles', p), { recursive: true });
    fs.writeFileSync(path.join(home, 'profiles', p, 'config.yaml'), '');
  }
  fs.writeFileSync(path.join(home, '.env'), 'API_SERVER_KEY=principal\r\n');
  fs.writeFileSync(env('ceo'), 'OPENROUTER_API_KEY=x\r\nAPI_SERVER_KEY=principal');
});
afterEach(() => fs.rmSync(home, { recursive: true, force: true }));

describe('pc.mjs', () => {
  it('finds the Hermes folder on Windows and through HERMES_HOME', () => {
    expect(hermesHome({ LOCALAPPDATA: 'L' }, 'win32')).toBe(path.join('L', 'hermes'));
    expect(hermesHome({ HERMES_HOME: home }, 'win32')).toBe(home);
  });

  it('lists only employees whose profile exists', () => {
    expect(hiredProfiles(home)).toEqual(['ceo']);
  });

  it('gives each profile its own key and one shared webhook secret, keeping the rest', () => {
    expect(prepare(home, ['ceo', 'qa'])[0].added).toEqual(['API_SERVER_KEY', 'ESCRITORIO_WEBHOOK_SECRET']);
    const ceo = fs.readFileSync(env('ceo'), 'utf8');
    const qa = fs.readFileSync(env('qa'), 'utf8');
    expect(readEnv(ceo, 'OPENROUTER_API_KEY')).toBe('x');
    expect(readEnv(ceo, 'API_SERVER_KEY')).toMatch(/^[a-f0-9]{64}$/);
    expect(readEnv(ceo, 'API_SERVER_KEY')).not.toBe(readEnv(qa, 'API_SERVER_KEY'));
    expect(readEnv(ceo, 'ESCRITORIO_WEBHOOK_SECRET')).toBe(readEnv(qa, 'ESCRITORIO_WEBHOOK_SECRET'));
    expect(officeEnv(home, ['ceo', 'qa'])).toEqual({
      HERMES_API_KEY_CEO: readEnv(ceo, 'API_SERVER_KEY'),
      HERMES_API_KEY_QA: readEnv(qa, 'API_SERVER_KEY'),
      ESCRITORIO_WEBHOOK_SECRET: readEnv(ceo, 'ESCRITORIO_WEBHOOK_SECRET'),
      ESCRITORIO_OPENROUTER_KEY: 'x',
    });
    expect(prepare(home, ['ceo', 'qa']).every((r: { added: string[] }) => r.added.length === 0)).toBe(true);
    expect(fs.readFileSync(env('ceo'), 'utf8')).toBe(ceo);
  });

  it('tells the office where Development may write, only when Hermes has one folder', () => {
    fs.appendFileSync(path.join(home, '.env'), '\nHERMES_WRITE_SAFE_ROOT=/projetos/site-teste\n');
    expect(officeEnv(home, []).HMWEB_PASTA_PROJETO).toBe('/projetos/site-teste');
    fs.appendFileSync(path.join(home, '.env'), `\nHERMES_WRITE_SAFE_ROOT=/a${path.delimiter}/b\n`);
    expect(officeEnv(home, []).HMWEB_PASTA_PROJETO).toBeUndefined();
  });

  it('refuses to run without the main key', () => {
    fs.writeFileSync(path.join(home, '.env'), '');
    expect(() => prepare(home, ['ceo'])).toThrow('API_SERVER_KEY');
  });

  it('reads quoted values and a file saved with BOM', () => {
    expect(readEnv('\uFEFFA="b c"', 'A')).toBe('b c');
    expect(completeEnv('API_SERVER_KEY=k\nESCRITORIO_WEBHOOK_SECRET=s\n', { secret: 'z', newKey: 'n' }).added).toEqual([]);
  });
});
