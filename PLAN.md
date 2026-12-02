# Plan: SendCutSend for SolidCraft

Status (2026-12-02): **phases 1–3 built.** That covers the rule pack, the panel plugin with Apply to
body and Use for new sheet metal, and Check and Export. The plugin is `dist/sendcutsend-0.2.0.zip`,
and `solidcraft-cli plugin test` passes all 24 of its test cases. Not yet installed or tried in the
desktop app on the laptop; Phase 4 (Workshop) isn't started.

Goal: design sheet metal parts in SolidCraft with SendCutSend's (SCS) real materials and bending
rules, and catch anything SCS would reject before uploading.

Sister project: [`solidcraft-mcmaster`](https://github.com/luwi8011/solidcraft-mcmaster)
(McMaster-Carr search and insert).

## What limits the design

Checked in SolidCraft 0.53.0 source (`_upstream/solidcraft`) and SCS's published data:

- **SCS publishes its full engineering specs as a public file, updated daily.**
  - <https://app.sendcutsend.com/sendcutsend-specs.json> has 182 materials, 56 of them bendable.
  - Per SKU it gives:
    - thickness and gauge
    - cut specs: min hole size, min hole-to-edge, min bridge, min/max part size
    - `bending_specs`: `k_factor`, `effective_bend_radius`, `bend_deduction`,
      `min_flange_length_before_bend` / `_after_bend`, `max_bend_length`, `min_bend_angle` /
      `max_bend_angle`, `bend_relief_depth`, `min_flat_part_size` / `max_flat_part_size`, joggle limits
    - material properties, including density
  - All lengths are in inches.
  - <https://app.sendcutsend.com/sendcutsend-catalog.json> adds SKUs, stock status, services,
    167 hardware items and finishes.
- **SCS has no public quote or order API.** Their Fusion/SolidWorks add-ins are their own. Upload
  stays on app.sendcutsend.com (STEP for bent parts, DXF for flat).
- **SolidCraft imports sheet metal "rule packs"**: JSON or CSV in the `solidcraft-sheet-rules` v1
  format (`docs/formats/sheet-rule-packs.md`), via Sheet Metal Rules manager → Standard library →
  Import pack….
  - Fields: name, material, gauge, chart, thickness, k_factor, bend_radius, min_bend_radius,
    relief_width, relief_depth, corner_relief, hem_gap, gap, plus sources.
  - Imported rules become personal rules offered in every design.
- **SolidCraft plugins** are sandboxed WebAssembly components (Rust). Within that sandbox they:
  - **can't use the network**
  - can read folders the user grants
  - can run engine commands
  - can show **docked panels** with host-drawn tables, lists, forms and buttons (`ui@0.1`, in 0.53.0)
  - Example to start from: `docs/book/plugin-examples/job-list-src`.
- `sheet.flat_pattern` returns everything a manufacturability check needs: flat size, outline loops,
  cut-outs (round holes as `{circle: {center, radius}}`), bend lines and the bend table.

## Part 1: rule pack (about half a day)

A Bun script, `scripts/make-pack.mjs`:

1. Fetches `sendcutsend-specs.json`, or reads a saved copy.
2. Writes `packs/sendcutsend.sheet-rules.json` with one rule per bendable SKU (56 today):

| Pack field | From SCS |
|---|---|
| `name` | `SCS <material> <thickness> in (<gauge> ga)`, e.g. `SCS 5052 H32 Aluminum 0.040 in (18 ga)` |
| `material` | `name` |
| `gauge`, `chart` | `general_specs.gauge`, `"SendCutSend"` |
| `thickness` | `general_specs.thickness` + ` in` |
| `k_factor` | `bending_specs.k_factor` |
| `bend_radius` | `bending_specs.effective_bend_radius` + ` in` |
| `relief_depth` | `bending_specs.bend_relief_depth` + ` in` |
| `source` | the SKU's `learn_more_url` and the specs file's `generated_at` date |

- Lucas imports the pack once.
- `npm run update` re-fetches the specs, regenerates the pack and lists what changed since the last
  run. The specs snapshot is committed so changes show in Git.

## Part 2: "SendCutSend" panel plugin (3–5 days)

A Rust → WebAssembly component (`panel-plugin` world, capabilities `commands@0.2` + `ui@0.1`), with
a docked panel on the right:

- **Material table**, filterable by material group, plus a thickness column.
  - "Apply to body" sets the matching SCS rule active on the selected sheet body
    (`sheet.manage_rules`).
  - It also assigns a physical material with SCS's density, so mass and weight are right.
- **Check for SendCutSend** runs `sheet.flat_pattern` on the body and shows a pass/fail table, each
  row with the measured value and the limit:
  - flat size within `min_flat_part_size` / `max_flat_part_size` (bent) or the cut min/max (flat)
  - every round hole ≥ `min_hole_size`
  - hole-to-edge distance ≥ `min_hole_to_edge` (cut-out to outline)
  - flange length before and after each bend ≥ the minimums (bend line to the outline edge)
  - each bend angle between `min_bend_angle` and `max_bend_angle`
  - each bend length ≤ `max_bend_length`
  - thickness of the body matches an SCS thickness for the material
- **Export for SendCutSend** writes the upload file:
  - bent parts: STEP
  - flat parts: DXF in inches (`sheet.export_dxf units: inches, bend_lines: false, markings: false`)

**Data (decided in phase 2):** the plugin bundles a copy of the specs and catalog. `npm run update`
refreshes it, then `npm run build:plugin` makes a new zip to install over the old one. The plugin
doesn't read newer specs from a folder: that would add a second folder grant at install, and
rebuilding does the same job.

**Tests:**
- Rust unit tests for every check, run on recorded `sheet.flat_pattern` replies.
- Test parts made in a headless SolidCraft (`uvx solidcraft mcp` here, on Linux):
  - a good bracket in 5052 .040
  - a bracket with a short flange
  - a hole too close to an edge
  - a part too small
  - a bend angle over the maximum
- A last check on the laptop in the desktop app.

## Part 3: share on the SolidCraft Workshop

- Before publishing, check SCS's terms on redistributing their spec data.
- Credit them in the pack's `sources`.
- The Workshop (<https://workshop.solidcraft.io>, RFC 0017) indexes GitHub releases, so this repo
  would need to become public, or a separate public repo would hold the pack and plugin.

## Phases

1. Rule pack and update script; Lucas imports it. Usable right away. **Built**; see README.md.
2. Panel: material table, Apply to body, density. **Built** (plugin 0.1.0).
3. Check for SendCutSend and Export, with test parts. **Built** (plugin 0.2.0).
4. Workshop publishing, once the terms check is done.

## Later, not planned

- PEM hardware: SolidCraft has `sheet.hardware`; the SCS catalog lists 167 hardware items with hole
  sizes and the materials they fit. A check could compare them.
- Tapping and countersink checks from the same specs file.
