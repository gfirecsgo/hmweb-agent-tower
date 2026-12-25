#!/usr/bin/env node
// HMWEB: liga o escritório ao Hermes instalado no próprio PC.
//
//   node scripts/pc.mjs preparar   cria, no .env de cada perfil, uma chave e o segredo dos avisos (só o que faltar)
//   node scripts/pc.mjs abrir      lê esses valores do Hermes, inicia o escritório e abre o navegador
//
// Nenhum valor secreto é mostrado na tela nem copiado para fora da pasta do Hermes.
import { spawn } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SECRET = 'ESCRITORIO_WEBHOOK_SECRET';
const API_KEY = 'API_SERVER_KEY';
const OPENROUTER = 'ESCRITORIO_OPENROUTER_KEY';

export function hermesHome(env = process.env, platform = process.platform) {
  if (env.HERMES_HOME?.trim()) return path.resolve(env.HERMES_HOME.trim());
  if (platform === 'win32') return path.join(env.LOCALAPPDATA || path.join(os.homedir(), 'AppData', 'Local'), 'hermes');
  return path.join(os.homedir(), '.hermes');
}

/** Value of `name` in a .env text ('' when absent). The last definition wins, as in dotenv. */
export function readEnv(text, name) {
  let value = '';
  for (const line of text.replace(/^\uFEFF/, '').split(/\r?\n/)) {
    const m = /^\s*(?:export\s+)?([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*?)\s*$/.exec(line);
    if (m && m[1] === name) value = m[2].replace(/^(['"])(.*)\1$/, '$2');
  }
  return value;
}

/** Adds the missing secrets to a profile's .env text. Never changes an existing value, except a key shared with the main profile. */
export function completeEnv(text, { mainKey = '', secret, newKey }) {
  const add = [];
  const key = readEnv(text, API_KEY);
  if (!key || key === mainKey) add.push(`${API_KEY}=${newKey}`);
  if (!readEnv(text, SECRET)) add.push(`${SECRET}=${secret}`);
  if (!add.length) return { text, added: [] };
  const base = text && !/\n$/.test(text) ? `${text}\n` : text;
  return { text: `${base}${add.join('\n')}\n`, added: add.map((l) => l.slice(0, l.indexOf('='))) };
}

const random = () => crypto.randomBytes(32).toString('hex');
const readText = (file) => (fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : '');

/** Employees whose Hermes profile exists on this machine. */
export function hiredProfiles(home, employeesFile = path.join(ROOT, 'config', 'funcionarios.json')) {
  const list = JSON.parse(fs.readFileSync(employeesFile, 'utf8')).funcionarios;
  return list.map((f) => f.perfil).filter((p) => fs.existsSync(path.join(home, 'profiles', p, 'config.yaml')));
}

export function prepare(home, profiles) {
  const mainKey = readEnv(readText(path.join(home, '.env')), API_KEY);
  if (!mainKey) throw new Error(`Falta ${API_KEY} em ${path.join(home, '.env')}.`);
  const files = profiles.map((p) => ({ profile: p, file: path.join(home, 'profiles', p, '.env') }));
  const secret = files.map((f) => readEnv(readText(f.file), SECRET)).find(Boolean) || random();
  return files.map(({ profile, file }) => {
    const before = readText(file);
    const { text, added } = completeEnv(before, { mainKey, secret, newKey: random() });
    if (added.length) {
      if (before && !fs.existsSync(`${file}.antes-do-escritorio`)) fs.copyFileSync(file, `${file}.antes-do-escritorio`);
      fs.writeFileSync(file, text, { mode: 0o600 });
    }
    return { profile, added };
  });
}

/** Environment for the office service, read from the profiles' .env files. */
export function officeEnv(home, profiles) {
  const out = {};
  // The only folder where Hermes lets Development write. The office reads it to show the files to Review.
  const folder = readEnv(readText(path.join(home, '.env')), 'HERMES_WRITE_SAFE_ROOT');
  if (folder && !folder.includes(path.delimiter)) out.HMWEB_PASTA_PROJETO = folder;
  for (const p of profiles) {
    const text = readText(path.join(home, 'profiles', p, '.env'));
    const key = readEnv(text, API_KEY);
    const secret = readEnv(text, SECRET);
    if (key) out[`HERMES_API_KEY_${p.toUpperCase().replace(/-/g, '_')}`] = key;
    // Only to read how many free calls are left today. It goes to OpenRouter and nowhere else.
    out[OPENROUTER] ||= readEnv(text, 'OPENROUTER_API_KEY');
    if (secret) {
      if (out[SECRET] && out[SECRET] !== secret) throw new Error(`Os perfis têm valores diferentes de ${SECRET}.`);
      out[SECRET] = secret;
    }
  }
  out[OPENROUTER] ||= readEnv(readText(path.join(home, '.env')), 'OPENROUTER_API_KEY');
  if (!out[OPENROUTER]) delete out[OPENROUTER];
  return out;
}

async function hermesUp() {
  try {
    return (await fetch('http://127.0.0.1:8642/health', { signal: AbortSignal.timeout(1500) })).ok;
  } catch {
    return false;
  }
}

async function open(home, profiles) {
  const env = officeEnv(home, profiles);
  if (!env[SECRET]) throw new Error('Rode antes: node scripts/pc.mjs preparar');
  process.stdout.write('\n  Esperando o Hermes responder em 127.0.0.1:8642');
  const until = Date.now() + 120_000;
  let up = await hermesUp();
  while (!up && Date.now() < until) {
    process.stdout.write('.');
    await new Promise((r) => setTimeout(r, 2000));
    up = await hermesUp();
  }
  console.log(up ? ' pronto.' : '\n  O Hermes não respondeu. O escritório vai abrir, mas a conversa não funciona até ele iniciar.');
  // Through the environment, never on the command line, where other programs could read it.
  const child = spawn(process.execPath, [path.join(ROOT, 'scripts', 'start.mjs')], {
    cwd: ROOT,
    stdio: 'inherit',
    env: { ...process.env, ...env },
  });
  process.on('SIGINT', () => {}); // Ctrl+C reaches the office too; wait for it to close.
  child.on('exit', (code) => process.exit(code ?? 0));
}

async function main() {
  const command = process.argv[2];
  if (command !== 'preparar' && command !== 'abrir') throw new Error('Use: node scripts/pc.mjs preparar | abrir');
  const home = hermesHome();
  if (!fs.existsSync(home)) throw new Error(`Não achei o Hermes em ${home}.`);
  const profiles = hiredProfiles(home);
  if (!profiles.length) throw new Error('Nenhum funcionário do escritório existe como perfil no Hermes.');
  if (command === 'abrir') return open(home, profiles);
  for (const { profile, added } of prepare(home, profiles)) {
    console.log(`${profile}: ${added.length ? `criado ${added.join(' e ')}` : 'já estava pronto'}`);
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  main().catch((err) => {
    console.error(`\n  ${err?.message ?? err}\n`);
    process.exit(1);
  });
}
