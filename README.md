# SendCutSend for SolidCraft

This project gives SolidCraft SendCutSend's materials and bending rules in two forms:

- **A rule pack**: a file of sheet metal rules you import into SolidCraft once.
- **A plugin**: a SendCutSend panel inside SolidCraft that applies a material to a body, checks a
  part against SendCutSend's limits, and writes the file to upload.

Both are built from SendCutSend's public specs and catalog files (see [PLAN.md](PLAN.md)). They
work with SolidCraft 0.53.

## The plugin

### Install

1. Download [`dist/sendcutsend-0.2.0.zip`](dist/).
2. In SolidCraft, open **Preferences › Plugins**, choose **Install plugin…**, and pick the zip.
3. The confirmation screen asks for two things:
   - **file commands**, for writing the upload files;
   - an **exports** folder: pick where the upload files should go, e.g.
     `Documents\SolidCraft\SendCutSend`.
4. Choose **Install**.

The **Sheet Metal** tab then gets three buttons: **panel** (opens the SendCutSend panel),
**check** and **export**. **apply** is there too, as a form that doesn't need the panel.

### The panel

- **Show**: which materials the table lists. You can choose:
  - **Bendable** (the default): the 56 materials and thicknesses SendCutSend bends
  - **All**: all 181 sheet materials
  - one material group: **Metals**, **Plastics**, **Composites**, **Wood and MDF**, or **Rubber and Gasket**

  The panel remembers your choice.
- **Material table**: thickness, gauge, K-factor, bend radius and density. Materials SendCutSend
  only cuts show "not bent" in the K column.
- **Apply to body…**: pick a row, then the body (the body selected in the view is filled in).
  - The material's rule (the same one the rule pack has) becomes the body's rule, so the sheet
    takes SendCutSend's thickness, K-factor and radius.
  - The body gets a physical material named `SCS <material>` with SendCutSend's density, so its
    weight is right.
  - A material SendCutSend doesn't bend gets only the physical material.
  - A solid body that isn't sheet metal yet gets the rule as the active rule, so **Convert to
    Sheet Metal** uses it.
- **Use for new sheet metal**: makes the selected row's rule the active rule.
- **Check body…** and **Export for SendCutSend…**: described below. Their results appear in the
  check table and the **Last action** line.

### What "Check" checks

The check unfolds the body. It finds the SendCutSend material to check against in this order:

1. the material you pick in the form;
2. the material whose SCS rule the body uses;
3. the body's `SCS …` physical material, matched at the body's thickness.

Each check row shows the value measured on your part next to SendCutSend's limit:

| Check | SendCutSend limit |
|---|---|
| Thickness | One of their stock thicknesses for the material (within 0.0015 in) |
| Bending | Whether they bend the material at all |
| Flat size (smallest / largest) | Bent parts: their bending min/max flat size. Flat parts: their cutting min/max part size (instant pricing). |
| Smallest hole | Minimum round hole diameter |
| Cut-out to edge | Minimum distance from any cut-out to the outside edge |
| Bend N angle | Their minimum and maximum bend angle |
| Bend N length | Maximum bend length |
| Bend N radius | Their one radius for the material (they don't do custom radii) |
| Bend N flange (flat) | Minimum flange before bending: the flat distance from the bend line to the edge |
| Bend N flange (formed) | Minimum flange after bending: the outside length of the formed flange |

How a few of these are measured:

- **Flat size** uses the flat pattern's bounding box. For a part drawn at an angle, that box is
  bigger than the true minimum rectangle.
- **Flange length** is measured on each side of the bend line, as far as the outline reaches
  across the bend's length. It stops at the next parallel bend. The shorter side is the one
  reported.

Not checked yet: features near bends, the space between bends in a U channel, hardware holes,
tapping and countersinks.

### Export for SendCutSend

Export writes the upload file to the exports folder you picked at install:

- a bent part becomes `<body>.step`, which SendCutSend unfolds themselves;
- a flat part becomes `<body>.dxf` in inches, with no bend lines or markings.

The check runs as part of the export, and the **Last action** line says whether the part passed.
Upload the file at [app.sendcutsend.com](https://app.sendcutsend.com/customer).

## The rule pack

[`packs/sendcutsend.sheet-rules.json`](packs/sendcutsend.sheet-rules.json) has one rule for every
material and thickness SendCutSend bends: 56 as of their 2026-12-01 specs.
- Rules are named like `SCS 5052 H32 Aluminum 0.040 in (18 ga)`.
- Each rule has SendCutSend's thickness, K-factor, bend radius and bend relief depth.

The plugin makes the same rules in a design as it needs them, so with the plugin installed you
don't need the pack. The pack is for using SCS rules without the plugin.

**Import it once:** in SolidCraft, open the Sheet Metal Rules manager, choose **Standard library →
Import pack…**, and pick the file. The rules join your personal rules, so every design offers them.

Your profile keeps at most 64 personal rules, and the pack has 56.

## Updating to SendCutSend's latest specs

```sh
npm run update            # download SendCutSend's specs and catalog, rebuild the pack and the plugin's data
npm test                  # generator tests
npm run check:solidcraft  # bend a test part with every rule in a SolidCraft without its window
npm run build:plugin      # build, check and test the plugin; writes dist/sendcutsend-<version>.zip
```

- `update` saves both files in `data/`, so changes show in Git, and lists changed rules in
  `packs/CHANGES.md`.
- Before rebuilding a plugin you'll release, raise `PLUGIN_VERSION` in
  `scripts/plugin-manifest.mjs`. Then install the new zip over the old one.
- SolidCraft's pack import skips any rule whose name you already have. To pick up changed values,
  first delete the personal rules listed in `CHANGES.md`, then import the new pack.
- The plugin updates a design's SCS rule whenever you apply or use it again.

`check:solidcraft` checks each rule in a real SolidCraft. For each rule it creates the rule, bends
a 2 in × 1 in L-bracket, and checks that the flat length equals the outside leg lengths less the
bend deduction from the rule's K-factor and radius.

## Where SendCutSend's own numbers disagree

For most rules, the K-factor and bend radius give SendCutSend's published bend deduction to within
0.004 in. Three don't (specs of 2026-12-01):

| SKU | Published | From K-factor and radius |
|---|---|---|
| Brass 0.187 in | 0.324 in | 0.303 in |
| Brass 0.250 in | 0.424 in | 0.407 in |
| Copper 0.032 in | 0.081 in | 0.069 in |

- The pack and the plugin keep SendCutSend's K-factor and radius, which are the values they tell CAD
  users to enter.
- Uploading a bent STEP, SendCutSend unfolds it themselves.
- Uploading a DXF flat pattern in these three materials, the flat may be off by that much per bend;
  confirm with SendCutSend.

`npm run update` reports any such disagreement again.

## Developing

Layout:

| Path | What it is |
|---|---|
| `scripts/` | Node scripts: pack and data generators, manifest generator, build, checks |
| `plugin/sendcutsend-src/` | The plugin's Rust crate. `src/data.rs` holds the materials, `src/check.rs` the checks, `src/lib.rs` the SolidCraft glue. `wit/plugin.wit` is copied from SolidCraft v0.53.0, and `data/materials.json` is generated. |
| `plugin/sendcutsend/` | The package: the generated `plugin.json`, the built `sendcutsend.wasm`, and `tests/` (cases and test designs for `solidcraft-cli plugin test`) |
| `plugin/fixtures/` | The scripts that made the test designs: `solidcraft-cli run plugin/fixtures/<name>.json --save plugin/sendcutsend/tests/<name>.sc` |

Requirements:
- Node 22 or newer
- Rust with the `wasm32-unknown-unknown` target
- [`wasm-tools`](https://github.com/bytecodealliance/wasm-tools)
- `solidcraft-cli`: set `SOLIDCRAFT_CLI`, have it on PATH, or run `uvx solidcraft --version` once

The Rust unit tests run natively with `cargo test` in `plugin/sendcutsend-src`.
