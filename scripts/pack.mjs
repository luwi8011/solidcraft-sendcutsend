// SendCutSend engineering specs -> SolidCraft sheet metal rule pack (format `solidcraft-sheet-rules` v1,
// docs/formats/sheet-rule-packs.md in SolidCraft). Pure functions; the CLI is make-pack.mjs.

export const SPECS_URL = 'https://app.sendcutsend.com/sendcutsend-specs.json';
export const BENDING_GUIDE_URL = 'https://sendcutsend.com/services/cnc-bending/#guidelines';

// SolidCraft's limits (crates/doc/src/sheet_library.rs, 0.53.0).
const LIMITS = { bytes: 1 << 20, rules: 1000, sources: 64, name: 128, label: 128, gauge: 32, expression: 512, note: 2000 };
const MM_PER_IN = 25.4;
/// A pack rule's bend deduction may differ from SCS's published one by this much (in) before it is reported.
export const DEDUCTION_TOLERANCE_IN = 0.005;

/** 90° bend deduction (in) from thickness, inside radius and K-factor, as SolidCraft unfolds. */
export function bendDeduction90(t, r, k) {
  return 2 * (r + t) - (Math.PI / 2) * (r + k * t);
}

const num = (s) => {
  const n = Number(s);
  return typeof s === 'string' && s.trim() !== '' && Number.isFinite(n) ? n : NaN;
};

function sourceId(url) {
  const slug = new URL(url).pathname.split('/').filter(Boolean).pop() ?? 'material';
  return `scs-${slug}`.slice(0, 64);
}

export function ruleName(m) {
  const g = m.general_specs.gauge;
  const gauge = g && g !== 'N/A' ? ` (${g} ga)` : '';
  return `SCS ${m.name} ${m.general_specs.thickness} in${gauge}`;
}

/**
 * Build the pack from the specs JSON. Returns {pack, warnings, skipped}:
 * warnings name SKUs whose published bend deduction disagrees with their K-factor and radius,
 * skipped names bendable SKUs left out for missing or unusable values.
 */
export function toPack(specs) {
  const generated = specs?._meta?.generated_at;
  if (!Array.isArray(specs?.materials) || !generated) throw new Error('not a SendCutSend specs file (no materials or _meta.generated_at)');
  const date = generated.slice(0, 10);
  const sources = [{ id: 'scs-specs', title: `SendCutSend engineering specs JSON, generated ${generated}`, url: SPECS_URL }];
  const rules = [];
  const warnings = [];
  const skipped = [];
  for (const m of specs.materials) {
    const b = m.bending_specs;
    if (!b) continue;
    const g = m.general_specs ?? {};
    const t = num(g.thickness), k = num(b.k_factor), r = num(b.effective_bend_radius), relief = num(b.bend_relief_depth);
    if (!(t > 0) || !(k >= 0 && k <= 1) || !(r > 0)) {
      skipped.push(`${m.sku}: thickness ${g.thickness}, k_factor ${b.k_factor}, bend radius ${b.effective_bend_radius}`);
      continue;
    }
    const rule = {
      name: ruleName(m),
      material: m.name,
      chart: 'SendCutSend',
      thickness: `${g.thickness} in`,
      k_factor: b.k_factor,
      bend_radius: `${b.effective_bend_radius} in`,
      source: ['scs-specs'],
    };
    if (g.gauge && g.gauge !== 'N/A') rule.gauge = `${g.gauge} ga`;
    if (relief > 0) rule.relief_depth = `${b.bend_relief_depth} in`;
    if (g.learn_more_url) {
      const id = sourceId(g.learn_more_url);
      if (!sources.some((s) => s.id === id)) sources.push({ id, title: `SendCutSend ${m.name} material page`, url: g.learn_more_url });
      rule.source.push(id);
    }
    const published = num(b.bend_deduction);
    if (Number.isFinite(published)) {
      const ours = bendDeduction90(t, r, k);
      if (Math.abs(ours - published) > DEDUCTION_TOLERANCE_IN) {
        warnings.push(
          `${m.sku} (${rule.name}): K ${k} and radius ${r} in give a 90° bend deduction of ${ours.toFixed(4)} in; SendCutSend publishes ${published} in`,
        );
      }
    }
    rules.push(rule);
  }
  const pack = {
    format: 'solidcraft-sheet-rules',
    version: 1,
    name: `SendCutSend bending rules (${date})`,
    note:
      `SendCutSend's bending specs for every bendable material and thickness, from their engineering specs file generated ${generated}. ` +
      'Thickness, K-factor, bend radius (their effective radius; SendCutSend does not bend to custom radii) and bend relief depth are ' +
      "SendCutSend's own. Flange, bend angle and part size limits are not part of a rule: check them against SendCutSend's bending guidelines.",
    sources: [...sources, { id: 'scs-bending', title: 'SendCutSend bending guidelines', url: BENDING_GUIDE_URL }],
    rules,
  };
  return { pack, warnings, skipped };
}

const oneLine = (s, max) => typeof s === 'string' && s.length <= max && !/[\r\n]/.test(s);
const LENGTH = /^\s*(\d+(\.\d+)?|\.\d+)\s*(in|mm)\s*$/;

/** Problems SolidCraft would refuse the pack for (the subset of rules this generator can break). */
export function validatePack(pack) {
  const problems = [];
  const text = JSON.stringify(pack, null, 2);
  if (Buffer.byteLength(text) > LIMITS.bytes) problems.push(`pack is over ${LIMITS.bytes} bytes`);
  if (pack.format !== 'solidcraft-sheet-rules' || pack.version !== 1) problems.push('format/version');
  if (!oneLine(pack.name, LIMITS.name)) problems.push('pack name');
  if (typeof pack.note !== 'string' || pack.note.length > LIMITS.note) problems.push('pack note');
  if (pack.sources.length > LIMITS.sources) problems.push(`more than ${LIMITS.sources} sources`);
  const ids = new Set();
  for (const s of pack.sources) {
    if (!oneLine(s.id, LIMITS.label) || ids.has(s.id)) problems.push(`source id ${s.id}`);
    ids.add(s.id);
  }
  if (pack.rules.length > LIMITS.rules) problems.push(`more than ${LIMITS.rules} rules`);
  const names = new Set();
  for (const r of pack.rules) {
    const at = `rule ${r.name}`;
    if (!oneLine(r.name, LIMITS.name)) problems.push(`${at}: name`);
    const key = String(r.name).toLowerCase();
    if (names.has(key)) problems.push(`${at}: duplicate name`);
    names.add(key);
    if (r.material !== undefined && !oneLine(r.material, LIMITS.label)) problems.push(`${at}: material`);
    if (r.chart !== undefined && !oneLine(r.chart, LIMITS.label)) problems.push(`${at}: chart`);
    if (r.gauge !== undefined && !oneLine(r.gauge, LIMITS.gauge)) problems.push(`${at}: gauge`);
    for (const f of ['thickness', 'bend_radius', 'relief_depth']) {
      if (r[f] === undefined) continue;
      const m = LENGTH.exec(r[f]);
      if (!m || r[f].length > LIMITS.expression) {
        problems.push(`${at}: ${f} ${r[f]} is not a length with a unit`);
        continue;
      }
      const mm = Number(m[1]) * (m[3] === 'in' ? MM_PER_IN : 1);
      if (!(mm > 0) || (f === 'thickness' && mm > 10000)) problems.push(`${at}: ${f} ${r[f]} out of range`);
    }
    if (r.thickness === undefined) problems.push(`${at}: no thickness`);
    const k = num(r.k_factor);
    if (r.k_factor !== undefined && !(k >= 0 && k <= 1)) problems.push(`${at}: K-factor ${r.k_factor}`);
    for (const id of r.source ?? []) if (!ids.has(id)) problems.push(`${at}: unknown source ${id}`);
  }
  return problems;
}

/** Rule-by-rule changes from `before` to `after` (packs), as lines of text. */
export function diffPacks(before, after) {
  const index = (p) => new Map((p?.rules ?? []).map((r) => [r.name, r]));
  const a = index(before), b = index(after);
  const fields = ['thickness', 'k_factor', 'bend_radius', 'relief_depth', 'gauge', 'material'];
  const lines = [];
  for (const [name, r] of b) {
    const old = a.get(name);
    if (!old) { lines.push(`added: ${name}`); continue; }
    const changed = fields.filter((f) => old[f] !== r[f]).map((f) => `${f} ${old[f] ?? '-'} -> ${r[f] ?? '-'}`);
    if (changed.length) lines.push(`changed: ${name}: ${changed.join(', ')}`);
  }
  for (const name of a.keys()) if (!b.has(name)) lines.push(`removed: ${name}`);
  return lines;
}
