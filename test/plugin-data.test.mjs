import { test } from 'node:test';
import assert from 'node:assert/strict';
import { densityGcm3, toPluginData } from '../scripts/plugin-data.mjs';

test('density in every format SendCutSend writes, and none for a missing one', () => {
  assert.equal(densityGcm3('168.48 lb/ft^3'), 2.6988);
  assert.equal(densityGcm3('106 (+/-5) lb/ft^3'), 1.698);
  assert.equal(densityGcm3('62.4lb/ft^3'), 0.9996);
  assert.equal(densityGcm3(null), null);
});

test('only sheet stock is bundled, joined to its catalog group, with bend specs only where SendCutSend bends', () => {
  const specs = {
    _meta: { generated_at: '2026-12-01T19:47:07Z' },
    materials: [
      {
        sku: 'ALU-040', name: '5052 H32 Aluminum',
        general_specs: { thickness: '0.040', gauge: '18' },
        material_properties: { density: '168.48 lb/ft^3' },
        cutting_specs: { min_part_size: '0.373 x 0.248', max_instant_pricing_part_size: '68 x 44', min_hole_size: '0.015', min_hole_to_edge: '0.020' },
        bending_specs: { k_factor: '0.45', effective_bend_radius: '0.024', bend_relief_depth: '0.084', min_flat_part_size: '1.5 x 0.375', max_bend_angle: '130' },
      },
      { sku: 'ALU6061-063', name: '6061 T6 Aluminum', general_specs: { thickness: '0.063', gauge: 'N/A' }, cutting_specs: {} },
      { sku: 'BILLET-1', name: 'Billet', general_specs: { thickness: '1.000' } },
    ],
  };
  const catalog = {
    materials: [
      { sku: 'ALU-040', form: 'sheet', category: 'Aluminum', group: 'Metals', available_services: ['bending'] },
      { sku: 'ALU6061-063', form: 'sheet', category: 'Aluminum', group: 'Metals' },
      { sku: 'BILLET-1', form: 'billet', category: 'Aluminum', group: 'Metals' },
    ],
  };
  const { materials } = toPluginData(specs, catalog);
  assert.deepEqual(materials.map((m) => m.sku), ['ALU-040', 'ALU6061-063']);
  const [al, al6061] = materials;
  assert.equal(al.bend.rule, 'SCS 5052 H32 Aluminum 0.040 in (18 ga)');
  assert.deepEqual(al.bend.min_flat, [1.5, 0.375]);
  assert.equal(al.bend.max_angle, 130);
  assert.deepEqual(al.cut.max_part, [68, 44]);
  assert.equal(al.group, 'Metals');
  assert.equal(al6061.bend, null);
  assert.equal(al6061.gauge, null);
});
