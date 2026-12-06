# Freeze Pan · 冰饼试杯训练台

A static, zero-build training bench for the **Freeze Pan** scenario: two
equal-mass brine charges at the same temperature are really frozen to −3 °C,
their ice–brine phases are exported, a non-dominated separation work order is
chosen under energy / salt / clean-water limits, the same Dune cake is carried
through save–reopen–separate, and three melt-cup stations share one sealed
cake.

## Run it

From the project root (the directory containing `index.html`):

```bash
python3 -m http.server 8000
# open http://localhost:8000 in an ordinary browser
```

ES modules are served as `text/javascript` by Python 3.11's http.server, so
the full flow and every PNG/CSV/JSON export work without a build step.

## Model (fixed by the training plate)

- Both original charges: total mass **10**; Dune salt **0.50**, Shoal salt **0.80**.
- Liquidus: **T = −40x**, where `x` is the mother-liquor salt mass fraction.
  Ice is pure water; all salt stays in the mother liquor. Display and exports
  always use the actual ice/liquid phases (Shoal at −3 forms no ice).
- First real chill: both charges go 0 → −3 once. Dune at −3 has
  ice `10/3`, brine `20/3`, brine fraction `3/40`; Shoal at −3 has ice `0`.
- Continued cooling detents: **−4, −5, −6, −7**.
  Energy per continued degree per raw-mass unit: **0.20** of the raw mass
  (mass 10 → sensible `2·ΔT`); each newly frozen pure-ice unit costs **2**.
- Screens:
  - **Gravity / Drain** (`drain`): retains `0.10 × pure ice mass` mother
    liquor, no extra energy.
  - **Press** (`press`): retains `0.04 × pure ice mass` mother liquor
    (“四个百分点”), extra energy **2**.
  - Entrained liquor is capped by the actual available brine
    (`min(ice·retention, liquid)`).
- Recovered clean water = pure ice + water in the actually retained mother
  liquor (`ice + motherLiquor − trappedSalt`).
- Cup hard line: each cup's measured salt fraction must be `≤ 0.006`.

## Canonical scenario (already walked and verified)

1. Mount **Dune** → real first chill to −3 → export temperature PNG
   (原温片), physical phase PNG (物相图), liquidus PNG, source/phase CSV and
   the signed source JSON.
2. Mount **Shoal** → real first chill to −3 → export its own sheets. The two
   −3 temperature PNGs are pixel-identical (same temperature) while the
   physical charts differ (Dune has ice, Shoal has none).
3. On another page reopen the saved Dune source; set limits
   **energy 16 · salt 0.006 · water 0**; the strict frontier is
   `[−4 press, −5 press, −6 press]`; adopt **−6 · Press**, run the chill,
   **save after cooling**, reopen that file, then separate.
   Result: work-order energy `44/3 ≈ 14.6667` (cooling `38/3` + press 2),
   retained liquor `4/15`, cake salt `3/520 ≈ 0.005769`, recovered water
   `517/75 ≈ 6.8933`; shared seal `FP-B5BF39FB`.
4. The infeasible order **energy 12 · salt 0.006 · water ≥ 6.8** yields
   `0` arrangements; the Dune first-chill archive still restores byte-for-byte
   (replayed and checksum-verified).
5. The default limits (18 / 0.014 / 0) self-select the max-water
   non-dominated order **−7 · Press** (energy `370/21 ≈ 17.619`, water
   `1033/140 ≈ 7.3786`, cake salt `7/1040 ≈ 0.006731`).
6. From the one `FP-B5BF39FB` seal:
   - **Even cups 匀融杯**: two cups each take ½ ice + ½ entrained liquor →
     both `3/520`, **Accepted**.
   - **Pockets first 夹液先出杯**: cup 1 takes 25% ice / 75% liquor
     (`9/560 ≈ 0.016071`, first failing cup), cup 2 takes the rest
     (`3/1520 ≈ 0.001974`) → **Rejected**, first failing cup recorded.
   - **Hooded cups 覆盖台**: cup 1 is the even cut (`3/520`); cup 2 stays
     covered with empty measurement columns and state `unread` → **Pending**.
   Each station saves its first cup; reopening the receiver JSON on another
   page replays every measured value (checksum + full state replay); tampered
   readings are rejected.

## Exports and ledgers

- `Download temperature PNG` — temperature-only sheet (amounts hidden).
- `Download phase PNG` — actual ice/brine mass chart.
- `Download liquidus PNG` — `T = −40x` diagram with the recorded points.
- `Export phase CSV` — per-stage phase masses and stage energy.
- `Export cake and runoff CSV` — cake balances and runoff salt/water.
- `Export energy & brine ledger CSV` — every real operation (load, first
  chill, order chill, separation), sensible/new-ice/screen energy, cake vs
  runoff brine balance, zero residuals, and separate first-chill /
  work-order / full-chain energy subtotals.
- `Save source` / `Download ice cake seal` / `Save receiver` — checksummed
  JSON archives that are replayed and verified on reopen.

## Verification

```bash
npm test                 # node --test unit/regression suites (35 tests)
node scripts/canonical-run.mjs          # full numeric chain + ledger reconciliation
node scripts/verify-downloads.mjs /tmp/fp-e2e/dl   # re-verify browser downloads
python3 verify/e2e_flow.py              # real Chromium walkthrough (95 checks)
```

The Playwright driver uses the bundled environment at
`/opt/pointwise-env` when present (set `PLAYWRIGHT_BROWSERS_PATH`
automatically). It drives the served app at `http://127.0.0.1:8000` and
performs real clicks, downloads and cross-page file reopen.

## Layout

```
index.html          single-page bench UI (all controls/exports)
pan.css             styling
src/stock.mjs       constants: charges, temperatures, screens, limits, stations
src/phase.mjs       liquidus equilibrium, stage energy, separation/entrainment
src/order.mjs       first chill, limit plans, non-dominated frontier, self-select
src/receiver.mjs    melt-cup cuts, per-cup salt, verdict, first failing cup
src/archive.mjs     checksummed pack/restore with deterministic replay verification
src/evidence.mjs    canvas painters, liquidus chart, CSV/ledger exporters
src/app.mjs         browser wiring and session charge/station ledgers
test/               node:test suites (seed suite + added bench-flow suite)
scripts/            canonical numeric run and downloaded-artifact verification
verify/             Playwright end-to-end walkthrough
```
