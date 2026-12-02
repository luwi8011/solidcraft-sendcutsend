// The plugin's manifest (plugin/sendcutsend/plugin.json). Apply's material dropdown lists every
// bundled sheet material, so the manifest is written from the same data the plugin bundles.
// `runtime.ui` must stay the same as `describe()` in plugin/sendcutsend-src/src/lib.rs.

export const PLUGIN_VERSION = '0.1.0';
export const FILTERS = ['Bendable', 'All', 'Metals', 'Plastics', 'Composites', 'Wood and MDF', 'Rubber and Gasket'];

const label = (m) => (m.gauge ? `${m.name} ${m.thickness} in (${m.gauge} ga)` : `${m.name} ${m.thickness} in`);
const empty = { type: 'object', properties: {} };

export function toManifest(pluginData) {
  const date = pluginData.generated_at.slice(0, 10);
  const materials = pluginData.materials.map((m) => ({ const: m.sku, title: m.bend ? label(m) : `${label(m)} (not bent)` }));
  return {
    id: 'sendcutsend',
    name: 'SendCutSend',
    version: PLUGIN_VERSION,
    description: `SendCutSend's sheet materials (specs of ${date}): apply a material's bending rule and density to a body, or use its rule for new sheet metal.`,
    capabilities: ['commands@0.2', 'ui@0.1', 'forms@0.1', 'user-storage@0.1'],
    runtime: {
      module: 'sendcutsend.wasm',
      commands: [
        'sheet.manage_rules',
        'document.inspect',
        'timeline.inspect',
        'timeline.edit',
        'material.list',
        'material.create',
        'material.edit',
        'material.assign',
      ],
      entries: [
        { name: 'panel', effect: 'read', input_schema: empty, slots: [{ kind: 'ribbon', name: 'Sheet Metal' }] },
        { name: 'refresh', effect: 'read', input_schema: empty },
        { name: 'filter', effect: 'edit', input_schema: empty },
        { name: 'pick', effect: 'read', input_schema: empty },
        { name: 'use', effect: 'edit', input_schema: empty },
        {
          name: 'apply',
          effect: 'edit',
          input_schema: {
            type: 'object',
            required: ['material', 'body'],
            properties: {
              material: { type: 'string', title: 'SendCutSend material', oneOf: materials },
              body: {
                type: 'array',
                title: 'Body',
                minItems: 1,
                maxItems: 1,
                'x-solidcraft-selection': { version: 1, accept: ['body'] },
              },
              rule: { type: 'boolean', title: "Use its sheet metal rule (bendable materials)", default: true },
              physical_material: { type: 'boolean', title: 'Assign its physical material (density)', default: true },
            },
          },
          slots: [{ kind: 'ribbon', name: 'Sheet Metal' }],
        },
      ],
      ui: {
        ui_version: 1,
        panels: [
          {
            id: 'sendcutsend',
            title: 'SendCutSend',
            zones: ['right', 'left'],
            layout: {
              root: 0,
              nodes: [
                { widget: { group: [1, 2, 3, 4] } },
                { widget: { form: { bind: '/filter', fields: [{ key: 'show', label: 'Show', kind: 'choice', choices: FILTERS, on_change: 'filter' }] } } },
                {
                  widget: {
                    toolbar: [
                      { label: 'Apply to body…', icon: null, entry: 'pick' },
                      { label: 'Use for new sheet metal', icon: null, entry: 'use' },
                      { label: 'Refresh', icon: null, entry: 'refresh' },
                    ],
                  },
                },
                {
                  widget: {
                    table: {
                      bind: '/materials',
                      row_id: 'sku',
                      columns: [
                        { key: 'name', label: 'Material', unit: null },
                        { key: 'thickness', label: 'Thickness', unit: 'length' },
                        { key: 'gauge', label: 'Gauge', unit: null },
                        { key: 'k_factor', label: 'K', unit: null },
                        { key: 'radius', label: 'Bend radius', unit: 'length' },
                        { key: 'density', label: 'g/cm³', unit: null },
                      ],
                      select: 'single',
                      on_select: null,
                      on_edit: 'pick',
                    },
                  },
                },
                { widget: { form: { bind: '/status', fields: [{ key: 'message', label: 'Last action', kind: 'text', choices: [], on_change: null }] } } },
              ],
            },
          },
        ],
        workspaces: [],
      },
      limits: { fuel: 2000000000, memory_mib: 64, deadline_ms: 10000 },
    },
  };
}
