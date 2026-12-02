#!/usr/bin/env node
// Builds packs/sendcutsend.sheet-rules.json from data/sendcutsend-specs.json.
//   node scripts/make-pack.mjs           rebuild from the saved specs
//   node scripts/make-pack.mjs --fetch   download the current specs first (npm run update)
// Writes packs/CHANGES.md with the rules that changed since the last pack: SolidCraft's import
// leaves out a rule whose name you already have, so delete those personal rules before re-importing.
import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { dirname, join, relative } from 'node:path';
import { SPECS_URL, toPack, validatePack, diffPacks } from './pack.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const specsPath = join(root, 'data', 'sendcutsend-specs.json');
const packPath = join(root, 'packs', 'sendcutsend.sheet-rules.json');
const changesPath = join(root, 'packs', 'CHANGES.md');
const rel = (p) => relative(process.cwd(), p);

if (process.argv.includes('--fetch')) {
  const res = await fetch(SPECS_URL);
  if (!res.ok) throw new Error(`${SPECS_URL}: HTTP ${res.status}`);
  const body = await res.text();
  JSON.parse(body); // refuse to save anything that isn't JSON
  await mkdir(dirname(specsPath), { recursive: true });
  await writeFile(specsPath, body);
  console.log(`downloaded ${SPECS_URL} -> ${rel(specsPath)}`);
}

const specs = JSON.parse(await readFile(specsPath, 'utf8'));
const { pack, warnings, skipped } = toPack(specs);
const problems = validatePack(pack);
if (problems.length) {
  console.error(`SolidCraft would refuse this pack:\n  ${problems.join('\n  ')}`);
  process.exit(1);
}

const previous = await readFile(packPath, 'utf8').then(JSON.parse, () => null);
const changes = diffPacks(previous, pack);
await mkdir(dirname(packPath), { recursive: true });
await writeFile(packPath, JSON.stringify(pack, null, 2) + '\n');
if (previous && changes.length) {
  const md = [
    `# Rule changes for ${pack.name}`,
    '',
    `From "${previous.name}". Delete these personal rules in SolidCraft before importing the new pack, or the import keeps the old ones.`,
    '',
    ...changes.map((c) => `- ${c}`),
    '',
  ].join('\n');
  await writeFile(changesPath, md);
}

console.log(`${rel(packPath)}: ${pack.rules.length} rules, ${pack.sources.length} sources (specs generated ${specs._meta.generated_at})`);
if (previous) console.log(changes.length ? `${changes.length} changes since the last pack, listed in ${rel(changesPath)}:\n  ${changes.join('\n  ')}` : 'no rule changes since the last pack');
for (const s of skipped) console.log(`skipped ${s}`);
if (warnings.length) console.log(`bend deductions that disagree with SendCutSend's published ones (pack keeps their K-factor and radius):\n  ${warnings.join('\n  ')}`);
