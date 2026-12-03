# Handoff: SendCutSend for SolidCraft (2026-12-03, v0.3.4 released; laptop still on 0.3.2 until Lucas reinstalls)

Read first: [README.md](README.md) (usage, build, releasing, data), [PLAN.md](PLAN.md) (phases, decisions),
`/config/workspace/AGENTS.md` (section "SolidCraft add-ons", tools list), `/config/workspace/cad/README.md`
(how omp reaches SolidCraft on Lucas's laptop).

## Goal

A SolidCraft 0.53 plugin + rule pack. It gives Lucas SendCutSend's (SCS) sheet materials and bending rules,
checks a part against SCS limits, and exports the upload file (STEP if bent, DXF in inches if flat).
The repo is public (MIT, `luwi8011/solidcraft-sendcutsend`) with GitHub Releases.
Sister project `solidcraft-mcmaster/` belongs to another session. Don't touch it.

## State: done and verified

- **v0.3.2 is the GitHub "latest" release** (`main` = `work` = 44b29f4). Everything below passed:
  `npm test` (14), `cargo test` (10), `plugin test` (28/28), `check:solidcraft` (56 rules, 57 materials),
  and the hook fuel guard.
- **What's in it:**
  - **Panel:**
    - **Show**: Bendable / All / Aluminum / Brass / Copper / Stainless Steel / Steel / Titanium /
      Plastics / Composites / Wood and MDF / Rubber and Gasket.
    - **Sort**: Material (families together) or Thickness (thinnest first). Both are saved per user.
    - Two button rows: Apply… / Make default rule, then Check… / Export… / Refresh.
    - A *Last action* line, then tabs **Materials** | **Checks**.
    - The table has only Material + Thickness ("0.063 in (14 ga)", "(not bent)").
    - Apply, Check and Export also refill the table. A hint above it reads "Empty? Click Refresh."
    - Panel buttons pass the viewport's selected body into the form.
  - **Dialogs (Apply, Check):** two steps, `kind` (material name; Check also offers `auto`) and then
    `material` (SKU). The SKU options are conditional on `kind` (`x-solidcraft-when`) and shared through
    the top-level `$defs.thickness`.
  - **Ribbon:**
    - Model › Plugins has one "SendCutSend" drop-down (`ribbon_groups`).
    - The Sheet Metal tab buttons (Materials, Check, Export, Apply) were removed in 0.3.3 at Lucas's request; the
      Model › Plugins drop-down covers them, and its **Materials panel** reopens a closed panel.
    - A **SendCutSend workspace** with its own ribbon tab, the panel on the right, and the browser kept.
      Its on-enter hook (`refresh`) fills the table.
  - **Physical material** `SCS <name>`: density, a look, and an engineering card.
- **Visually verified** with screenshots on the Windows VM (`win11-kinect`, SolidCraft 0.53 portable in
  `C:\Users\lucas\scs-test`, Lucas logged in):
  - the workspace;
  - the Sort switch;
  - the two-step dialog prefilled from a table row;
  - Apply → "SCS G90 Galvanized 0.059 in (16 ga)";
  - Check results in the Checks tab.
- **Laptop (`cad-laptop`):** 0.3.2 is installed and live. On 2026-12-03 the dirty "Untitled" design was saved as
  `C:\Users\lucas\Documents\SolidCraft\Untitled-2026-12-03.sc` (Lucas's choice), SolidCraft was restarted, and both
  designs were reopened; the `refresh` entry answers with the 0.3.2 fields (`filter`, `sort`). Exports folder:
  `C:\Users\lucas\Documents\SolidCraft\SendCutSend`; updates come from the repo.

## Next steps

1. ~~Laptop restart~~ done 2026-12-03.
2. **Open polish** (only if Lucas asks):
   - dialog headers show the plugin's long description (0.53 has no per-entry description);
   - buttons use the generic plug icon (`x-solidcraft-icon` SVGs are possible);
   - the Material column truncates long names in a narrow card.
3. **Workshop:** listed as **Unverified** at https://workshop.solidcraft.io/plugin/luwi8011/sendcutsend (Lucas
   listed it 2026-12-03, v0.3.2). Auto-refresh lists each new GitHub release within about 30 minutes;
   0.3.3 was never listed because `solidcraft-workshop.json` named images as release `asset`s that
   `release.mjs` doesn't attach. Since 0.3.4 the images are repo `path`s. The **Community** badge needs a
   review by the SolidCraft team; the site has no request button. Ask in their Discord
   (https://discord.gg/FtU4NQNVDH) or a `tangency-labs/workshop-docs` issue. Only Lucas can do that.
   On the Win11 VM (2026-12-03), `solidcraft.exe --open-url solidcraft://workshop/plugin/luwi8011/sendcutsend`
   showed "Install plugin from the Workshop" (Tier Unverified) with an enabled Install button. A URL install
   (`plugin.install {url, dry_run}`) passed too.
4. Since 0.3.4 the manifest has `updates.github`, so SolidCraft shows **Update to …** on the plugin card however
   it was installed. Earlier zip installs had no update source, which is why Lucas saw no Update button.

## Key files

| Path | What |
|---|---|
| `scripts/plugin-data.mjs` | specs + catalog → `materials.json`; `byMaterial`/`byThickness`/`thicknessLabel`; `toPanelTable` → `data/table.rs` |
| `scripts/make-pack.mjs` | Writes the rule pack, `materials.json` and `table.rs` (`npm run build`) |
| `scripts/plugin-manifest.mjs` | `PLUGIN_VERSION` (= package.json + Cargo.toml version), `FILTERS`/`SORTS`, entries, `$defs`, `placed()` labels, panel layout |
| `scripts/build-plugin.mjs` | cargo → wasm-tools → plugin check/test → hook fuel guard → `dist/sendcutsend-<v>.zip` (writes compact plugin.json) |
| `scripts/release.mjs` | `npm run release` (gh release with fixed asset names `sendcutsend.zip`, `sendcutsend.sheet-rules.json`) |
| `plugin/sendcutsend-src/src/lib.rs` | Entries, `show()`, `describe()` (must equal manifest `runtime.ui`), `with_selected_body`, `refill` |
| `plugin/sendcutsend-src/src/data.rs` | `Row`, `rows(filter, sort)`, `FILTERS`/`SORTS` (must match the manifest), `name_of`, `selected_body` |
| `plugin/sendcutsend/tests/*.json` | plugin test cases (apply/check with a material pass `kind` too) |

## Commands (project root)

```sh
export PATH=/config/.local/node/bin:$PATH
Z=/config/.local/share/zig; export CC=$Z/zig-cc CXX=$Z/zig-c++ AR=$Z/zig-ar CARGO_TARGET_X86_64_UNKNOWN_LINUX_GNU_LINKER=$Z/zig-cc CARGO_BUILD_JOBS=2
npm test; (cd plugin/sendcutsend-src && cargo test -q); npm run check:solidcraft
memrun -- npm run build:plugin
ws-publish -m "…" && npm run release && git push origin HEAD:main   # release needs Lucas's OK (public)
```

Fuel per entry: `RUST_LOG=debug /config/.cache/solidcraft/cli/0.53.0/solidcraft-cli plugin test <folder>`
→ the `fuel_consumed=` log lines.

## Decisions and Lucas's preferences

- He picks sheet by **material and thickness**. Hide K-factor, radius, density and gauge columns.
- He wants families grouped and sorting by thickness.
- He is not a software engineer: use plain wording, recommend one option, and ask before public or outward actions.
  He approved releasing 0.3.0, and the 0.3.x fixes were released as follow-ups he asked for.
- Bend values: K-factor + SCS "effective bend radius". Brass .187/.250 and Copper .032 disagree with SCS's
  published deductions (README documents it). Specs are bundled; refresh with `npm run update` + a rebuild.
- Rule names: `SCS <name> <thickness> in (<gauge> ga)`. One physical material per SCS name.

## Gotchas (learned the hard way)

- **Workspace hooks get at most 1,000,000 fuel.**
  - Parsing `materials.json` alone costs 10–30M, which is why the panel rows are compiled in (`table.rs`).
  - wit-bindgen runs with `ownership: Borrowing` (`ValueParam` as `Cell`), and all cell paths share one string.
  - Each allocation costs about 600 fuel. `build-plugin.mjs` fails if listing all 181 rows exceeds 1M.
- **SolidCraft 0.53 ignores the schema `title`.**
  - Sheet Metal buttons use the ribbon slot `label`.
  - Drop-downs, the workspace ribbon and menus use the `menu` slot name.
- **`forms::open` from the plugin clears the selection picks.** Pass the `body` value yourself; ribbon-opened forms prefill natively.
- **A table takes the panel's remaining height.** Anything placed below it goes out of view.
- **The panel card is as wide as its widest row.** On a 1280-px screen a wide card runs past the window, so keep rows short.
- **0.53 runs no plugin code when a panel appears in Design.** The table stays empty until a button runs.
- **plugin.json is capped at 64 KiB as written.** It's written compact now (about 33 KB).
- **Updating a plugin with workspace panels needs a SolidCraft restart** before the change shows.
- **Rust build:**
  - It needs the zig env above.
  - Target `wasm32-unknown-unknown`, then `wasm-tools component new`.
  - `check` must be `effect: edit` (`sheet.flat_pattern` counts as an edit).
- **Testing on Windows:**
  - SolidCraft started over SSH runs in session 0: screenshots fail and clicks inside plugin forms don't register.
  - To get a working window on win11-kinect (only while Lucas is logged in), use a scheduled task with
    `-LogonType Interactive` running a `.cmd` that sets `SOLIDCRAFT_CONTROL_TOKEN=<64 hex>` and starts
    `solidcraft.exe --control 27878`. icacls can't write the token file there.
  - Tunnel `ssh -N -L 27878:127.0.0.1:27878 win11-kinect`; talk JSON lines with a `"token"` on each request.
  - Clean up afterwards: delete the `scs-gui` task and quit the app.
- **Laptop:**
  - Shell is cmd, not PowerShell.
  - The token is in `%LOCALAPPDATA%\SolidCraft\control\27878.token`.
  - Its window often presents no frames over SSH (no screenshots or clicks). Only control-channel reads work.
  - Never close or restart his app while a design is dirty (`ui.documents`).
  - To restart SolidCraft in his desktop session: `app.quit` over the control channel (only when no design is
    dirty), then a `schtasks /IT` task running a `.cmd` that `start`s `solidcraft.exe <design.sc>`. The laptop is often
    on battery, and schtasks tasks default to "AC power only" (they sit in *Queued*): set
    `New-ScheduledTaskSettingsSet -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries` before running. Delete the task after.
  - Easiest control from here: `o2ctl mcp mount solidcraft -- ssh -o BatchMode=yes cad-laptop "solidcraft-cli mcp --compact --allow-any-path"`,
    then `call_command` (`document.list`, `plugin.list`, `file.save_as`, `doc.open` with `new_tab`).
- **Hashline edits:** a range that ends right before a line repeated in the body is refused. Split big multi-hunk edits on `lib.rs`.
