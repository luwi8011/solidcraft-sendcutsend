# SendCutSend for SolidCraft

This project gives [SolidCraft](https://solidcraft.io) SendCutSend's materials and bending rules in
two forms:

- **A plugin**: a SendCutSend panel inside SolidCraft that applies a material to a body, checks a
  part against SendCutSend's limits, and writes the file to upload.
- **A rule pack**: a file of sheet metal rules you import into SolidCraft once.

Both are built from SendCutSend's public specs and catalog files (see [PLAN.md](PLAN.md)). They
work with SolidCraft 0.53 or newer.

This is an early (0.x) version. It is tested in automated tests, but not yet on many machines.

![The SendCutSend workspace: the material table beside a sheet metal bracket](docs/screenshots/workspace.png)

## Download

- **Plugin:** [sendcutsend.zip](https://github.com/luwi8011/solidcraft-sendcutsend/releases/latest/download/sendcutsend.zip)
- **Rule pack:** [sendcutsend.sheet-rules.json](https://github.com/luwi8011/solidcraft-sendcutsend/releases/latest/download/sendcutsend.sheet-rules.json)

All releases: <https://github.com/luwi8011/solidcraft-sendcutsend/releases>

Also on the [SolidCraft Workshop](https://workshop.solidcraft.io/plugin/luwi8011/sendcutsend).

The plugin is a WebAssembly file that runs inside SolidCraft, so it isn't a Windows program and
Windows SmartScreen doesn't apply to it. It is not code-signed; SolidCraft shows what it asks for
(file commands and one exports folder) before you install.

## The plugin

### Install

Any of these:

- **From the Workshop:** on the [Workshop page](https://workshop.solidcraft.io/plugin/luwi8011/sendcutsend),
  click **Open in SolidCraft**. The install screen shows it as **Unverified**: listed after the
  Workshop's automatic checks, not reviewed by the SolidCraft team.
- **From the zip:** download
  [`sendcutsend.zip`](https://github.com/luwi8011/solidcraft-sendcutsend/releases/latest/download/sendcutsend.zip),
  then in SolidCraft open **Preferences › Plugins**, choose **Install plugin…**, and pick the zip.
- **From GitHub:** in **Preferences › Plugins** choose **Install from URL…**, enter
  `luwi8011/solidcraft-sendcutsend` and choose **Review package**. The install screen then says
  "Not in the Workshop, not reviewed": that's a warning SolidCraft shows for every GitHub install,
  not a refusal.

Then, on the confirmation screen, which asks for two things:

- **file commands**, for writing the upload files;
- an **exports** folder: pick where the upload files should go, e.g.
  `Documents\SolidCraft\SendCutSend`.

Choose **Install**; it stays greyed out until the exports folder is filled in. SolidCraft checks
this repo's latest release at start and once a day, and shows **Update to …** on the plugin's card
(0.3.4 and later, however it was installed).

Where to find it:

- **SendCutSend workspace**: pick it in the workspace switcher (beside Design and Render). It opens
  the SendCutSend panel with the table already filled, keeps the browser, and has a ribbon tab
  with **Apply material**, **Materials panel**, **Check part** and **Export for SendCutSend**.
- **Model** tab, **Plugins** group: one **SendCutSend** button whose drop-down lists the same four.

**Materials panel** opens the panel from Design, and reopens it after you close it; **Apply
material** is a form that doesn't need it.

### The panel

![Apply material: the form opens with the selected row's material and thickness](docs/screenshots/apply-dialog.png)

- **Show**: which materials the table lists. You can choose:
  - **Bendable** (the default): the 56 materials and thicknesses SendCutSend bends
  - **All**: all 181 sheet materials
  - a metal family: **Aluminum**, **Brass**, **Copper**, **Stainless Steel**, **Steel**, **Titanium**
  - another material group: **Plastics**, **Composites**, **Wood and MDF**, or **Rubber and Gasket**
- **Sort**: **Material** (the default) keeps each family together, aluminums first, then each
  material's thicknesses thinnest first. **Thickness** lists everything thinnest first.

  The panel remembers both choices.
- **Material table**: the material and its thickness in inches with the gauge, e.g.
  "0.063 in (14 ga)". Thicknesses SendCutSend only cuts say "(not bent)". If the table is cut off,
  drag the panel's bottom edge down.
- **Apply…**: select a row, then click **Apply…** (or double-click the row). The form opens with
  that material and thickness, and the body selected in the view. In the form, **Material** lists
  each material once, by family ("(cut only)" when SendCutSend doesn't bend any of its
  thicknesses), and **Thickness** lists that material's thicknesses, thinnest first.
  - The material's rule (the same one the rule pack has) becomes the body's rule, so the sheet
    takes SendCutSend's thickness, K-factor and radius.
  - The body gets a physical material named `SCS <material>`, which carries three things:
    - SendCutSend's density, so the body's weight is right;
    - a matching look from SolidCraft's appearance library, e.g. satin aluminum, satin stainless,
      clear for clear plastics, or a plain colour where the library has nothing that fits;
    - an engineering card with SendCutSend's figures, shown under **Physical Material ›
      Properties**: elastic modulus and Poisson's ratio, ultimate tensile, yield and shear
      strength, and thermal conductivity, all converted to SI.
  - Where SendCutSend lists a range, the card keeps the lower bound for strengths and the middle
    for modulus and conductivity, and its note says so. Values SendCutSend doesn't give, or gives
    in a form the plugin can't read, are left out rather than guessed.
  - All thicknesses of one material share one `SCS <material>` physical material. Applying another
    thickness brings that material up to date, as does applying a material a 0.2.0 plugin made.
  - A look painted directly on the body or its faces still shows over the material's look.
  - A material SendCutSend doesn't bend gets only the physical material.
  - A solid body that isn't sheet metal yet gets the rule as the active rule, so **Convert to
    Sheet Metal** uses it.
- **Make default rule**: makes the selected row's rule the active rule, so new sheet metal uses it.
- **Check…** and **Export…**: described below. The **Last action** line sums up the result,
  and the **Checks** tab lists every check.
- **Refresh** fills the table. In the Design workspace the panel starts empty (SolidCraft 0.53
  runs no plugin code when it appears there); the SendCutSend workspace, Apply, Check and Export
  fill it by themselves.

### What "Check" checks

![The Checks tab after checking the bracket against 5052 H32 Aluminum](docs/screenshots/checks.png)

The check unfolds the body. It finds the SendCutSend material to check against in this order:

1. the material and thickness you pick in the form (**Check against**, then **Thickness**);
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
  `scripts/plugin-manifest.mjs` and `version` in `package.json` (they must match). Then install
  the new zip over the old one.
- SolidCraft's pack import skips any rule whose name you already have. To pick up changed values,
  first delete the personal rules listed in `CHANGES.md`, then import the new pack.
- The plugin updates a design's SCS rule whenever you apply or use it again.

`check:solidcraft` checks each rule in a real SolidCraft. For each rule it creates the rule, bends
a 2 in × 1 in L-bracket, and checks that the flat length equals the outside leg lengths less the
bend deduction from the rule's K-factor and radius.

## Releasing

```sh
ws-publish -m "…"         # commit and push first: the release step refuses unpushed work
npm run release           # build the plugin, check the zip, create the GitHub release
```

`scripts/release.mjs` builds the plugin and checks that the zip's `plugin.json` has the same
version as `package.json`. It then runs `gh release create v<version>` with two files:

- `sendcutsend.zip`, the plugin;
- `sendcutsend.sheet-rules.json`, the rule pack.

The names are fixed, because the download links above and SolidCraft's *Install from GitHub*
depend on them. The release must hold exactly one `.zip`, which is why the pack stays a `.json`.
Add `-- --dry-run` to print the `gh` command instead, or `-- --skip-build` to reuse the built zip.
A tag can be released once; for a fix, raise the version.

## Data and credits

The materials, thicknesses, K-factors, bend radii, limits and densities all come from
[SendCutSend](https://sendcutsend.com)'s public engineering specs and catalog files
(`app.sendcutsend.com/sendcutsend-specs.json` and `sendcutsend-catalog.json`), which SendCutSend
publishes for design validation. The copies in `data/` and in the plugin are from their specs of
2026-12-01.

- The data belongs to SendCutSend and may be out of date: they change it, and this project only
  knows the copy it was built from. Re-run `npm run update` for newer specs, or check
  [sendcutsend.com](https://sendcutsend.com) before ordering.
- The plugin never contacts SendCutSend: it has no network access, and everything it uses is
  bundled. You upload your file yourself at app.sendcutsend.com.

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
| `plugin/sendcutsend-src/` | The plugin's Rust crate. `src/data.rs` holds the materials, `src/check.rs` the checks, `src/lib.rs` the SolidCraft glue. `wit/plugin.wit` is copied from SolidCraft v0.53.0. `data/materials.json` and `data/table.rs` (the panel's rows, compiled in) are generated. |
| `plugin/sendcutsend/` | The package: the generated `plugin.json`, the built `sendcutsend.wasm`, and `tests/` (cases and test designs for `solidcraft-cli plugin test`) |
| `plugin/fixtures/` | The scripts that made the test designs: `solidcraft-cli run plugin/fixtures/<name>.json --save plugin/sendcutsend/tests/<name>.sc` |

Requirements:
- Node 22 or newer
- Rust with the `wasm32-unknown-unknown` target
- [`wasm-tools`](https://github.com/bytecodealliance/wasm-tools)
- `solidcraft-cli`: set `SOLIDCRAFT_CLI`, have it on PATH, or run `uvx solidcraft --version` once

The Rust unit tests run natively with `cargo test` in `plugin/sendcutsend-src`.
`npm run build:plugin` also fails if listing all materials would cost more than 1,000,000 fuel:
that is SolidCraft's cap for the workspace's on-enter hook, which fills the table.

Scripts and agents calling `sendcutsend.apply` or `sendcutsend.check` with a material pass both
`kind` (the material name, e.g. `"5052 H32 Aluminum"`) and `material` (the SKU, e.g. `"ALU-040"`):
the thickness choices depend on `kind`, so SolidCraft refuses a SKU without it.

## License and non-affiliation

MIT: see [LICENSE](LICENSE). Copyright (c) 2026 Lucas Wilson.

This project is independent. It is not affiliated with or endorsed by SendCutSend or by Tangency
Labs, the makers of SolidCraft. SendCutSend and SolidCraft are trademarks of their owners.
