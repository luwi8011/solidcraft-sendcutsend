// The plugin's manifest (plugin/sendcutsend/plugin.json). The Apply and Check dialogs list every
// bundled sheet material, so the manifest is written from the same data the plugin bundles.
// `runtime.ui` must stay the same as `describe()` in plugin/sendcutsend-src/src/lib.rs.
import { byThickness, thicknessLabel } from './plugin-data.mjs';

export const PLUGIN_VERSION = '0.3.4';
// The panel's Show and Sort choices (FILTERS and SORTS in data.rs).
export const FILTERS = ['Bendable', 'All', 'Aluminum', 'Brass', 'Copper', 'Stainless Steel', 'Steel', 'Titanium', 'Plastics', 'Composites', 'Wood and MDF', 'Rubber and Gasket'];
export const SORTS = ['Material', 'Thickness'];
// Above the material table (same text as EMPTY_HINT in lib.rs).
const EMPTY_HINT = 'Empty? Click Refresh.';

const empty = { type: 'object', properties: {} };
const bodyField = { type: 'array', title: 'Body', minItems: 1, maxItems: 1, 'x-solidcraft-selection': { version: 1, accept: ['body'] } };
// SolidCraft 0.53 names grouped and workspace buttons and menu rows after the `menu` slot (a name
// other than File or Help adds no menu of its own); later versions read the input schema's `title`,
// so entries set both. No `ribbon` slot: the Sheet Metal tab buttons were dropped in 0.3.3, and the
// Model tab's SendCutSend drop-down (`ribbon_groups`) lists the same entries, Materials panel included.
const named = (title) => [{ kind: 'menu', name: title }];

export function toManifest(pluginData) {
  const date = pluginData.generated_at.slice(0, 10);
  // The dialogs pick a material in two steps: `kind` (the material name, families together as in
  // materials.json) and `material` (the SKU), whose choices are that material's thicknesses.
  const names = [...new Set(pluginData.materials.map((m) => m.name))];
  const bends = new Set(pluginData.materials.filter((m) => m.bend).map((m) => m.name));
  const kinds = names.map((name) => ({ const: name, title: bends.has(name) ? name : `${name} (cut only)` }));
  const thicknesses = [...pluginData.materials]
    .sort(byThickness)
    .map((m) => ({ const: m.sku, title: thicknessLabel(m), 'x-solidcraft-when': { field: 'kind', eq: m.name } }));
  return {
    id: 'sendcutsend',
    name: 'SendCutSend',
    version: PLUGIN_VERSION,
    description: `SendCutSend's sheet materials (specs of ${date}): apply a material's bending rule and density, check a part against SendCutSend's limits, and export the file to upload.`,
    capabilities: ['commands@0.2', 'ui@0.1', 'forms@0.1', 'user-storage@0.1'],
    // SolidCraft checks this repo's latest release and offers Update on the plugin's card, also for
    // a plugin installed from the zip (without it, only Install from URL records the repo).
    updates: { github: 'luwi8011/solidcraft-sendcutsend' },
    // Shared by Apply and Check: the thicknesses of the chosen `kind`, thinnest first.
    $defs: { thickness: { type: 'string', title: 'Thickness', oneOf: thicknesses } },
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
        { name: 'panel', effect: 'read', input_schema: { ...empty, title: 'Materials panel' }, slots: named('Materials panel') },
        // Also the workspace's on_enter hook, which passes {"workspace": "sendcutsend"}.
        { name: 'refresh', effect: 'read', input_schema: { type: 'object', properties: { workspace: { type: 'string' } } } },
        { name: 'filter', effect: 'edit', input_schema: empty },
        { name: 'sort', effect: 'edit', input_schema: empty },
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
              kind: {
                type: 'string',
                title: 'Check against',
                default: 'auto',
                oneOf: [{ const: 'auto', title: "The body's SendCutSend rule or material" }, ...kinds],
              },
              material: { $ref: '#/$defs/thickness', 'x-solidcraft-visible-when': { not: { field: 'kind', eq: 'auto' } } },
            },
          },
          slots: named('Check part'),
        },
        {
          name: 'export',
          effect: 'edit',
          input_schema: { title: 'Export for SendCutSend', type: 'object', required: ['body'], properties: { body: bodyField } },
          slots: named('Export for SendCutSend'),
        },
        {
          name: 'apply',
          effect: 'edit',
          input_schema: {
            title: 'Apply material',
            type: 'object',
            required: ['kind', 'material', 'body'],
            properties: {
              kind: { type: 'string', title: 'Material', default: names.find((n) => bends.has(n)), oneOf: kinds },
              material: { $ref: '#/$defs/thickness' },
              body: bodyField,
              rule: { type: 'boolean', title: "Use its sheet metal rule (bendable materials)", default: true },
              physical_material: { type: 'boolean', title: 'Assign its physical material (density)', default: true },
            },
          },
          slots: named('Apply material'),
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
                {
                  widget: {
                    form: {
                      bind: '/filter',
                      fields: [
                        { key: 'show', label: 'Show', kind: 'choice', choices: FILTERS, on_change: 'filter' },
                        { key: 'sort', label: 'Sort', kind: 'choice', choices: SORTS, on_change: 'sort' },
                      ],
                    },
                  },
                },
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
                        { key: 'thickness', label: 'Thickness', unit: null },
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
