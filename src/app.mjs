import { charge, separators, stations } from './stock.mjs';
import { equilibrium } from './phase.mjs';
import { adopt, coolSelected, firstChill, plans, splitSelected, start, updateLimits } from './order.mjs';
import { fillCup, mount, verdict } from './receiver.mjs';
import { makeSeal, pack, restore } from './archive.mjs';
import { draw, receiptCsv, sourceCsv, splitCsv } from './evidence.mjs';

const el = id => document.getElementById(id);
let run = start('dune');
let seal = null;
let receiving = null;
const number = value => value == null ? '—' : Number(value.toFixed(6)).toString();
const fields = ['energy','salt','water'];
const base = () => equilibrium(run.key, 0);
const current = () => run.afterCooling?.phase ?? run.first?.phase ?? base();
const limitsFromInputs = () => Object.fromEntries(fields.map(name => [name, el(name).valueAsNumber]));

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

function row(table, values) {
  const entry = table.insertRow();
  for (const item of values) entry.insertCell().textContent = item;
}

function phaseRow(table, label, physical, energy) {
  row(table, [label, `${physical.temperature}°`, ...[physical.ice,physical.liquid,physical.dissolvedSalt,energy].map(number)]);
}

function renderPlan() {
  const choices = el('options');
  const note = el('options-note');
  choices.replaceChildren();
  for (const key of fields) el(key).disabled = Boolean(run.afterCooling);
  el('save').disabled = !fields.every(key => el(key).checkValidity());
  el('cool').disabled = !run.setup || Boolean(run.afterCooling);
  el('split').disabled = !run.afterCooling || Boolean(run.cake);
  el('work-state').textContent = run.setup ? `${run.setup.temperature}° · ${separators[run.setup.screen].name}${run.afterCooling ? ' · actual cooling recorded' : ' · ready for actual cooling'}` : '';
  if (run.afterCooling) {
    note.textContent = run.cake ? 'Actual separation complete.' : 'Actual cooling locked the screen and finishing temperature.';
    return;
  }
  if (!run.first || run.key !== 'dune') {
    note.textContent = 'Record the real first chill on Dune.';
    return;
  }
  let options;
  try { options = plans(run, limitsFromInputs()); }
  catch(error) { note.textContent = error.message; return; }
  note.textContent = options.count ? `${options.count} of ${options.tested} arrangements meet every limit.` : 'No arrangement meets the three limits.';
  for (const item of options.frontier) {
    const entry = document.createElement('div');
    entry.className = 'option';
    const detail = document.createElement('div');
    const title = document.createElement('strong');
    title.textContent = `${item.temperature}° · ${separators[item.screen].name}`;
    const figures = document.createElement('span');
    figures.textContent = `${number(item.energy)} energy · ${number(item.water)} water · ${number(item.salt)} salt fraction`;
    detail.append(title, figures);
    const button = document.createElement('button');
    button.className = 'light';
    button.textContent = 'Adopt';
    button.dataset.temperature = item.temperature;
    button.dataset.screen = item.screen;
    button.onclick = safely(() => {
      run = adopt(updateLimits(run,limitsFromInputs()),item.temperature,item.screen);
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
  el('station-note').textContent = receiving ? `${seal.id} · ${stations[receiving.station].name} · ${readings.length} of 2 cups · salt fraction at most 0.006 in each` :
    seal ? `${seal.id} sealed and ready for a melt table.` : 'Open a completed ice cake to test two individual melt cuts.';
  el('arm').disabled = !seal;
  el('cup').disabled = !receiving || readings.length === 2;
  el('receiver-save').disabled = el('receiver-csv').disabled = !readings.length;
  const table = el('cup-rows');
  table.replaceChildren();
  for (const { step, observed } of readings) row(table,[step,...(observed ? [observed.iceWater,observed.pocketLiquid,observed.salt,observed.mass,observed.saltFraction].map(number) : ['—','—','—','—','Unmeasured'])]);
}

function render() {
  const phase = current();
  el('stock-id').textContent = `${charge(run.key).name} mounted`;
  draw(el('phase'),phase,'physical',run.cake);
  el('phase-note').textContent = run.cake ? `Separated cake · ${number(run.cake.ice)} pure ice · ${number(run.cake.motherLiquor)} retained liquid` :
    `Actual temperature ${phase.temperature}° · ${number(phase.ice)} pure ice · ${number(phase.liquid)} brine`;
  el('first').disabled = Boolean(run.first);
  el('cake-csv').disabled = el('seal').disabled = !seal;
  el('cake-note').textContent = run.cake ? `Water recovered ${number(run.cake.recoveredWater)} · salt fraction ${number(run.cake.saltFraction)} · runoff ${number(run.cake.runoff.mass)}` : '';
  const table = el('phase-rows');
  table.replaceChildren();
  phaseRow(table,'Load',base(),0);
  if (run.first) phaseRow(table,'First chill',run.first.phase,run.first.energy.sum);
  if (run.afterCooling) phaseRow(table,'Order chill',run.afterCooling.phase,run.afterCooling.energy.sum);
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
  notice('Fresh original charge mounted.');
};
el('first').onclick = safely(() => {
  run = firstChill(run);
  render();
  notice('Actual first ice and brine recorded.');
});
for (const key of fields) el(key).oninput = () => {
  try { run = updateLimits(run,limitsFromInputs()); }
  catch { run = { ...run, setup: null }; }
  renderPlan();
};
el('cool').onclick = safely(() => { run = coolSelected(run); render(); notice('Actual ice and liquid before separation recorded.'); });
el('split').onclick = safely(() => { run = splitSelected(run); seal = makeSeal(run); render(); notice('Actual ice cake separated from its runoff.'); });
el('old').onclick = () => png('freeze-pan-temperature','temperature');
el('image').onclick = () => png('freeze-pan-phase','physical');
el('phase-csv').onclick = () => download('freeze-pan-phase.csv',sourceCsv(run, base()),'text/csv');
el('cake-csv').onclick = () => download('freeze-pan-actual-cake.csv',splitCsv(run),'text/csv');
el('save').onclick = () => save('freeze-pan-source','source',run);
el('seal').onclick = () => save(seal.id,'seal',seal);
el('arm').onclick = safely(() => { receiving = mount(seal,el('station').value); renderReceiver(); notice('New melt table fitted to this same cake.'); });
el('cup').onclick = safely(() => { receiving = fillCup(receiving); renderReceiver(); notice('Local melt interval complete.'); });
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
    run = archive.data;
    seal = run.cake ? makeSeal(run) : null;
  } else {
    receiving = archive.kind === 'receiver' ? archive.data : null;
    seal = receiving?.seal ?? archive.data;
    run = seal.run;
    if (receiving) el('station').value = receiving.station;
  }
  el('stock').value = run.key;
  showLimits();
  render();
  notice(`Opened ${archive.kind} file from ${file.name}.`);
});
render();
