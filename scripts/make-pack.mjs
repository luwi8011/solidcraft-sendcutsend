#!/usr/bin/env node
// Builds packs/sendcutsend.sheet-rules.json and the plugin's material table
// (plugin/sendcutsend-src/data/materials.json) from data/sendcutsend-specs.json and
// data/sendcutsend-catalog.json.
//   node scripts/make-pack.mjs           rebuild from the saved files
//   node scripts/make-pack.mjs --fetch   download SendCutSend's current files first (npm run update)
// Writes packs/CHANGES.md with the rules that changed since the last pack: SolidCraft's import
// leaves out a rule whose name you already have, so delete those personal rules before re-importing.
import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { dirname, join, relative } from 'node:path';
import { SPECS_URL, toPack, validatePack, diffPacks } from './pack.mjs';
import { CATALOG_URL, toPluginData, toPanelTable } from './plugin-data.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const specsPath = join(root, 'data', 'sendcutsend-specs.json');
const catalogPath = join(root, 'data', 'sendcutsend-catalog.json');
const packPath = join(root, 'packs', 'sendcutsend.sheet-rules.json');
const changesPath = join(root, 'packs', 'CHANGES.md');
const pluginDataPath = join(root, 'plugin', 'sendcutsend-src', 'data', 'materials.json');
const panelTablePath = join(root, 'plugin', 'sendcutsend-src', 'data', 'table.rs');
const rel = (p) => relative(process.cwd(), p);

if (process.argv.includes('--fetch')) {
  for (const [url, path] of [[SPECS_URL, specsPath], [CATALOG_URL, catalogPath]]) {
    const res = await fetch(url);
    if (!res.ok) throw new Error(`${url}: HTTP ${res.status}`);
    const body = await res.text();
    JSON.parse(body); // refuse to save anything that isn't JSON
    await mkdir(dirname(path), { recursive: true });
    await writeFile(path, body);
    console.log(`downloaded ${url} -> ${rel(path)}`);
  }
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

const catalog = JSON.parse(await readFile(catalogPath, 'utf8'));
const pluginData = toPluginData(specs, catalog);
await mkdir(dirname(pluginDataPath), { recursive: true });
await writeFile(pluginDataPath, JSON.stringify(pluginData) + '\n');
await writeFile(panelTablePath, toPanelTable(pluginData));

console.log(`${rel(packPath)}: ${pack.rules.length} rules, ${pack.sources.length} sources (specs generated ${specs._meta.generated_at})`);
console.log(`${rel(pluginDataPath)}: ${pluginData.materials.length} sheet materials, ${pluginData.materials.filter((m) => m.bend).length} bendable`);
if (previous) console.log(changes.length ? `${changes.length} changes since the last pack, listed in ${rel(changesPath)}:\n  ${changes.join('\n  ')}` : 'no rule changes since the last pack');
for (const s of skipped) console.log(`skipped ${s}`);
if (warnings.length) console.log(`bend deductions that disagree with SendCutSend's published ones (pack keeps their K-factor and radius):\n  ${warnings.join('\n  ')}`);
