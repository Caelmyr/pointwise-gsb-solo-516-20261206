#!/usr/bin/env node
// Canonical Freeze Pan run for the GSB solo brief.
// Executes every real operation from the prompt, reconciles the ledgers,
// and writes exported CSV/JSON artifacts under /tmp/fp-run.
import assert from 'node:assert/strict';
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { charge, mass } from '../src/stock.mjs';
import { equilibrium } from '../src/phase.mjs';
import {
  adopt, coolSelected, firstChill, plans, recommend, selfSelect,
  splitSelected, start, updateLimits,
} from '../src/order.mjs';
import { fillCup, firstFailure, mount, verdict } from '../src/receiver.mjs';
import { makeSeal, pack, restore } from '../src/archive.mjs';
import { ledgerCsv, receiptCsv, sourceCsv, splitCsv } from '../src/evidence.mjs';

const out = '/tmp/fp-run';
mkdirSync(out, { recursive: true });
const close = (a, b, eps = 1e-9) => assert.ok(Math.abs(a - b) < eps, `${a} ~= ${b}`);
const report = { steps: [], artifacts: [] };
const log = (name, detail) => { report.steps.push({ name, detail }); console.log(`✓ ${name}`, JSON.stringify(detail)); };

function saveArtifact(name, content) {
  const path = join(out, name);
  writeFileSync(path, content);
  report.artifacts.push(path);
}

// ---------- 1. Two equal-mass charges at the same temperature ----------
const dune0 = firstChill(start('dune'));
const shoal0 = firstChill(start('shoal'));
assert.deepEqual([mass, charge('dune').salt, charge('shoal').salt], [10, 0.5, 0.8]);
close(dune0.first.phase.ice, 10 / 3);
close(dune0.first.phase.liquid, 20 / 3);
close(dune0.first.phase.brineFraction, 3 / 40);
assert.equal(shoal0.first.phase.ice, 0);
close(shoal0.first.phase.brineFraction, 0.08);
log('two first chills to -3', {
  dune: { ice: dune0.first.phase.ice, brine: dune0.first.phase.liquid, energy: dune0.first.energy.sum },
  shoal: { ice: shoal0.first.phase.ice, brine: shoal0.first.phase.liquid, energy: shoal0.first.energy.sum },
});
saveArtifact('dune-first-source.csv', sourceCsv(dune0, equilibrium('dune', 0)));
saveArtifact('shoal-first-source.csv', sourceCsv(shoal0, equilibrium('shoal', 0)));
saveArtifact('dune-first-source.json', pack('source', dune0));
saveArtifact('shoal-first-source.json', pack('source', shoal0));

// ---------- 2. Default work order: countertop self-select ----------
const defaultPlans = plans(dune0);
assert.deepEqual(defaultPlans.frontier.map(v => [v.temperature, v.screen]),
  [[-4, 'drain'], [-5, 'drain'], [-6, 'drain'], [-7, 'press']]);
const defChoice = recommend(defaultPlans);
assert.deepEqual([defChoice.temperature, defChoice.screen], [-7, 'press']);
let defRun = selfSelect(dune0, { energy: 18, salt: 0.014, water: 0 });
defRun = coolSelected(defRun);
defRun = splitSelected(defRun);
close(defRun.afterCooling.energy.sum, 328 / 21);
close(defRun.cake.energy, 2);
close(defRun.cake.saltFraction, 7 / 1040);
assert.ok(defRun.cake.saltFraction <= 0.014);
assert.ok(defRun.afterCooling.energy.sum + defRun.cake.energy <= 18 + 1e-9);
log('default self-selected order actually cooled and sieved', {
  order: [-7, 'press'], totalEnergy: defRun.cake ? defRun.afterCooling.energy.sum + defRun.cake.energy : null,
  recoveredWater: defRun.cake.recoveredWater, cakeSalt: defRun.cake.saltFraction,
});
saveArtifact('default-ledger.csv', ledgerCsv(defRun));
saveArtifact('default-cake.csv', splitCsv(defRun));

// ---------- 3. Strict order 16 / 0.006, canonical -6 press ----------
let strict = updateLimits(firstChill(start('dune')), { energy: 16, salt: 0.006, water: 0 });
const strictPlans = plans(strict);
assert.deepEqual(strictPlans.frontier.map(v => [v.temperature, v.screen]),
  [[-4, 'press'], [-5, 'press'], [-6, 'press']]);
strict = adopt(strict, -6, 'press');
strict = coolSelected(strict);
// Save after at least one continued cooling, then reopen from the export.
const cooledPack = pack('source', strict);
saveArtifact('dune-strict-cooled.json', cooledPack);
const reopened = restore(cooledPack).data;
assert.deepEqual(reopened, strict);
const strictCakeRun = splitSelected(reopened);
const c = strictCakeRun.cake;
close(c.motherLiquor, 4 / 15);
close(c.trappedSalt, 1 / 25);
close(c.recoveredWater, 517 / 75);
close(c.saltFraction, 3 / 520);
close(strictCakeRun.afterCooling.energy.sum, 38 / 3);
const strictTotalEnergy = strictCakeRun.afterCooling.energy.sum + c.energy;
close(strictTotalEnergy, 44 / 3);
assert.ok(strictTotalEnergy <= 16 + 1e-12);
assert.ok(c.saltFraction <= 0.006 + 1e-12);
// Brine/water conservation on the real separation.
close(c.trappedSalt + c.runoff.salt, 0.5);
close(c.recoveredWater + c.runoff.water, 9.5);
log('strict 16/0.006 order: -6 press, saved after cooling, reopened, separated', {
  totalEnergy: strictTotalEnergy, cakeSalt: c.saltFraction, recoveredWater: c.recoveredWater,
  motherLiquor: c.motherLiquor, runoffMass: c.runoff.mass,
});
saveArtifact('strict-ledger.csv', ledgerCsv(strictCakeRun));
saveArtifact('strict-cake.csv', splitCsv(strictCakeRun));
const seal = makeSeal(strictCakeRun);
saveArtifact(`${seal.id}.json`, pack('seal', seal));
log('shared seal', { id: seal.id });

// ---------- 4. Infeasible order 12 / 0.006 / water 6.8 ----------
const impossible = plans(firstChill(start('dune')), { energy: 12, salt: 0.006, water: 6.8 });
assert.equal(impossible.count, 0);
const firstPack = pack('source', dune0);
assert.deepEqual(restore(firstPack).data, dune0);
log('infeasible order blocked; first-chill Dune export returned unchanged', { tested: impossible.tested, count: 0 });

// ---------- 5. Three stations share the one -6 press seal ----------
const even = fillCup(fillCup(mount(seal, 'even')));
const pockets = fillCup(fillCup(mount(seal, 'pockets')));
const hood = fillCup(fillCup(mount(seal, 'hood')));
assert.equal(verdict(even), 'Accepted');
assert.equal(verdict(pockets), 'Rejected');
assert.equal(verdict(hood), 'Pending');
close(even.cups[0].observed.saltFraction, 3 / 520);
close(pockets.cups[0].observed.saltFraction, 9 / 560);
close(pockets.cups[1].observed.saltFraction, 3 / 1520);
const fail = firstFailure(pockets);
assert.deepEqual([fail.step, fail.limit], [1, 0.006]);
assert.equal(firstFailure(even), null);
assert.equal(hood.cups[1].observed, null);
// Both cups actually measured on even and pockets conserve the whole cake.
for (const log of [even, pockets]) {
  close(log.cups.reduce((s, cup) => s + cup.observed.iceWater, 0), c.ice);
  close(log.cups.reduce((s, cup) => s + cup.observed.pocketLiquid, 0), c.motherLiquor);
  close(log.cups.reduce((s, cup) => s + cup.observed.salt, 0), c.trappedSalt);
}
// Hood cup 1 really takes the even half; the covered cup 2 stays unrecorded.
close(hood.cups[0].observed.iceWater, c.ice / 2);
close(hood.cups[0].observed.pocketLiquid, c.motherLiquor / 2);
close(hood.cups[0].observed.saltFraction, 3 / 520);
// First-cup-only records survive save/reopen and continue on another page.
for (const [station, log1] of [['even', fillCup(mount(seal, 'even'))], ['pockets', fillCup(mount(seal, 'pockets'))], ['hood', fillCup(mount(seal, 'hood'))]]) {
  const packed = pack('receiver', log1);
  saveArtifact(`${seal.id}-${station}-1.json`, packed);
  const reopenedLog = restore(packed).data;
  assert.deepEqual(reopenedLog, log1);
  const continued = fillCup(reopenedLog);
  assert.deepEqual(continued, fillCup(log1));
  saveArtifact(`${seal.id}-${station}.csv`, receiptCsv(continued));
  log(`station ${station}: first cup saved/reopened, second cup continued`, {
    cup1Salt: log1.cups[0].observed.saltFraction, verdictAfterTwo: verdict(continued),
    firstFailure: firstFailure(continued)?.step ?? null,
  });
}
saveArtifact('even-cups.csv', receiptCsv(even));
saveArtifact('pockets-cups.csv', receiptCsv(pockets));
saveArtifact('hood-cups.csv', receiptCsv(hood));

// ---------- 6. Ledger reconciliation check from the exported CSV ----------
const ledger = ledgerCsv(strictCakeRun);
saveArtifact('strict-energy-brine-ledger.csv', ledger);
const dataRows = ledger.trim().split('\n').slice(1).map(line => line.split(','));
const byOperation = label => dataRows.find(r => r[4] === label);
const workOrderRow = byOperation('Work-order energy (continued cooling + screen)');
assert.ok(workOrderRow, 'work-order subtotal row present');
close(Number(workOrderRow[12]), strictTotalEnergy);
const chainRow = byOperation('Full chain energy (first chill + work order)');
close(Number(chainRow[12]), strictTotalEnergy + strictCakeRun.first.energy.sum);
const reconcileRow = dataRows.find(r => r[1] === 'reconcile');
assert.match(reconcileRow[14], /salt residual 0; water residual 0/);
// Every operation energy cell is internally consistent with the module math.
const firstRow = dataRows.find(r => r[4] === 'Real first chill to -3');
close(Number(firstRow[12]), strictCakeRun.first.energy.sum);
const coolRow = dataRows.find(r => r[4].startsWith('Continued cooling'));
close(Number(coolRow[12]), strictCakeRun.afterCooling.energy.sum);
const screenRow = dataRows.find(r => r[1] === 'operation' && r[2] === 'Separation');
close(Number(screenRow[11]), 2);
log('ledger reconciles every operation', {
  ledgerRows: dataRows.length, workOrderEnergy: Number(workOrderRow[12]),
  chainEnergy: Number(chainRow[12]), saltWaterResidual: '0',
});

writeFileSync(join(out, 'report.json'), JSON.stringify(report, null, 2));
console.log('\nCANONICAL RUN OK — artifacts in', out);
