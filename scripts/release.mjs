#!/usr/bin/env node
// Publishes the plugin as a GitHub release: builds it, checks the zip, and runs `gh release create`.
// Usage: npm run release [-- --skip-build] [-- --dry-run]
//
// The release carries exactly one zip, named `sendcutsend.zip`. SolidCraft's "Install from GitHub" and
// its update check pick the asset named <id>.zip, and refuse a repo link when the release has several
// zips. The rule pack is a .json, so it doesn't count. The download links in the README rely on these names.
// Needs: `gh` signed in, everything committed and pushed (`ws-publish`), and the tools `build:plugin` needs.
import { readFile, copyFile, writeFile, mkdtemp, rm } from 'node:fs/promises';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { tmpdir } from 'node:os';
import { inflateRawSync } from 'node:zlib';
import { PLUGIN_VERSION } from './plugin-manifest.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const args = new Set(process.argv.slice(2));
const sh = (cmd, a, opts = {}) => execFileSync(cmd, a, { cwd: root, encoding: 'utf8', ...opts });
const fail = (msg) => { console.error(`release: ${msg}`); process.exit(1); };

const tag = `v${PLUGIN_VERSION}`;
const pkgVersion = JSON.parse(await readFile(join(root, 'package.json'), 'utf8')).version;
if (pkgVersion !== PLUGIN_VERSION) fail(`package.json version ${pkgVersion} differs from PLUGIN_VERSION ${PLUGIN_VERSION} (scripts/plugin-manifest.mjs)`);

if (!args.has('--skip-build')) execFileSync('node', [join(root, 'scripts', 'build-plugin.mjs')], { cwd: root, stdio: 'inherit' });

// The built zip's own plugin.json is what SolidCraft reads, so check that one against the tag.
const built = join(root, 'dist', `sendcutsend-${PLUGIN_VERSION}.zip`);
const entries = readZip(await readFile(built));
const manifest = JSON.parse(entries.get('plugin.json') ?? fail(`${built} has no plugin.json`));
if (manifest.id !== 'sendcutsend') fail(`zip manifest id is ${manifest.id}, expected sendcutsend`);
if (manifest.version !== PLUGIN_VERSION) fail(`zip manifest version ${manifest.version} differs from tag ${tag}`);
if (!entries.has(manifest.runtime.module)) fail(`zip has no ${manifest.runtime.module}`);

const asset = join(root, 'dist', 'sendcutsend.zip');
await copyFile(built, asset);
const pack = join(root, 'packs', 'sendcutsend.sheet-rules.json');

if (sh('git', ['status', '--porcelain']).trim()) fail('uncommitted changes: run ws-publish first');
const head = sh('git', ['rev-parse', 'HEAD']).trim();
if (!sh('git', ['branch', '-r', '--contains', head]).trim()) fail('HEAD is not pushed: run ws-publish first');

const specsDate = JSON.parse(await readFile(join(root, 'data', 'sendcutsend-specs.json'), 'utf8'))._meta.generated_at.slice(0, 10);
const notes = `SendCutSend for SolidCraft ${PLUGIN_VERSION}. Needs SolidCraft 0.53 or newer. Uses SendCutSend's specs of ${specsDate}.

**What's in it**
- \`sendcutsend.zip\`: the plugin. A SendCutSend panel in SolidCraft that applies a material's bending rule and density to a body, checks a part against SendCutSend's limits, and exports the file to upload.
- \`sendcutsend.sheet-rules.json\`: the same bending rules as a rule pack, for use without the plugin.

**Install the plugin**
1. Download \`sendcutsend.zip\`.
2. In SolidCraft open Preferences > Plugins > Install plugin... and pick the zip.
3. Pick a folder for the exports and choose Install.

Or install it from the SolidCraft Workshop (https://workshop.solidcraft.io/plugin/luwi8011/sendcutsend, Open in SolidCraft), or in SolidCraft choose Preferences > Plugins > Install from URL... and enter \`luwi8011/solidcraft-sendcutsend\`.

This is an early version. It is unsigned and tested in automated tests, not yet on many machines. Not affiliated with SendCutSend or Tangency Labs.
`;
const dir = await mkdtemp(join(tmpdir(), 'scs-release-'));
try {
  const notesFile = join(dir, 'notes.md');
  await writeFile(notesFile, notes);
  const cmd = ['release', 'create', tag, asset, pack, '--title', `SendCutSend for SolidCraft ${PLUGIN_VERSION}`, '--notes-file', notesFile, '--target', head, '--latest'];
  if (args.has('--dry-run')) console.log(`gh ${cmd.join(' ')}`);
  else console.log(sh('gh', cmd).trim());
} finally {
  await rm(dir, { recursive: true, force: true });
}

// Reads a zip's central directory into Map<name, text>. Handles stored and deflated entries.
function readZip(buf) {
  const end = buf.lastIndexOf(Buffer.from([0x50, 0x4b, 0x05, 0x06]));
  if (end < 0) fail('not a zip file');
  const count = buf.readUInt16LE(end + 10);
  let p = buf.readUInt32LE(end + 16);
  const out = new Map();
  for (let i = 0; i < count; i++) {
    const method = buf.readUInt16LE(p + 10), size = buf.readUInt32LE(p + 20);
    const nameLen = buf.readUInt16LE(p + 28), extraLen = buf.readUInt16LE(p + 30), commentLen = buf.readUInt16LE(p + 32);
    const local = buf.readUInt32LE(p + 42);
    const name = buf.toString('utf8', p + 46, p + 46 + nameLen);
    const start = local + 30 + buf.readUInt16LE(local + 26) + buf.readUInt16LE(local + 28);
    const raw = buf.subarray(start, start + size);
    out.set(name, (method === 8 ? inflateRawSync(raw) : raw).toString('utf8'));
    p += 46 + nameLen + extraLen + commentLen;
  }
  return out;
}
