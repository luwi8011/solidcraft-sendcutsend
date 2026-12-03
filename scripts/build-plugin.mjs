#!/usr/bin/env node
// Builds the SolidCraft plugin: manifest from the bundled data, the Rust crate to a WebAssembly
// component, `solidcraft-cli plugin check` + `plugin test`, then dist/sendcutsend-<version>.zip.
// Needs: Rust with the wasm32-unknown-unknown target, wasm-tools, solidcraft-cli (see README).
// Run `npm run build` (or `update`) first so the plugin's data is current.
import { readFile, writeFile, mkdir, mkdtemp, cp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { execFileSync, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { crc32 } from 'node:zlib';
import { toManifest, PLUGIN_VERSION } from './plugin-manifest.mjs';
import { findCli } from './solidcraft-cli.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const src = join(root, 'plugin', 'sendcutsend-src');
const pkg = join(root, 'plugin', 'sendcutsend');
const run = (cmd, args, opts = {}) => execFileSync(cmd, args, { stdio: 'inherit', ...opts });

const pluginData = JSON.parse(await readFile(join(src, 'data', 'materials.json'), 'utf8'));
// Compact: SolidCraft caps plugin.json at 64 KiB as written, and indentation alone took half of it.
const manifest = JSON.stringify(toManifest(pluginData)) + '\n';
await mkdir(pkg, { recursive: true });
await writeFile(join(pkg, 'plugin.json'), manifest);

run('cargo', ['build', '--release', '--target', 'wasm32-unknown-unknown', '--quiet'], { cwd: src });
run('wasm-tools', ['component', 'new', join(src, 'target/wasm32-unknown-unknown/release/sendcutsend_src.wasm'), '-o', join(pkg, 'sendcutsend.wasm')]);

const cli = await findCli();
run(cli, ['plugin', 'check', pkg]);
run(cli, ['plugin', 'test', pkg, '--require-cases']);

// The workspace's on-enter hook (`refresh`) gets at most 1,000,000 fuel. Its worst case is the
// longest list, "All": run `filter` with it (refresh's work plus saving the choice) under that cap.
const hookFuel = 1_000_000;
const scratch = await mkdtemp(join(tmpdir(), 'scs-hook-'));
try {
  const limited = JSON.parse(manifest);
  limited.runtime.limits.fuel = hookFuel;
  await writeFile(join(scratch, 'plugin.json'), JSON.stringify(limited));
  await cp(join(pkg, 'sendcutsend.wasm'), join(scratch, 'sendcutsend.wasm'));
  await mkdir(join(scratch, 'tests'));
  await writeFile(join(scratch, 'tests', 'hook-all.json'), JSON.stringify({ entry: 'filter', params: { value: 'All' }, expect: { reply: { result: { filter: 'All' } } } }));
  // Entries without a case also run here, with defaults, and some of those fail; only hook-all counts.
  const { stdout, stderr } = spawnSync(cli, ['plugin', 'test', scratch], { encoding: 'utf8' });
  if (!/^pass\s+hook-all/m.test(stdout)) throw new Error(`${stdout}${stderr}`.split('\n').filter((l) => l.includes('hook-all')).join('\n') || stderr);
  console.log(`on-enter hook: listing all ${pluginData.materials.length} materials fits in ${hookFuel.toLocaleString('en-US')} fuel`);
} catch (e) {
  console.error(`The workspace's on-enter hook would run out of fuel listing all materials (cap ${hookFuel}); make show() cheaper.\n${e.message}`);
  process.exitCode = 1;
} finally {
  await rm(scratch, { recursive: true, force: true });
}
if (process.exitCode) process.exit();

// The installable package: plugin.json and the component, without tests (a stored zip).
const files = [['plugin.json', Buffer.from(manifest)], ['sendcutsend.wasm', await readFile(join(pkg, 'sendcutsend.wasm'))]];
const zipPath = join(root, 'dist', `sendcutsend-${PLUGIN_VERSION}.zip`);
await mkdir(dirname(zipPath), { recursive: true });
await writeFile(zipPath, storedZip(files));
console.log(`wrote ${zipPath}`);

function storedZip(entries) {
  const locals = [], centrals = [];
  let offset = 0;
  for (const [name, data] of entries) {
    const n = Buffer.from(name), crc = crc32(data);
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0); local.writeUInt16LE(20, 4); local.writeUInt32LE(crc, 14);
    local.writeUInt32LE(data.length, 18); local.writeUInt32LE(data.length, 22); local.writeUInt16LE(n.length, 26);
    const central = Buffer.alloc(46);
    central.writeUInt32LE(0x02014b50, 0); central.writeUInt16LE(20, 4); central.writeUInt16LE(20, 6); central.writeUInt32LE(crc, 16);
    central.writeUInt32LE(data.length, 20); central.writeUInt32LE(data.length, 24); central.writeUInt16LE(n.length, 28);
    central.writeUInt32LE(offset, 42);
    locals.push(local, n, data);
    centrals.push(central, n);
    offset += 30 + n.length + data.length;
  }
  const dir = Buffer.concat(centrals);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(entries.length, 8); end.writeUInt16LE(entries.length, 10);
  end.writeUInt32LE(dir.length, 12); end.writeUInt32LE(offset, 16);
  return Buffer.concat([...locals, dir, end]);
}
