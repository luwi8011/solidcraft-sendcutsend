#!/usr/bin/env node
// Checks every rule of packs/sendcutsend.sheet-rules.json in a headless SolidCraft: the rule is
// created with its values, a 2 in x 1 in L contour flange is bent with it, and the flat length
// must equal the legs' outside lengths less the 90° bend deduction from its K-factor and radius.
// Needs solidcraft-cli: $SOLIDCRAFT_CLI, on PATH, or downloaded once by `uvx solidcraft --version`.
import { readFile, readdir } from 'node:fs/promises';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { homedir } from 'node:os';
import { bendDeduction90 } from './pack.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const pack = JSON.parse(await readFile(join(root, 'packs', 'sendcutsend.sheet-rules.json'), 'utf8'));

async function findCli() {
  if (process.env.SOLIDCRAFT_CLI) return process.env.SOLIDCRAFT_CLI;
  try { execFileSync('solidcraft-cli', ['--version'], { stdio: 'ignore' }); return 'solidcraft-cli'; } catch {}
  const cache = join(process.env.XDG_CACHE_HOME ?? join(homedir(), '.cache'), 'solidcraft', 'cli');
  const versions = await readdir(cache).catch(() => []);
  const latest = versions.sort((a, b) => a.localeCompare(b, undefined, { numeric: true })).pop();
  if (latest) return join(cache, latest, 'solidcraft-cli');
  throw new Error('solidcraft-cli not found: set SOLIDCRAFT_CLI or run `uvx solidcraft --version` once');
}

const cli = await findCli();
const IN = 25.4;
const LEG_X = 2 * IN, LEG_Y = 1 * IN, WIDTH = 40; // mm
const inches = (expr) => Number(expr.replace(/\s*in$/, ''));
let failed = 0;

for (const rule of pack.rules) {
  const { name, thickness, k_factor, bend_radius, relief_depth } = rule;
  const script = {
    commands: [
      { command: 'sheet.manage_rules', params: { name, thickness, k_factor, bend_radius, ...(relief_depth && { relief_depth }), active: true } },
      { command: 'sketch.create', params: { plane: 'XY', name: 'Profile' } },
      { command: 'sketch.line', params: { points: [[0, 0], [LEG_X, 0], [LEG_X, LEG_Y]], ids: ['l1', 'l2'] } },
      { command: 'sketch.finish', params: {} },
      { command: 'sheet.flange', params: { type: 'contour', sketch: 'Profile', curves: ['l1', 'l2'], distance: WIDTH, body_name: 'Probe' } },
      { command: 'sheet.rules', params: {} },
      { command: 'sheet.flat_pattern', params: { summary: true } },
    ],
  };
  let results;
  try {
    results = JSON.parse(execFileSync(cli, ['run', '-', '--results', '--quiet'], { input: JSON.stringify(script), encoding: 'utf8', maxBuffer: 1 << 26 }));
  } catch (e) {
    failed++;
    console.log(`FAIL ${name}: solidcraft-cli run failed: ${(e.stderr || e.message).toString().trim().split('\n').pop()}`);
    continue;
  }
  const values = results[5].rules.find((r) => r.rule.name === name)?.values;
  const flat = results[6];
  const t = inches(thickness), r = inches(bend_radius), k = Number(k_factor);
  // The contour is the inside of the bend, so each leg's outside length is the leg plus the thickness.
  const want = LEG_X + LEG_Y + 2 * t * IN - bendDeduction90(t, r, k) * IN;
  const got = flat.flat_size_mm[0];
  const issues = [];
  const near = (a, b, tol) => Math.abs(a - b) <= tol;
  if (!values) issues.push('rule missing from sheet.rules');
  else {
    if (!near(values.thickness, t * IN, 1e-9)) issues.push(`thickness ${values.thickness} mm`);
    if (!near(values.k_factor, k, 1e-12)) issues.push(`K-factor ${values.k_factor}`);
    if (!near(values.bend_radius, r * IN, 1e-9)) issues.push(`bend radius ${values.bend_radius} mm`);
  }
  if (flat.rule !== name) issues.push(`flat pattern used rule ${flat.rule}`);
  if (!near(got, want, 1e-3)) issues.push(`flat length ${got.toFixed(4)} mm, expected ${want.toFixed(4)} mm`);
  if (!near(flat.flat_size_mm[1], WIDTH, 1e-6)) issues.push(`flat width ${flat.flat_size_mm[1]} mm`);
  if (issues.length) { failed++; console.log(`FAIL ${name}: ${issues.join('; ')}`); }
}

console.log(`${pack.rules.length - failed}/${pack.rules.length} rules check out in ${cli}`);
process.exit(failed ? 1 : 0);
