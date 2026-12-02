// SendCutSend specs + catalog -> the compact material table the SolidCraft plugin bundles
// (plugin/sendcutsend-src/data/materials.json). Lengths stay in inches, as SendCutSend gives them.
import { ruleName } from './pack.mjs';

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
  materials.sort((a, b) => a.name.localeCompare(b.name) || num(a.thickness) - num(b.thickness));
  return { generated_at: specs._meta.generated_at, materials };
}
