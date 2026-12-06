import assert from 'node:assert/strict';
import { test } from 'node:test';
import { charge, mass, receivingLimit, separators, temperatures } from '../src/stock.mjs';
import { equilibrium, powerFor, separate } from '../src/phase.mjs';
import { adopt, coolSelected, firstChill, plans, splitSelected, start, updateLimits } from '../src/order.mjs';
import { fillCup, mount, verdict } from '../src/receiver.mjs';
import { makeSeal, pack, restore } from '../src/archive.mjs';
import { paint, receiptCsv, sourceCsv, splitCsv } from '../src/evidence.mjs';

const close = (actual,expected) => assert.ok(Math.abs(actual-expected)<1e-9,`${actual} should equal ${expected}`);
const initial = () => firstChill(start('dune'));
const strict = () => updateLimits(initial(),{energy:16,salt:.006,water:0});
const fixed = () => adopt(strict(),-6,'press');
const cake = () => makeSeal(splitSelected(coolSelected(fixed())));
const read = name => fillCup(fillCup(mount(cake(),name)));

test('stock: original charges carry different measured salt at equal mass',()=>assert.deepEqual([mass,charge('dune').salt,charge('shoal').salt],[10,.5,.8]));
test('stock: unknown charge does not silently mount',()=>assert.throws(()=>charge('random'),/original charge/));
test('stock: finishing positions are four marked detents',()=>assert.deepEqual(temperatures,[-4,-5,-6,-7]));
test('stock: screen fractions and mechanical energy are marked',()=>assert.deepEqual([separators.drain.retention,separators.press.retention,separators.press.energy],[.1,.04,2]));
test('stock: final receiving hard line is the salt fraction of each cup',()=>assert.equal(receivingLimit,.006));

test('phase: same temperature forms real ice in Dune only',()=>{
  close(equilibrium('dune',-3).ice,10/3);
  assert.equal(equilibrium('shoal',-3).ice,0);
});
test('phase: salt stays in the automatically concentrated liquid',()=>{
  const p=equilibrium('dune',-3);
  close(p.liquid+p.ice,10);
  close(p.liquid,20/3);
  close(p.dissolvedSalt,.5);
  close(p.brineFraction,3/40);
});
test('phase: true additional cooling counts only newly frozen ice',()=>{
  const e=powerFor(equilibrium('dune',-3),equilibrium('dune',-6));
  close(e.sensible,6);
  close(e.latent,20/3);
  close(e.sum,38/3);
});
test('phase: separation conserves full water and salt among cake and runoff',()=>{
  const p=equilibrium('dune',-6);
  const c=separate(p,'press');
  close(c.recoveredWater+c.runoff.water,9.5);
  close(c.trappedSalt+c.runoff.salt,.5);
  close(c.motherLiquor,4/15);
  close(c.recoveredWater,517/75);
});
test('phase: no ice cannot be falsely collected as an ice cake',()=>assert.throws(()=>separate(equilibrium('shoal',-3),'drain'),/no formed ice/));

test('order: evaluation requires the real first Dune chill',()=>{
  assert.throws(()=>plans(start('dune')),/first chill of Dune/);
  assert.throws(()=>plans(firstChill(start('shoal'))),/first chill of Dune/);
});
test('order: exact four default frontier options cover eight actual setups',()=>{
  const p=plans(initial());
  assert.deepEqual([p.tested,p.count],[8,7]);
  assert.deepEqual(p.frontier.map(v=>[v.temperature,v.screen]),[[-4,'drain'],[-5,'drain'],[-6,'drain'],[-7,'press']]);
});
test('order: stricter salt limit uses three pressed options and impossible can block',()=>{
  assert.deepEqual(plans(strict()).frontier.map(v=>[v.temperature,v.screen]),[[-4,'press'],[-5,'press'],[-6,'press']]);
  assert.equal(plans(initial(),{energy:12,salt:.006,water:6.8}).count,0);
});
test('order: chilling records an actual frozen stage and locks later separation',()=>{
  const run=coolSelected(fixed());
  assert.equal(run.afterCooling.phase.temperature,-6);
  assert.equal(run.cake,null);
  assert.throws(()=>adopt(run,-5,'press'),/locked/);
  assert.throws(()=>updateLimits(run,{energy:12,salt:.006,water:6.8}),/locked/);
});
test('order: selected screen cannot be used without cooling the same source first',()=>assert.throws(()=>splitSelected(fixed()),/Chill the adopted/));

test('receiver: one actual even cup keeps verdict pending',()=>{
  const log=fillCup(mount(cake(),'even'));
  close(log.cups[0].observed.saltFraction,3/520);
  assert.equal(verdict(log),'Pending');
});
test('receiver: one cake gives two passing even cups and a failing pocket first cup',()=>{
  const even=read('even');
  const mixed=read('pockets');
  assert.deepEqual(even.seal,mixed.seal);
  assert.equal(verdict(even),'Accepted');
  assert.equal(verdict(mixed),'Rejected');
  close(mixed.cups[0].observed.saltFraction,9/560);
  close(mixed.cups[1].observed.saltFraction,3/1520);
});
test('receiver: actual melt cuts conserve ice and retained brine across two cups',()=>{
  const out=read('pockets');
  close(out.cups.reduce((sum,c)=>sum+c.observed.iceWater,0),out.seal.run.cake.ice);
  close(out.cups.reduce((sum,c)=>sum+c.observed.pocketLiquid,0),out.seal.run.cake.motherLiquor);
  close(out.cups.reduce((sum,c)=>sum+c.observed.salt,0),out.seal.run.cake.trappedSalt);
});
test('receiver: second covered cup stays genuinely unmeasured',()=>{
  const log=read('hood');
  assert.equal(log.cups[1].observed,null);
  assert.equal(verdict(log),'Pending');
});
test('receiver: no extra local cup can be written',()=>assert.throws(()=>fillCup(read('even')),/Both local/));

test('archive: actual cooling and given original return unchanged',()=>{
  const cooled=coolSelected(fixed());
  const restored=restore(pack('source',cooled)).data;
  assert.deepEqual(restored,cooled);
  assert.deepEqual(splitSelected(restored),splitSelected(cooled));
});
test('archive: an unseparated pan cannot give a finished cake seal',()=>assert.throws(()=>makeSeal(coolSelected(fixed())),/Complete real separation/));
test('archive: completed seal replays with the exact same source',()=>assert.deepEqual(restore(pack('seal',cake())).data,cake()));
test('archive: true first local melt cup remains after restart',()=>{
  const live=fillCup(mount(cake(),'pockets'));
  assert.deepEqual(restore(pack('receiver',live)).data,live);
});
test('archive: a changed measured salt fraction is rejected after recomputing the checksum',()=>{
  const out=read('pockets');
  out.cups[0].observed.saltFraction=.004;
  assert.throws(()=>restore(pack('receiver',out)),/actual observations/);
});

test('evidence: identical old temperature bytes can hide different actual amounts of ice',()=>{
  const a=equilibrium('dune',-3);
  const b=equilibrium('shoal',-3);
  assert.deepEqual(paint(320,166,a,'temperature'),paint(320,166,b,'temperature'));
  assert.notDeepEqual(paint(320,166,a,'physical'),paint(320,166,b,'physical'));
});
test('evidence: full native RGBA amount corresponds to the pan size',()=>assert.equal(paint(320,166,equilibrium('dune',0),'physical').length,212480));
test('evidence: source CSV includes three stages only after actual cooling',()=>{
  const sample=coolSelected(fixed());
  const rows=sourceCsv(sample,equilibrium('dune',0)).trimEnd().split('\n');
  assert.equal(rows.length,4);
  assert.deepEqual(rows.slice(1).map(row=>row.split(',')[0]),['Load','First chill','Cool order']);
});
test('evidence: physical cake CSV separates salt and water from runoff',()=>{
  const [header,data]=splitCsv(cake().run).trimEnd().split('\n');
  assert.match(header,/runoff_mass,runoff_salt,runoff_water/);
  assert.ok(data.startsWith('press,'));
});
test('evidence: covered cup leaves all actual measurement fields empty',()=>{
  const last=receiptCsv(read('hood')).trimEnd().split('\n').at(-1).split(',');
  assert.deepEqual(last.slice(3),['','','','','','','','unread']);
});
