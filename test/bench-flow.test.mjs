import assert from 'node:assert/strict';
import { test } from 'node:test';
import { firstChill, start, adopt, coolSelected, splitSelected, updateLimits, plans, recommend, selfSelect } from '../src/order.mjs';
import { fillCup, mount, firstFailure, cupState, verdict } from '../src/receiver.mjs';
import { makeSeal } from '../src/archive.mjs';
import { ledgerCsv, drawLiquidus } from '../src/evidence.mjs';

const close = (a, b) => assert.ok(Math.abs(a - b) < 1e-9, `${a} should equal ${b}`);
const strictRun = () => adopt(updateLimits(firstChill(start('dune')), { energy: 16, salt: 0.006, water: 0 }), -6, 'press');
const sealedCake = () => makeSeal(splitSelected(coolSelected(strictRun())));

test('recommend picks max-water non-dominated option for default and strict limits', () => {
  const initial = firstChill(start('dune'));
  assert.deepEqual((() => { const c = recommend(plans(initial)); return [c.temperature, c.screen]; })(), [-7, 'press']);
  const strict = updateLimits(initial, { energy: 16, salt: 0.006, water: 0 });
  assert.deepEqual((() => { const c = recommend(plans(strict)); return [c.temperature, c.screen]; })(), [-6, 'press']);
  assert.equal(recommend(plans(initial, { energy: 12, salt: 0.006, water: 6.8 })), null);
});

test('selfSelect executes the countertop choice under current limits', () => {
  const run = selfSelect(firstChill(start('dune')), { energy: 16, salt: 0.006, water: 0 });
  assert.deepEqual([run.setup.temperature, run.setup.screen], [-6, 'press']);
  assert.throws(() => selfSelect(firstChill(start('shoal')), { energy: 18, salt: 0.014, water: 0 }), /first chill of Dune/);
});

test('firstFailure names the first cup over the hard line and cup states badge', () => {
  const pockets = fillCup(fillCup(mount(sealedCake(), 'pockets')));
  const fail = firstFailure(pockets);
  assert.equal(fail.step, 1);
  close(fail.saltFraction, 9 / 560);
  assert.equal(fail.limit, 0.006);
  assert.equal(cupState(pockets.cups[0]).key, 'fail');
  assert.equal(cupState(pockets.cups[1]).key, 'pass');
  const even = fillCup(fillCup(mount(sealedCake(), 'even')));
  assert.equal(firstFailure(even), null);
  assert.equal(cupState(even.cups[0]).key, 'pass');
  const hood = fillCup(fillCup(mount(sealedCake(), 'hood')));
  assert.equal(cupState(hood.cups[1]).key, 'unread');
  assert.equal(verdict(hood), 'Pending');
});

test('ledger CSV closes salt and water and reports the limit-basis work order energy', () => {
  const run = splitSelected(coolSelected(strictRun()));
  const csv = ledgerCsv(run);
  const rows = csv.trim().split('\n').slice(1).map(line => line.split(','));
  const work = rows.find(r => r[4] === 'Work-order energy (continued cooling + screen)');
  assert.ok(work);
  close(Number(work[12]), 44 / 3);
  const reconcile = rows.find(r => r[1] === 'reconcile');
  assert.match(reconcile[14], /salt residual 0; water residual 0/);
  const header = csv.split('\n')[0].split(',');
  for (const column of ['sensible_energy', 'new_ice_energy', 'screen_energy', 'operation_energy', 'cumulative_energy']) {
    assert.ok(header.includes(column), `ledger has ${column}`);
  }
});

test('liquidus renderer draws the T=-40x line and all recorded points', () => {
  const calls = [];
  const ctx = new Proxy({}, {
    get: (_target, prop) => (...args) => { calls.push([String(prop), args]); },
    set: () => true,
  });
  const canvas = { width: 320, height: 184, getContext: () => ctx };
  const run = coolSelected(strictRun());
  assert.doesNotThrow(() => drawLiquidus(canvas, run));
  assert.ok(calls.some(([name]) => name === 'stroke'));
  assert.ok(calls.some(([name, args]) => name === 'fillText' && String(args[0]).includes('liquidus T = −40x')));
  assert.ok(calls.some(([name, args]) => name === 'fillText' && String(args[0]).includes('Order -6°')));
});
