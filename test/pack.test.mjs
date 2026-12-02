import { test } from 'node:test';
import assert from 'node:assert/strict';
import { toPack, validatePack, diffPacks, bendDeduction90, ruleName } from '../scripts/pack.mjs';

const material = (sku, name, thickness, gauge, bending, url = 'https://sendcutsend.com/materials/5052-aluminum/') => ({
  sku,
  name,
  general_specs: { thickness, gauge, learn_more_url: url },
  ...(bending && { bending_specs: bending }),
});
const bend = (k_factor, effective_bend_radius, bend_deduction, bend_relief_depth = '0.084') => ({ k_factor, effective_bend_radius, bend_deduction, bend_relief_depth });
const specs = (...materials) => ({ _meta: { generated_at: '2026-12-01T19:47:07Z' }, materials });

test('bend deduction matches SendCutSend 5052 .040 (K 0.45, R 0.024 in, published 0.062 in)', () => {
  assert.ok(Math.abs(bendDeduction90(0.04, 0.024, 0.45) - 0.062) < 0.0005);
});

test('only bendable materials become rules, with units on every length', () => {
  const { pack } = toPack(specs(
    material('ALU-040', '5052 H32 Aluminum', '0.040', '18', bend('0.45', '0.024', '0.062')),
    material('ABSBLACK-125', 'ABS Black', '0.125', 'N/A', null),
  ));
  assert.equal(pack.rules.length, 1);
  assert.deepEqual(pack.rules[0], {
    name: 'SCS 5052 H32 Aluminum 0.040 in (18 ga)',
    material: '5052 H32 Aluminum',
    chart: 'SendCutSend',
    thickness: '0.040 in',
    k_factor: '0.45',
    bend_radius: '0.024 in',
    gauge: '18 ga',
    relief_depth: '0.084 in',
    source: ['scs-specs', 'scs-5052-aluminum'],
  });
  assert.deepEqual(validatePack(pack), []);
});

test('no gauge label when SendCutSend has none', () => {
  assert.equal(ruleName(material('ALU-187', '5052 H32 Aluminum', '0.187', 'N/A')), 'SCS 5052 H32 Aluminum 0.187 in');
});

test('one source per material page, shared by its thicknesses', () => {
  const { pack } = toPack(specs(
    material('ALU-040', '5052 H32 Aluminum', '0.040', '18', bend('0.45', '0.024', '0.062')),
    material('ALU-063', '5052 H32 Aluminum', '0.063', '14', bend('0.42', '0.035', '0.096')),
  ));
  assert.equal(pack.sources.filter((s) => s.id === 'scs-5052-aluminum').length, 1);
});

test('a SKU with a radius of 0 or a K-factor over 1 is skipped, not written', () => {
  const { pack, skipped } = toPack(specs(
    material('X-1', 'Bad radius', '0.040', '18', bend('0.45', '0', '0.06')),
    material('X-2', 'Bad K', '0.040', '18', bend('1.3', '0.02', '0.06')),
  ));
  assert.equal(pack.rules.length, 0);
  assert.equal(skipped.length, 2);
});

test('a published bend deduction that disagrees with K and radius is reported', () => {
  // SendCutSend's BRS-187 as of 2026-12-01: K 0.38, R 0.095 in, published 0.324 in (K and R give 0.303 in).
  const { warnings } = toPack(specs(material('BRS-187', 'Brass', '0.187', 'N/A', bend('0.38', '0.095', '0.324'))));
  assert.equal(warnings.length, 1);
  assert.match(warnings[0], /BRS-187/);
});

test('validation catches what SolidCraft refuses: duplicate names, missing units, bad K', () => {
  const { pack } = toPack(specs(material('ALU-040', '5052 H32 Aluminum', '0.040', '18', bend('0.45', '0.024', '0.062'))));
  const rule = pack.rules[0];
  pack.rules.push({ ...rule, name: rule.name.toUpperCase(), thickness: '0.040', k_factor: '1.2' });
  const problems = validatePack(pack).join('\n');
  assert.match(problems, /duplicate name/);
  assert.match(problems, /thickness 0\.040 is not a length/);
  assert.match(problems, /K-factor 1\.2/);
});

test('diff lists added, changed and removed rules', () => {
  const before = { rules: [{ name: 'A', k_factor: '0.4' }, { name: 'B', k_factor: '0.4' }] };
  const after = { rules: [{ name: 'A', k_factor: '0.42' }, { name: 'C', k_factor: '0.4' }] };
  assert.deepEqual(diffPacks(before, after), ['changed: A: k_factor 0.4 -> 0.42', 'added: C', 'removed: B']);
});
