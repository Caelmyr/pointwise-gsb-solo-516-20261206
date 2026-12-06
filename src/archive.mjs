import { adopt, coolSelected, firstChill, splitSelected, start, updateLimits } from './order.mjs';
import { fillCup, mount } from './receiver.mjs';

function hash(value) {
  let code = 2166136261;
  for (const c of JSON.stringify(value)) code = Math.imul(code ^ c.charCodeAt(0), 16777619);
  return (code >>> 0).toString(16).toUpperCase().padStart(8,'0');
}

function verifyRun(saved) {
  let actual = updateLimits(start(saved.key), saved.limits);
  if (saved.first) actual = firstChill(actual);
  if (saved.setup) actual = adopt(actual, saved.setup.temperature, saved.setup.screen);
  if (saved.afterCooling) actual = coolSelected(actual);
  if (saved.cake) actual = splitSelected(actual);
  if (JSON.stringify(actual)!==JSON.stringify(saved)) throw new Error('The actual freeze, retained brine or recovered water differs from the original.');
  return actual;
}

export function makeSeal(run) {
  if (!run.cake) throw new Error('Complete real separation before sealing the ice cake.');
  return { id: `FP-${hash(run)}`, run };
}

function verifySeal(saved) {
  const actual = makeSeal(verifyRun(saved.run));
  if (saved.id !== actual.id) throw new Error('The source ice cake seal has changed.');
  return actual;
}

function verifyReceiver(saved) {
  if (!Array.isArray(saved.cups) || saved.cups.length > 2) throw new Error('Open a valid sequence of melt cups.');
  let measured = mount(verifySeal(saved.seal), saved.station);
  for (const _ of saved.cups) measured = fillCup(measured);
  if (JSON.stringify(measured)!==JSON.stringify(saved)) throw new Error('The melted portion or station differs from the actual observations.');
  return measured;
}

const checks = { source: verifyRun, seal: verifySeal, receiver: verifyReceiver };

export function pack(kind, data) {
  return JSON.stringify({ version: 1, kind, data, check: hash({ kind, data }) });
}

export function restore(text) {
  const { version, kind, data, check } = JSON.parse(text);
  if (version !== 1 || !Object.hasOwn(checks, kind) || check !== hash({ kind, data })) throw new Error('Open an intact Freeze Pan file.');
  return { kind, data: checks[kind](data) };
}
