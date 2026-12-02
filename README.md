# SendCutSend for SolidCraft

SendCutSend's materials and bending rules as a SolidCraft sheet metal rule pack. A SolidCraft panel
that applies them and checks a part against SendCutSend's limits before upload comes next; see
[PLAN.md](PLAN.md).

## The rule pack

[`packs/sendcutsend.sheet-rules.json`](packs/sendcutsend.sheet-rules.json) has one rule for every
material and thickness SendCutSend bends: 56 as of their 2026-12-01 specs.
- Rules are named like `SCS 5052 H32 Aluminum 0.040 in (18 ga)`.
- Each rule has SendCutSend's thickness, K-factor, bend radius and bend relief depth.

**Import it once:** in SolidCraft, open the Sheet Metal Rules manager, choose **Standard library →
Import pack…**, and pick the file. The rules join your personal rules, so every design offers them.
Pick the matching SCS rule before the first flange.

Not in a rule: minimum flange length, bend angle limits, maximum bend length and part size limits.
Check those against [SendCutSend's bending guidelines](https://sendcutsend.com/services/cnc-bending/#guidelines)
until the panel's check exists.

## Updating

```sh
npm run update            # download SendCutSend's current specs and rebuild the pack
npm test                  # generator tests
npm run check:solidcraft  # bend a test part with every rule in a headless SolidCraft
```

`update` saves the specs in `data/sendcutsend-specs.json`, so changes show in Git. It also lists
what changed in `packs/CHANGES.md`.

SolidCraft's import skips any rule whose name you already have. To pick up changed values, first
delete the personal rules listed in `CHANGES.md`, then import the new pack.

`check:solidcraft` checks each rule in a real SolidCraft. It needs `solidcraft-cli` (set
`SOLIDCRAFT_CLI`, have it on PATH, or run `uvx solidcraft --version` once to download it). For each
rule it creates the rule, bends a 2 in × 1 in L-bracket, and checks that the flat length equals the
outside leg lengths less the bend deduction from the rule's K-factor and radius.

## Where SendCutSend's own numbers disagree

For most rules, the K-factor and bend radius give SendCutSend's published bend deduction to within
0.004 in. Three don't (specs of 2026-12-01):

| SKU | Published | From K-factor and radius |
|---|---|---|
| Brass 0.187 in | 0.324 in | 0.303 in |
| Brass 0.250 in | 0.424 in | 0.407 in |
| Copper 0.032 in | 0.081 in | 0.069 in |

- SolidCraft's pack format can't carry a bend deduction, so the pack keeps SendCutSend's K-factor and
  radius. These are the values they tell CAD users to enter.
- Uploading a bent STEP, SendCutSend unfolds it themselves.
- Uploading a DXF flat pattern in these three materials, the flat may be off by that much per bend;
  confirm with SendCutSend.

`npm run update` reports any such disagreement again.

## Requirements

Node 22 or newer. No dependencies.
