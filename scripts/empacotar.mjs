// HMWEB: junta em dist-pc/ só o necessário para abrir o escritório já construído, sem npm no PC.
// Uso: npm run build && node scripts/empacotar.mjs
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const OUT = path.join(ROOT, 'dist-pc', 'escritorio');
const ITEMS = ['dist', 'dist-server', 'config', 'package.json', 'LICENSE', 'ATTRIBUTIONS.md', 'README.md', 'README.pt-BR.md', 'TRADEMARKS.md',
  'scripts/pc.mjs', 'scripts/start.mjs', 'scripts/lib', 'hermes/hmweb-guarda', 'node_modules/ws'];

for (const item of ITEMS) {
  if (!fs.existsSync(path.join(ROOT, item))) {
    console.error(`Falta ${item}. Rode "npm ci" e "npm run build" antes.`);
    process.exit(1);
  }
}
fs.rmSync(path.dirname(OUT), { recursive: true, force: true });
for (const item of ITEMS) fs.cpSync(path.join(ROOT, item), path.join(OUT, item), { recursive: true });
console.log(`Pacote em ${path.relative(ROOT, OUT)}`);
