// SendCutSend specs + catalog -> the compact material table the SolidCraft plugin bundles
// (plugin/sendcutsend-src/data/materials.json). Lengths stay in inches, as SendCutSend gives them;
// each material's `look` (a SolidCraft appearance or colour) and `physical_card` (SolidCraft's
// schema-1 engineering card, in SI) are ready to pass to `material.create`.
import { ruleName, SPECS_URL } from './pack.mjs';

export const CATALOG_URL = 'https://app.sendcutsend.com/sendcutsend-catalog.json';
const LB_FT3_TO_G_CM3 = 0.0160184634;

const num = (s) => {
  const n = typeof s === 'number' ? s : Number(String(s ?? '').trim());
  return String(s ?? '').trim() !== '' && Number.isFinite(n) ? n : null;
};
/** "1.5 x 0.375" -> [1.5, 0.375] */
const size = (s) => {
  const m = /^\s*([\d.]+)\s*x\s*([\d.]+)\s*$/i.exec(String(s ?? ''));
  return m ? [Number(m[1]), Number(m[2])] : null;
};
/** "168.48 lb/ft^3", "106 (+/-5) lb/ft^3" -> g/cm³ */
export function densityGcm3(s) {
  const m = /^\s*([\d.]+)\s*(?:\([^)]*\))?\s*lb\/ft\^3\s*$/.exec(String(s ?? ''));
  return m ? Math.round(Number(m[1]) * LB_FT3_TO_G_CM3 * 10000) / 10000 : null;
}

const KSI = 6894757.29, PSI = 6894.75729, BTU_H_FT_F = 1.73073467, LB_FT3_TO_KG_M3 = 16.0184634;

/**
 * A SendCutSend property ("34 ksi", "77-150 ksi", "16000 - 18000 ksi", "4600 psi") as
 * {low, high} in the unit's base (Pa for ksi/psi, W/(m K) for BTU/h-ft °F); null when unreadable
 * ("N/A", "~200 ksi hardened, ~100 ksi annealed").
 */
export function quantity(s) {
  const m = /^\s*(\d*\.?\d+)\s*(?:[-–]\s*(\d*\.?\d+))?\s*(ksi|psi|BTU\/h-ft °F|BTU\/\(h·ft·°F\))?\s*$/i.exec(String(s ?? ''));
  if (!m) return null;
  const unit = (m[3] ?? '').toLowerCase();
  const scale = unit === 'ksi' ? KSI : unit === 'psi' ? PSI : unit.startsWith('btu') ? BTU_H_FT_F : 1;
  const low = Number(m[1]) * scale, high = Number(m[2] ?? m[1]) * scale;
  return Number.isFinite(low) && Number.isFinite(high) && low > 0 && high >= low ? { low, high, range: m[2] !== undefined, text: s.trim() } : null;
}

const FAMILY = { Metals: 'metal', Plastics: 'polymer', 'Wood and MDF': 'wood' };

/**
 * SolidCraft's engineering card for a SendCutSend material, from their specs: density, isotropic
 * elasticity (E and Poisson's ratio), ultimate tensile, yield and shear strength, and thermal
 * conductivity. A range keeps its lower bound for strengths and its middle for E and conductivity,
 * and says so in the property's `state`. Unreadable or out-of-range values are left out; null
 * when nothing is known.
 */
export function physicalCard(m, c, generatedAt) {
  const p = m.material_properties ?? {};
  const treatment = p.heat_treatment_process && p.heat_treatment_process !== 'N/A' ? `, ${p.heat_treatment_process}` : '';
  const state = (q, how) => `SendCutSend ${m.name}${treatment}${q?.range ? `; listed as ${q.text}, ${how} used` : ''}`.slice(0, 1024);
  const properties = [];
  const add = (data, q, how) => properties.push({ data, source_id: 'scs-specs', conditions: { state: state(q, how) } });
  const density = /^\s*([\d.]+)/.exec(String(p.density ?? ''));
  if (density && /lb\/ft\^3/.test(p.density)) add({ kind: 'density', kg_m3: Math.round(Number(density[1]) * LB_FT3_TO_KG_M3 * 1000) / 1000 });
  const e = quantity(p.elastic_modulus), nu = num(p.poissons_ratio);
  if (e && nu !== null && nu > -1 && nu < 0.5) {
    add({ kind: 'elasticity', model: { symmetry: 'isotropic', young_modulus_pa: Math.round((e.low + e.high) / 2), poisson_ratio: nu } }, e, 'the middle');
  }
  for (const [kind, key] of [['tensile_strength', 'tensile_strength_ultimate'], ['yield_strength', 'tensile_strength_yield'], ['shear_strength', 'shear_strength']]) {
    const q = quantity(p[key]);
    if (q && /si$/i.test(q.text)) add({ kind, pa: Math.round(q.low) }, q, 'the lower bound');
  }
  const k = quantity(p.thermal_conductivity);
  if (k && /btu/i.test(k.text)) {
    const w = Math.round(((k.low + k.high) / 2) * 1000) / 1000;
    add({ kind: 'thermal_conductivity', w_m_k: [w, w, w], axes: 'material123' }, k, 'the middle');
  }
  if (!properties.length) return null;
  return {
    schema_version: 1,
    designation: `SendCutSend ${m.name}`.slice(0, 256),
    family: FAMILY[c.group] ?? 'other',
    sources: [{ id: 'scs-specs', title: `SendCutSend engineering specs, generated ${generatedAt}`, kind: 'public_reference', reference: SPECS_URL }],
    properties,
  };
}

// SolidCraft appearances (appearance.library) by SendCutSend category; a colour where none fits.
const CATEGORY_LOOK = {
  Aluminum: { appearance: 'Aluminum - Satin PBR' },
  'Stainless Steel': { appearance: 'Metal - Soft Satin Stainless' },
  Steel: { appearance: 'Steel - Satin PBR' },
  Brass: { appearance: 'Metal - Champagne Satin Brass' },
  Copper: { appearance: 'Copper - Clean PBR' },
  Titanium: { appearance: 'Metal - Matte Gray Titanium' },
  'Carbon fiber plate': { appearance: 'Plastic - Matte Black TPU' },
  'G-10 (FR-4 Grade)': { appearance: 'Plastic - Matte Black TPU' },
  'Phenolic (Micarta)': { color: '#8a6a3d' },
  'Delrin (Acetal)': { appearance: 'Plastic - Warm White ABS' },
  'Baltic Birch Plywood': { appearance: 'Wood - Cream Birch Uniform Preview' },
  MDF: { color: '#b08d5a' },
  HARDBOARD: { color: '#6b4f32' },
  CHIPBOARD: { appearance: 'Wood - Honey Oak Uniform Preview' },
  'Rubberized cork gasket': { appearance: 'Wood - Honey Oak Uniform Preview' },
  'Garlock Blue Gard 3200': { color: '#2c5aa0' },
  'Neoprene Rubber': { appearance: 'Rubber - Black' },
  'Neoprene Rubber Fabric-Reinforced': { appearance: 'Rubber - Black' },
  'Nitrile (NBR) Rubber': { appearance: 'Rubber - Black' },
  'Viton (FKM) Rubber': { appearance: 'Rubber - Black' },
  'VHB Tape': { appearance: 'Plastic - Opaque Graphite PC' },
  Polyethylene: { appearance: 'Plastic - Opaque Natural HDPE' },
};
// Colour words in a material's name, for plastics and painted panels (ACM, acrylic, HDPE, …).
const NAME_LOOK = [
  [/mirror/i, { appearance: 'Metal - Cool Reflective Silver' }],
  [/clear/i, { appearance: 'Glass - Clear' }],
  [/brushed/i, { appearance: 'Aluminum - Satin PBR' }],
  [/black/i, { appearance: 'Plastic - Black POM' }],
  [/white/i, { appearance: 'Plastic - Warm White ABS' }],
  [/dark gr[ae]y/i, { color: '#4a4d52' }],
  [/light gr[ae]y/i, { color: '#b9bcc0' }],
  [/red/i, { color: '#c0392b' }],
  [/blue/i, { color: '#2c5aa0' }],
  [/green/i, { color: '#2e8b57' }],
  [/yellow/i, { color: '#f1c40f' }],
];

/** The look a SendCutSend material gets: its category's, else a colour word in its name, else a grey plastic. */
export function look(m, c) {
  return CATEGORY_LOOK[c.category] ?? NAME_LOOK.find(([re]) => re.test(m.name))?.[1] ?? { appearance: 'Plastic - Opaque Graphite PC' };
}

export function toPluginData(specs, catalog) {
  const bySku = new Map(catalog.materials.map((m) => [m.sku, m]));
  const materials = [];
  for (const m of specs.materials) {
    const c = bySku.get(m.sku);
    if (!c || c.form !== 'sheet') continue; // billets are CNC stock, not sheet
    const g = m.general_specs ?? {};
    const b = m.bending_specs;
    const cut = m.cutting_specs ?? {};
    const k = num(b?.k_factor), r = num(b?.effective_bend_radius);
    const bend = b && k !== null && k >= 0 && k <= 1 && r > 0
      ? {
          rule: ruleName(m),
          k_factor: b.k_factor,
          radius: b.effective_bend_radius,
          relief_depth: num(b.bend_relief_depth) > 0 ? b.bend_relief_depth : null,
          deduction: num(b.bend_deduction),
          min_flange_before: num(b.min_flange_length_before_bend),
          min_flange_after: num(b.min_flange_length_after_bend),
          max_bend_length: num(b.max_bend_length),
          min_angle: num(b.min_bend_angle),
          max_angle: num(b.max_bend_angle),
          min_flat: size(b.min_flat_part_size),
          max_flat: size(b.max_flat_part_size),
        }
      : null;
    materials.push({
      sku: m.sku,
      name: m.name,
      category: c.category,
      group: c.group,
      thickness: g.thickness,
      gauge: g.gauge && g.gauge !== 'N/A' ? g.gauge : null,
      density_g_cm3: densityGcm3(m.material_properties?.density),
      look: look(m, c),
      physical_card: physicalCard(m, c, specs._meta.generated_at),
      bend,
      cut: {
        process: cut.cutting_process ?? null,
        min_part: size(cut.min_part_size),
        max_part: size(cut.max_instant_pricing_part_size),
        min_hole: num(cut.min_hole_size),
        min_hole_to_edge: num(cut.min_hole_to_edge),
        min_bridge: num(cut.min_bridge_size),
      },
      services: c.available_services ?? [],
    });
  }
  materials.sort(byMaterial);
  return { generated_at: specs._meta.generated_at, materials };
}

/** SendCutSend's material groups, in the order the plugin lists them. */
export const GROUPS = ['Metals', 'Plastics', 'Composites', 'Wood and MDF', 'Rubber and Gasket'];
const groupIndex = (g) => (GROUPS.includes(g) ? GROUPS.indexOf(g) : GROUPS.length);

/** Families together (all aluminums, then brass, …), then name, then thinnest first. */
export function byMaterial(a, b) {
  return groupIndex(a.group) - groupIndex(b.group) || a.category.localeCompare(b.category) || a.name.localeCompare(b.name) || num(a.thickness) - num(b.thickness);
}

/** Thinnest first; equal thicknesses in material order. */
export function byThickness(a, b) {
  return num(a.thickness) - num(b.thickness) || byMaterial(a, b);
}

/** "0.063 in (14 ga)", with "(not bent)" for a thickness SendCutSend only cuts. */
export function thicknessLabel(m) {
  return `${m.thickness} in${m.gauge ? ` (${m.gauge} ga)` : ''}${m.bend ? '' : ' (not bent)'}`;
}

const rustStr = (s) => {
  const out = JSON.stringify(s);
  if (out.includes('\\u')) throw new Error(`no Rust string literal for ${out}`);
  return out;
};

/**
 * The panel's table as Rust source (plugin/sendcutsend-src/data/table.rs), so listing materials parses
 * nothing: a workspace's on-enter hook gets 1,000,000 fuel, and parsing materials.json takes more than 10x that.
 * ROWS is in material order (as materials.json); BY_THICKNESS lists their indexes thinnest first.
 */
export function toPanelTable(pluginData) {
  const { materials } = pluginData;
  const rows = materials.map((m) =>
    `    Row { sku: ${rustStr(m.sku)}, name: ${rustStr(m.name)}, group: ${rustStr(m.group)}, category: ${rustStr(m.category)}, ` +
    `thickness: ${rustStr(thicknessLabel(m))}, bends: ${m.bend ? 'true' : 'false'} },`,
  );
  const byThicknessOrder = materials.map((m, i) => [m, i]).sort(([a], [b]) => byThickness(a, b)).map(([, i]) => i);
  return [
    '// Generated by scripts/make-pack.mjs from the same data as materials.json. Do not edit.',
    `pub const DATE: &str = ${rustStr(pluginData.generated_at.slice(0, 10))};`,
    'pub static ROWS: &[Row] = &[',
    ...rows,
    '];',
    `pub static BY_THICKNESS: &[u16] = &[${byThicknessOrder.join(', ')}];`,
    '',
  ].join('\n');
}
