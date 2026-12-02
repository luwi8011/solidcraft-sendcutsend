import { test } from 'node:test';
import assert from 'node:assert/strict';
import { densityGcm3, quantity, physicalCard, look, toPluginData } from '../scripts/plugin-data.mjs';

test('density in every format SendCutSend writes, and none for a missing one', () => {
  assert.equal(densityGcm3('168.48 lb/ft^3'), 2.6988);
  assert.equal(densityGcm3('106 (+/-5) lb/ft^3'), 1.698);
  assert.equal(densityGcm3('62.4lb/ft^3'), 0.9996);
  assert.equal(densityGcm3(null), null);
});

test('quantities: units, ranges with either dash, and what is left unread', () => {
  assert.equal(Math.round(quantity('34 ksi').low / 1e6), 234);
  assert.equal(Math.round(quantity('4600 psi').low / 1e6), 32);
  const range = quantity('16000 - 18000 ksi');
  assert.ok(range.range && range.high > range.low);
  assert.ok(quantity('0.15–0.25 BTU/(h·ft·°F)').range);
  assert.equal(Math.round(quantity('138 BTU/h-ft °F').low), 239);
  assert.equal(quantity('N/A'), null);
  assert.equal(quantity('~200 ksi hardened, ~100 ksi annealed'), null);
});

test('the card keeps lower-bound strengths and the middle modulus, and says so', () => {
  const m = {
    name: 'Copper',
    material_properties: {
      density: '559 lb/ft^3', elastic_modulus: '16000-18000 ksi', poissons_ratio: '0.34',
      tensile_strength_ultimate: '32-45 ksi', tensile_strength_yield: 'N/A', thermal_conductivity: '226 BTU/h-ft °F',
    },
  };
  const card = physicalCard(m, { group: 'Metals' }, '2026-12-01T00:00:00Z');
  assert.equal(card.family, 'metal');
  const prop = (kind) => card.properties.find((p) => p.data.kind === kind);
  assert.equal(Math.round(prop('elasticity').data.model.young_modulus_pa / 1e9), 117);
  assert.equal(Math.round(prop('tensile_strength').data.pa / 1e6), 221);
  assert.match(prop('tensile_strength').conditions.state, /listed as 32-45 ksi, the lower bound used/);
  assert.equal(prop('yield_strength'), undefined);
  assert.equal(prop('density').data.kg_m3, 8954.321); // 559 lb/ft³ × 16.0184634
});

test("rubber's Poisson's ratio of 0.5 leaves elasticity out instead of failing SolidCraft's check", () => {
  const card = physicalCard(
    { name: 'Rubber', material_properties: { elastic_modulus: '450 psi', poissons_ratio: '0.5', tensile_strength_ultimate: '1500 psi' } },
    { group: 'Rubber and Gasket' },
    'x',
  );
  assert.deepEqual(card.properties.map((p) => p.data.kind), ['tensile_strength']);
  assert.equal(card.family, 'other');
  assert.equal(physicalCard({ name: 'Nothing', material_properties: {} }, { group: 'Metals' }, 'x'), null);
});

test('looks: category first, then a colour word in the name', () => {
  assert.deepEqual(look({ name: '5052 H32 Aluminum' }, { category: 'Aluminum' }), { appearance: 'Aluminum - Satin PBR' });
  assert.deepEqual(look({ name: 'Acrylic-Mirror' }, { category: 'Acrylic' }), { appearance: 'Metal - Cool Reflective Silver' });
  assert.deepEqual(look({ name: 'Acrylic-Dark Grey' }, { category: 'Acrylic' }), { color: '#4a4d52' });
  assert.deepEqual(look({ name: 'Polycarbonate-Clear' }, { category: 'Lexan Polycarbonate' }), { appearance: 'Glass - Clear' });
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
  assert.deepEqual(al.look, { appearance: 'Aluminum - Satin PBR' });
  assert.equal(al.physical_card.properties[0].data.kind, 'density');
  assert.equal(al6061.bend, null);
  assert.equal(al6061.gauge, null);
  assert.equal(al6061.physical_card, null);
});
