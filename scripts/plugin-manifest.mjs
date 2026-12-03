// The plugin's manifest (plugin/sendcutsend/plugin.json). Apply's material dropdown lists every
// bundled sheet material, so the manifest is written from the same data the plugin bundles.
// `runtime.ui` must stay the same as `describe()` in plugin/sendcutsend-src/src/lib.rs.

export const PLUGIN_VERSION = '0.3.1';
export const FILTERS = ['Bendable', 'All', 'Metals', 'Plastics', 'Composites', 'Wood and MDF', 'Rubber and Gasket'];
// Above the material table (same text as EMPTY_HINT in lib.rs).
const EMPTY_HINT = 'Empty? Click Refresh.';

const label = (m) => (m.gauge ? `${m.name} ${m.thickness} in (${m.gauge} ga)` : `${m.name} ${m.thickness} in`);
const empty = { type: 'object', properties: {} };
const bodyField = { type: 'array', title: 'Body', minItems: 1, maxItems: 1, 'x-solidcraft-selection': { version: 1, accept: ['body'] } };
// A Sheet Metal ribbon button `label` (short: that tab is crowded) named `title` elsewhere.
// SolidCraft 0.53 labels Sheet Metal buttons with the ribbon slot's `label`, and names grouped and
// workspace buttons and menu rows after the `menu` slot (a name other than File or Help adds no
// menu of its own); later versions read the input schema's `title`, so entries set all three.
const placed = (label, title) => [{ kind: 'ribbon', name: 'Sheet Metal', label }, { kind: 'menu', name: title }];

export function toManifest(pluginData) {
  const date = pluginData.generated_at.slice(0, 10);
  const materials = pluginData.materials.map((m) => ({ const: m.sku, title: m.bend ? label(m) : `${label(m)} (not bent)` }));
  return {
    id: 'sendcutsend',
    name: 'SendCutSend',
    version: PLUGIN_VERSION,
    description: `SendCutSend's sheet materials (specs of ${date}): apply a material's bending rule and density, check a part against SendCutSend's limits, and export the file to upload.`,
    capabilities: ['commands@0.2', 'ui@0.1', 'forms@0.1', 'user-storage@0.1'],
    runtime: {
      module: 'sendcutsend.wasm',
      commands: [
        'sheet.manage_rules',
        'sheet.flat_pattern',
        'sheet.export_dxf',
        'file.export_step',
        'document.inspect',
        'timeline.inspect',
        'timeline.edit',
        'inspect.measure',
        'material.list',
        'material.create',
        'material.edit',
        'material.assign',
      ],
      // Export writes the upload file into a folder chosen at install; both export commands are in the `file` group.
      permissions: { command_groups: ['file'], files: [{ name: 'exports', read: true, write: true }] },
      entries: [
        { name: 'panel', effect: 'read', input_schema: { ...empty, title: 'Materials panel' }, slots: placed('Materials', 'Materials panel') },
        // Also the workspace's on_enter hook, which passes {"workspace": "sendcutsend"}.
        { name: 'refresh', effect: 'read', input_schema: { type: 'object', properties: { workspace: { type: 'string' } } } },
        { name: 'filter', effect: 'edit', input_schema: empty },
        { name: 'pick', effect: 'read', input_schema: empty },
        { name: 'use', effect: 'edit', input_schema: empty },
        { name: 'check-pick', effect: 'read', input_schema: empty },
        { name: 'export-pick', effect: 'read', input_schema: empty },
        {
          name: 'check',
          // `sheet.flat_pattern` counts as an edit command, so a read entry may not call it.
          effect: 'edit',
          input_schema: {
            title: 'Check part',
            type: 'object',
            required: ['body'],
            properties: {
              body: bodyField,
              material: {
                type: 'string',
                title: 'Check against',
                default: 'auto',
                oneOf: [{ const: 'auto', title: "The body's SendCutSend rule or material" }, ...materials],
              },
            },
          },
          slots: placed('Check', 'Check part'),
        },
        {
          name: 'export',
          effect: 'edit',
          input_schema: { title: 'Export for SendCutSend', type: 'object', required: ['body'], properties: { body: bodyField } },
          slots: placed('Export', 'Export for SendCutSend'),
        },
        {
          name: 'apply',
          effect: 'edit',
          input_schema: {
            title: 'Apply material',
            type: 'object',
            required: ['material', 'body'],
            properties: {
              material: { type: 'string', title: 'SendCutSend material', oneOf: materials },
              body: bodyField,
              rule: { type: 'boolean', title: "Use its sheet metal rule (bendable materials)", default: true },
              physical_material: { type: 'boolean', title: 'Assign its physical material (density)', default: true },
            },
          },
          slots: placed('Apply', 'Apply material'),
        },
      ],
      // One "SendCutSend" button with a drop-down in the Model tab's Plugins group.
      ribbon_groups: [{ label: 'SendCutSend', entries: ['panel', 'apply', 'check', 'export'] }],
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
                // Narrow (the card is as wide as its widest row), status above the tables (a table
                // takes the remaining height): same as describe() in lib.rs.
                { widget: { group: [1, 2, 3, 4, 5] } },
                { widget: { form: { bind: '/filter', fields: [{ key: 'show', label: 'Show', kind: 'choice', choices: FILTERS, on_change: 'filter' }] } } },
                {
                  widget: {
                    toolbar: [
                      { label: 'Apply…', icon: null, entry: 'pick' },
                      { label: 'Make default rule', icon: null, entry: 'use' },
                    ],
                  },
                },
                {
                  widget: {
                    toolbar: [
                      { label: 'Check…', icon: null, entry: 'check-pick' },
                      { label: 'Export…', icon: null, entry: 'export-pick' },
                      { label: 'Refresh', icon: null, entry: 'refresh' },
                    ],
                  },
                },
                { widget: { form: { bind: '/status', fields: [{ key: 'message', label: 'Last action', kind: 'text', choices: [], on_change: null }] } } },
                { widget: { tabs: [{ label: 'Materials', child: 6 }, { label: 'Checks', child: 7 }] } },
                { widget: { group: [8, 9] } },
                {
                  widget: {
                    table: {
                      bind: '/checks',
                      row_id: 'id',
                      columns: [
                        { key: 'check', label: 'Check', unit: null },
                        { key: 'result', label: 'Result', unit: null },
                        { key: 'value', label: 'Part', unit: null },
                        { key: 'limit', label: 'SendCutSend', unit: null },
                      ],
                      select: 'none',
                      on_select: null,
                      on_edit: null,
                    },
                  },
                },
                { widget: { text: EMPTY_HINT } },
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
              ],
            },
          },
        ],
        workspaces: [
          {
            id: 'sendcutsend',
            name: 'SendCutSend',
            icon: 'flange',
            applies_to: ['part'],
            ribbon: [
              {
                name: 'SendCutSend',
                groups: [
                  { name: 'Material', entries: ['apply', 'panel'] },
                  { name: 'Part', entries: ['check', 'export'] },
                ],
              },
            ],
            panels: [['right', ['sendcutsend']]],
            builtin_panels: ['browser'],
            on_enter: 'refresh',
            on_exit: null,
          },
        ],
      },
      limits: { fuel: 2000000000, memory_mib: 64, deadline_ms: 10000 },
    },
  };
}
