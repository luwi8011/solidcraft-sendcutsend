# Handoff: SendCutSend for SolidCraft (2026-12-02)

Read first: [README.md](README.md) (usage, build, releasing, data), [PLAN.md](PLAN.md) (phases, decisions),
workspace notes in `/config/workspace/AGENTS.md` (section "SolidCraft add-ons", tools list) and
`/config/workspace/cad/README.md` (how omp reaches SolidCraft on Lucas's laptop).

## Goal

A SolidCraft (0.53) plugin plus rule pack that gives Lucas SendCutSend's (SCS) materials and bending
rules, checks parts against SCS's limits, and exports the upload file. Sister project
`/config/workspace/solidcraft-mcmaster/` (McMaster companion Electron window) is separate: this chat
only wrote its PLAN.md; another session has since added code there. Don't touch it from here
unless asked.

## State

Done and verified in a headless SolidCraft (`solidcraft-cli` 0.53.0), not yet in the desktop app:
- Phase 1, rule pack: `packs/sendcutsend.sheet-rules.json`, 56 rules. `npm run check:solidcraft` checks
  all 56 rules unfold to SCS's bend math, and all 57 physical materials take their look and card.
- Phase 2, panel plugin: material table with filter (saved per user), Apply to body, Use for new sheet metal.
- Phase 3: Check body (flat size, holes, hole to edge, bend angle/length/radius, flange flat/formed,
  thickness, bendability) and Export (STEP if bent, DXF in inches if flat) to a granted `exports` folder.
- Plugin 0.3.0 (this session's last code change): the `SCS <material>` physical material now gets:
  - a look from SolidCraft's appearance library, or a colour where nothing fits;
  - a schema-1 engineering card: density, E and ν, tensile/yield/shear strength, thermal conductivity.
  - Verified with 14 node tests, 9 Rust tests and 25/25 `plugin test` cases.
  - Checked by hand: an applied body resolves to "Aluminum - Satin PBR" with all 6 card property types.
  - A look painted on the body itself still wins over the material's look (checked).
- Pushed to branch `work` (commit baa15e8). `dist/sendcutsend-0.3.0.zip` is built.

Changes made by another session in parallel (adapted to, not ours):
- The repo is now **public**, MIT-licensed, with `scripts/release.mjs` (`npm run release`, see README
  "Releasing").
- GitHub release **v0.2.0** is published and is "latest".
- `package.json` version must equal `PLUGIN_VERSION` in `scripts/plugin-manifest.mjs`. Both are 0.3.0 now.
- PLAN.md Part 3 has a terms check (done). Phase 4 (Workshop) waits for Lucas to sign in at
  workshop.solidcraft.io with GitHub and submit the repo.

## Open question to Lucas (asked, no answer yet)

The last thing offered, before releasing 0.3.0 (about an hour of work):
1. **ribbon_groups**: one "SendCutSend" ribbon button with a drop-down. Today there are four buttons
   labelled with the entry names `panel`, `apply`, `check`, `export`.
2. **A plugin workspace "SendCutSend"**: picking it shows the panel at once, keeping the built-in
   `browser` panel, and an `on-enter` read entry fills the table. Docs: `_upstream/solidcraft/docs/plugins.md`,
   sections "Grouping ribbon buttons" and "Plugin workspaces".

Background: a ribbon click always opens the entry's dialog first (no plugin code runs on the click). So
opening the panel today takes two clicks: `panel`, then Run.

## Next steps

1. Ask or confirm with Lucas whether to add 1 and 2. If yes:
   - add them to `scripts/plugin-manifest.mjs` (`runtime.ribbon_groups`, `runtime.ui.workspaces`);
   - mirror them in `describe()` in `plugin/sendcutsend-src/src/lib.rs` (the manifest `ui` must equal it);
   - add an `on-enter` entry plus a test case;
   - rebuild.
2. Release v0.3.0 **only when Lucas says so**: `ws-publish -m …` then `npm run release`. Public-facing,
   so it needs his OK.
3. When the laptop is reachable (`ssh cad-laptop`; it was offline all session):
   - copy the zip to the laptop, or have Lucas install from the GitHub release;
   - test in the desktop app the parts headless can't exercise: Apply/Check/Export forms (`forms::open` fails
     headless with `interactive_required`), the panel layout, the install prompt for the exports folder
     and file commands.
4. Phase 4 Workshop after Lucas signs in. Later ideas (PEM hardware, tapping/countersink checks): PLAN.md.

## Key files

| Path | What |
|---|---|
| `scripts/pack.mjs`, `scripts/make-pack.mjs` | Rule pack generator; `make-pack` also writes the plugin data |
| `scripts/plugin-data.mjs` | specs + catalog → `plugin/sendcutsend-src/data/materials.json` (bend/cut limits, `look`, `physical_card`) |
| `scripts/plugin-manifest.mjs` | Generates `plugin/sendcutsend/plugin.json`; `PLUGIN_VERSION` |
| `scripts/build-plugin.mjs` | cargo → wasm-tools → `plugin check` → `plugin test --require-cases` → `dist/sendcutsend-<v>.zip` |
| `scripts/check-in-solidcraft.mjs` | Headless check of every rule and physical material |
| `plugin/sendcutsend-src/src/{data,check,lib}.rs` | Materials, the check math, the SolidCraft glue (panel, entries) |
| `plugin/sendcutsend/tests/*.json, *.sc` | plugin test cases; `plugin/fixtures/*.json` are the scripts that made the `.sc` designs |
| `data/sendcutsend-{specs,catalog}.json` | Committed snapshots of SCS's public files (2026-12-01) |

## Commands (run from the project root)

```sh
export PATH=/config/.local/node/bin:$PATH
Z=/config/.local/share/zig; export CC=$Z/zig-cc CXX=$Z/zig-c++ AR=$Z/zig-ar CARGO_TARGET_X86_64_UNKNOWN_LINUX_GNU_LINKER=$Z/zig-cc CARGO_BUILD_JOBS=2
npm test                    # node tests (generators)
(cd plugin/sendcutsend-src && cargo test -q)   # Rust unit tests, native
npm run check:solidcraft    # rules + physical materials in headless SolidCraft
npm run build:plugin        # build + plugin check + plugin test, writes the zip
ws-publish -m "…"           # commit + push (branch work)
```

`solidcraft-cli` is `/config/.cache/solidcraft/cli/0.53.0/solidcraft-cli`, downloaded by
`uvx solidcraft --version`. `wasm-tools` is in `/config/.local/bin`. One-off command:
`echo '{"commands":[…]}' | solidcraft-cli run - --in design.sc --results --quiet`.

## Decisions and Lucas's preferences

- **Bend values:** K-factor + SCS "effective bend radius" (the pack format can't hold a bend deduction).
  Three SKUs (Brass .187/.250, Copper .032) disagree with SCS's own published deduction, documented in the README.
- **Specs data:** bundled in the plugin, refreshed by `npm run update` + a rebuild. No folder grant for newer specs.
- **Rule names:** `SCS <name> <thickness> in (<gauge> ga)`, the same in the pack and the plugin.
- **Physical materials:** one per SCS name, `SCS <name>`, shared across thicknesses. The last thickness applied wins.
- **Card values:** strength ranges use the lower bound, E and conductivity the middle. Unreadable values are left out.
- **What SCS doesn't do:** 6061-T6 and other non-bent materials get no rule. SCS has no quote/order API.
- **McMaster:** Lucas chose a companion window (Electron, Windows + Linux), not an embedded browser in SolidCraft.
- Lucas is not a software engineer: plain wording, recommend one option, ask before public or outward actions.

## Gotchas

- **Rust build:** needs the zig linker env (above) or build scripts fail with "No such file".
  Build wasm for `wasm32-unknown-unknown` (not WASI), then run `wasm-tools component new`.
- **Effects:**
  - `sheet.flat_pattern` counts as an edit command, so `check` must be `effect: edit`.
  - `forms::open` fails headless; test cases expect that error.
- **Plugin commands:** `plugin.run` needs `path` = the installed folder plus `approval` (not `id`). Install headless with
  `--plugins-dir`, `SOLIDCRAFT_SETTINGS_DIR` and `--keep-plugin-approvals` (dry-run first for the approval hash).
- **SolidCraft facts:**
  - Its pack import skips rules whose names already exist.
  - Profiles hold at most 64 personal rules (the pack has 56).
  - `material.create` accepts both legacy and starter (`Metal - …`) appearance names.
- **SCS data oddity:** 304 stainless shear modulus is "11.5 ksi"; it isn't used.
- **Editing:** the hashline edit tool sometimes refuses big multi-hunk edits on `lib.rs`; split them.
