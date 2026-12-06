import { charge, separators, stations } from './stock.mjs';
import { equilibrium } from './phase.mjs';
import { adopt, coolSelected, firstChill, plans, selfSelect, splitSelected, start, updateLimits } from './order.mjs';
import { cupState, fillCup, firstFailure, mount, verdict } from './receiver.mjs';
import { makeSeal, pack, restore } from './archive.mjs';
import { draw, drawLiquidus, ledgerCsv, receiptCsv, sourceCsv, splitCsv } from './evidence.mjs';

const el = id => document.getElementById(id);
let run = start('dune');
let seal = null;
let receiving = null;
// Both equal-mass charges keep their own real first-chill record in this page,
// so Dune and Shoal can each be chilled and exported and Dune resumed.
const chargeRecords = { dune: null, shoal: null };
// Each melt station keeps its own measured log for the shared seal.
const stationLogs = new Map();
const number = value => value == null ? '—' : Number(value.toFixed(6)).toString();
const fields = ['energy','salt','water'];
const base = () => equilibrium(run.key, 0);
const current = () => run.afterCooling?.phase ?? run.first?.phase ?? base();
const limitsFromInputs = () => Object.fromEntries(fields.map(name => [name, el(name).valueAsNumber]));

function remember(r) {
  if (r.first) chargeRecords[r.key] = r;
  return r;
}

function notice(message, error = false) {
  el('status').textContent = message;
  el('status').dataset.error = error;
}

function safely(action) {
  return async () => {
    try { await action(); }
    catch(error) { notice(error.message, true); }
  };
}

function download(name, content, type) {
  const url = URL.createObjectURL(content instanceof Blob ? content : new Blob([content], { type }));
  const a = document.createElement('a');
  a.download = name;
  a.href = url;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 3000);
}

function save(name, kind, data) {
  download(`${name}.json`, pack(kind, data), 'application/json');
}

function png(name, mode) {
  const canvas = document.createElement('canvas');
  canvas.width = 320;
  canvas.height = 166;
  draw(canvas, current(), mode, run.cake);
  canvas.toBlob(blob => download(`${name}.png`, blob,'image/png'));
}

function liquidusPng() {
  const canvas = document.createElement('canvas');
  canvas.width = 320;
  canvas.height = 210;
  drawLiquidus(canvas, run);
  canvas.toBlob(blob => download('freeze-pan-liquidus.png', blob, 'image/png'));
}

function row(table, values) {
  const entry = table.insertRow();
  for (const item of values) entry.insertCell().textContent = item;
}

function phaseRow(table, label, physical, energy) {
  row(table, [label, `${physical.temperature}°`, ...[physical.ice,physical.liquid,physical.dissolvedSalt,energy].map(number)]);
}

function renderChargeLedger() {
  const host = el('charge-ledger');
  host.replaceChildren();
  for (const key of ['dune', 'shoal']) {
    const info = charge(key);
    const rec = chargeRecords[key];
    const card = document.createElement('div');
    card.className = `charge-card${run.key === key ? ' current' : ''}`;
    const title = document.createElement('strong');
    title.textContent = `${info.name} · total mass 10 · salt ${info.salt.toFixed(2)}`;
    const meta = document.createElement('span');
    meta.className = 'charge-meta';
    meta.textContent = key === 'dune' ? 'Dune charge' : 'Shoal charge';
    const state = document.createElement('span');
    state.className = 'charge-state';
    if (rec?.cake) {
      const finish = rec.setup?.temperature ?? rec.afterCooling?.phase?.temperature;
      state.textContent = `Real chain done: first −3 → ${finish}° ${separators[rec.cake.key].name} · cake salt ${number(rec.cake.saltFraction)}`;
    } else if (rec?.afterCooling) {
      state.textContent = `First −3 recorded · continued to ${rec.afterCooling.phase.temperature}° with ${separators[rec.setup.screen].name}`;
    } else if (rec?.first) {
      const p = rec.first.phase;
      state.textContent = `Real first chill to −3: pure ice ${number(p.ice)} · brine ${number(p.liquid)} (salt fraction ${number(p.brineFraction)})`;
    } else if (run.key === key) {
      state.textContent = 'Mounted — run the real first chill to −3.';
    } else {
      state.textContent = 'Not chilled in this page yet.';
    }
    const actions = document.createElement('div');
    actions.className = 'charge-actions';
    const resume = document.createElement('button');
    resume.className = 'light';
    resume.textContent = rec ? 'Resume this record' : 'Mount this charge';
    resume.onclick = safely(() => {
      if (rec) {
        run = rec;
        seal = run.cake ? makeSeal(run) : null;
        receiving = null;
        el('stock').value = run.key;
        showLimits();
        render();
        notice(`Resumed the same real ${info.name} first-chill record.`);
      } else {
        run = start(key);
        seal = receiving = null;
        el('stock').value = key;
        showLimits();
        render();
        notice(`Fresh ${info.name} original charge mounted.`);
      }
    });
    actions.append(resume);
    card.append(title, meta, state, actions);
    host.append(card);
  }
}

function renderPlan() {
  const choices = el('options');
  const note = el('options-note');
  choices.replaceChildren();
  for (const key of fields) el(key).disabled = Boolean(run.afterCooling);
  el('save').disabled = !fields.every(key => el(key).checkValidity());
  el('cool').disabled = !run.setup || Boolean(run.afterCooling);
  el('split').disabled = !run.afterCooling || Boolean(run.cake);
  el('auto').disabled = Boolean(run.afterCooling) || !run.first || run.key !== 'dune';
  el('work-state').textContent = run.setup ? `${run.setup.temperature}° · ${separators[run.setup.screen].name}${run.afterCooling ? ' · actual cooling recorded' : ' · ready for actual cooling'}` : '';
  if (run.afterCooling) {
    note.textContent = run.cake ? 'Actual separation complete.' : 'Actual cooling locked the screen and finishing temperature.';
    return;
  }
  if (!run.first || run.key !== 'dune') {
    note.textContent = 'Record the real first chill on Dune; Shoal is chilled separately and never feeds this order.';
    return;
  }
  let options;
  try { options = plans(run, limitsFromInputs()); }
  catch(error) { note.textContent = error.message; return; }
  note.textContent = options.count ? `${options.count} of ${options.tested} arrangements meet every limit. Non-dominated choices compare lower energy against more recovered clean water.` : 'No arrangement meets the three limits. The Dune first-chill record and its export remain intact.';
  for (const item of options.frontier) {
    const entry = document.createElement('div');
    const adopted = run.setup?.temperature === item.temperature && run.setup?.screen === item.screen;
    entry.className = `option${adopted ? ' adopted' : ''}`;
    const detail = document.createElement('div');
    const title = document.createElement('strong');
    title.textContent = `${item.temperature}° · ${separators[item.screen].name}${adopted ? ' · adopted' : ''}`;
    const figures = document.createElement('span');
    figures.textContent = `${number(item.energy)} total energy (cooling + screen) · ${number(item.water)} recovered water · cake salt ${number(item.salt)}`;
    detail.append(title, figures);
    const button = document.createElement('button');
    button.className = 'light';
    button.textContent = adopted ? 'Adopted ✓' : 'Adopt';
    button.dataset.temperature = item.temperature;
    button.dataset.screen = item.screen;
    button.disabled = adopted;
    button.onclick = safely(() => {
      run = adopt(updateLimits(run,limitsFromInputs()),item.temperature,item.screen);
      remember(run);
      render();
      notice('Arrangement adopted. Cool the same pan next.');
    });
    entry.append(detail,button);
    choices.append(entry);
  }
}

function renderReceiver() {
  const readings = receiving?.cups ?? [];
  const result = receiving ? verdict(receiving) : '';
  el('verdict').textContent = result;
  el('verdict').dataset.state = result;
  el('station-note').textContent = receiving ? `${seal.id} · ${stations[receiving.station].name} · ${readings.length} of 2 cups · hard line salt fraction 0.006 per cup` :
    seal ? `${seal.id} sealed and ready for a melt table.` : 'Open a completed ice cake to test two individual melt cuts.';
  const failLine = el('first-failure');
  if (receiving) {
    const fail = firstFailure(receiving);
    if (fail) {
      failLine.dataset.fail = 'true';
      failLine.textContent = `First actual failing cup: cup ${fail.step} measured salt fraction ${number(fail.saltFraction)} > 0.006 (limit ${fail.limit}) — this cup is not accepted; station verdict ${result}.`;
    } else if (result === 'Accepted') {
      failLine.dataset.fail = 'false';
      failLine.textContent = 'No cup exceeds 0.006; both real readings are accepted.';
    } else {
      failLine.dataset.fail = 'pending';
      failLine.textContent = readings.some(c => !c.observed)
        ? 'A cup is covered/unmeasured: its columns stay empty pending the second reading.'
        : 'Readings in progress; the first cup has not crossed 0.006.';
    }
  } else {
    failLine.textContent = '';
    delete failLine.dataset.fail;
  }
  el('arm').disabled = !seal;
  el('cup').disabled = !receiving || readings.length === 2;
  el('cup').textContent = receiving && readings.length === 1 && receiving.station === 'hood'
    ? 'Record covered cup 2 (unread)' : 'Collect next cup';
  el('receiver-save').disabled = el('receiver-csv').disabled = !readings.length;
  const table = el('cup-rows');
  table.replaceChildren();
  for (const cup of readings) {
    const entry = table.insertRow();
    entry.insertCell().textContent = cup.step;
    if (cup.observed) {
      for (const value of [cup.observed.iceWater, cup.observed.pocketLiquid, cup.observed.salt, cup.observed.mass, cup.observed.saltFraction]) {
        entry.insertCell().textContent = number(value);
      }
    } else {
      for (let i = 0; i < 5; i++) entry.insertCell().textContent = '—';
    }
    const stateCell = entry.insertCell();
    const badge = document.createElement('span');
    const state = cupState(cup);
    badge.className = `badge ${state.key}`;
    badge.textContent = state.label;
    stateCell.append(badge);
  }
}

function render() {
  const phase = current();
  el('stock-id').textContent = `${charge(run.key).name} mounted`;
  draw(el('phase'),phase,'physical',run.cake);
  drawLiquidus(el('liquidus'), run);
  el('phase-note').textContent = run.cake ? `Separated cake · ${number(run.cake.ice)} pure ice · ${number(run.cake.motherLiquor)} retained liquid` :
    `Actual temperature ${phase.temperature}° · ${number(phase.ice)} pure ice · ${number(phase.liquid)} brine`;
  el('first').disabled = Boolean(run.first);
  el('cake-csv').disabled = el('seal').disabled = !seal;
  if (run.cake) {
    const coolEnergy = run.afterCooling.energy.sum;
    el('cake-note').textContent = `Water recovered ${number(run.cake.recoveredWater)} · salt fraction ${number(run.cake.saltFraction)} · runoff ${number(run.cake.runoff.mass)} · order energy ${number(coolEnergy + run.cake.energy)} (continued cooling ${number(coolEnergy)} + ${separators[run.cake.key].name} energy ${number(run.cake.energy)})`;
  } else {
    el('cake-note').textContent = '';
  }
  const table = el('phase-rows');
  table.replaceChildren();
  phaseRow(table,'Load',base(),0);
  if (run.first) phaseRow(table,'First chill',run.first.phase,run.first.energy.sum);
  if (run.afterCooling) phaseRow(table,'Order chill',run.afterCooling.phase,run.afterCooling.energy.sum);
  if (run.cake) row(table,[`Separate · ${separators[run.cake.key].name}`,`${run.setup.temperature}°`,number(run.cake.ice),number(run.cake.motherLiquor),number(run.cake.trappedSalt),number(run.cake.energy)]);
  renderChargeLedger();
  renderPlan();
  renderReceiver();
}

function showLimits() {
  for (const key of fields) el(key).value = run.limits[key];
}

el('mount').onclick = () => {
  run = start(el('stock').value);
  seal = receiving = null;
  showLimits();
  render();
  notice('Fresh original charge mounted. Its first chill must be a real run to −3.');
};
el('first').onclick = safely(() => {
  run = remember(firstChill(run));
  render();
  notice(`Actual first chill to −3 recorded for ${charge(run.key).name}; ice and brine follow the liquidus.`);
});
for (const key of fields) el(key).oninput = () => {
  try { run = updateLimits(run,limitsFromInputs()); }
  catch { run = { ...run, setup: null }; }
  renderPlan();
};
el('auto').onclick = safely(() => {
  run = remember(selfSelect(run, limitsFromInputs()));
  render();
  notice(`Countertop self-selected ${run.setup.temperature}° · ${separators[run.setup.screen].name}: a feasible non-dominated order with the most recovered clean water.`);
});
el('cool').onclick = safely(() => { run = remember(coolSelected(run)); render(); notice('Actual continued cooling recorded: only newly frozen ice is charged.'); });
el('split').onclick = safely(() => {
  run = remember(splitSelected(run));
  seal = makeSeal(run);
  receiving = null;
  render();
  notice(`Actual ${separators[run.cake.key].name} separation complete; shared seal ${seal.id} created.`);
});
el('old').onclick = () => png('freeze-pan-temperature','temperature');
el('image').onclick = () => png('freeze-pan-phase','physical');
el('liquidus-png').onclick = liquidusPng;
el('phase-csv').onclick = () => download('freeze-pan-phase.csv',sourceCsv(run, base()),'text/csv');
el('cake-csv').onclick = () => download('freeze-pan-actual-cake.csv',splitCsv(run),'text/csv');
el('ledger-csv').onclick = () => download('freeze-pan-energy-brine-ledger.csv',ledgerCsv(run),'text/csv');
el('save').onclick = () => save('freeze-pan-source','source',run);
el('seal').onclick = () => save(seal.id,'seal',seal);
el('arm').onclick = safely(() => {
  if (!seal) throw new Error('Complete a real separation and seal first.');
  const station = el('station').value;
  const key = `${seal.id}:${station}`;
  receiving = stationLogs.get(key) ?? mount(seal, station);
  stationLogs.set(key, receiving);
  renderReceiver();
  notice(`Melt table fitted: ${stations[station].name} on the same seal ${seal.id}.`);
});
el('cup').onclick = safely(() => {
  receiving = fillCup(receiving);
  if (seal) stationLogs.set(`${seal.id}:${receiving.station}`, receiving);
  renderReceiver();
  const last = receiving.cups.at(-1);
  notice(last.observed
    ? `Cup ${last.step} actually taken and measured: salt fraction ${number(last.observed.saltFraction)}.`
    : `Cup ${last.step} is covered and stays an empty pending reading.`);
});
el('receiver-save').onclick = () => save(`${seal.id}-${receiving.station}-${receiving.cups.length}`,'receiver',receiving);
el('receiver-csv').onclick = () => download(`${seal.id}-${receiving.station}.csv`,receiptCsv(receiving),'text/csv');
el('open').onchange = safely(async () => {
  const input = el('open');
  const file = input.files[0];
  input.value = '';
  if (!file) return;
  const archive = restore(await file.text());
  receiving = null;
  if (archive.kind === 'source') {
    run = remember(archive.data);
    seal = run.cake ? makeSeal(run) : null;
  } else {
    receiving = archive.kind === 'receiver' ? archive.data : null;
    seal = receiving?.seal ?? archive.data;
    run = remember(seal.run);
    if (receiving) {
      el('station').value = receiving.station;
      stationLogs.set(`${seal.id}:${receiving.station}`, receiving);
    }
  }
  el('stock').value = run.key;
  showLimits();
  render();
  notice(`Opened and re-verified ${archive.kind} file from ${file.name}; measured values replay exactly.`);
});
render();
