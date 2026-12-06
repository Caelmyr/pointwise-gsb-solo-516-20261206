import { charge, defaultLimits, separators, slushTemperature, temperatures } from './stock.mjs';
import { equilibrium, powerFor, separate } from './phase.mjs';

export function start(key) {
  charge(key);
  return { key, first: null, limits: { ...defaultLimits }, setup: null, afterCooling: null, cake: null };
}

export function firstChill(run) {
  if (run.first) throw new Error('The first real chill is already recorded.');
  const phase = equilibrium(run.key, slushTemperature);
  return { ...run, first: { phase, energy: powerFor(equilibrium(run.key,0), phase) } };
}

function valid(limits) {
  if (![limits.energy, limits.salt, limits.water].every(value => Number.isFinite(value) && value >= 0)) {
    throw new Error('Enter nonnegative energy, salt, and water limits.');
  }
}

export function updateLimits(run, limits) {
  if (run.afterCooling) throw new Error('Actual cooling has locked the work order.');
  valid(limits);
  return { ...run, limits, setup: null };
}

export function trial(run, temperature, screen) {
  const phase = equilibrium(run.key, temperature);
  const energy = powerFor(run.first.phase, phase);
  const cake = separate(phase, screen);
  return { temperature, screen, energy: energy.sum + cake.energy, water: cake.recoveredWater, salt: cake.saltFraction };
}

export function plans(run, limits = run.limits) {
  if (!run.first || run.key !== 'dune') throw new Error('Use the actual first chill of Dune.');
  valid(limits);
  const eps = 1e-10;
  const possible = temperatures.flatMap(temperature => Object.keys(separators).map(screen => trial(run, temperature, screen)));
  const allowed = possible.filter(option => option.energy <= limits.energy + eps && option.salt <= limits.salt + eps && option.water >= limits.water - eps);
  const frontier = allowed.filter(a => !allowed.some(b => b.energy <= a.energy + eps && b.water >= a.water - eps && (b.energy < a.energy - eps || b.water > a.water + eps)));
  return { tested: possible.length, count: allowed.length, frontier };
}

export function adopt(run, temperature, screen) {
  if (run.afterCooling) throw new Error('The actual cooling has locked this arrangement.');
  if (!plans(run).frontier.some(plan => plan.temperature === temperature && plan.screen === screen)) throw new Error('Choose a feasible non-dominated arrangement.');
  return { ...run, setup: { temperature, screen } };
}

// The countertop picks one executable non-dominated arrangement itself:
// largest recoverable clean water first (the prompt compares lower cost and
// more water), then lower total energy, then the colder detent.
export function recommend(planResult) {
  const frontier = planResult?.frontier ?? [];
  if (!frontier.length) return null;
  return [...frontier].sort((a, b) =>
    (b.water - a.water) || (a.energy - b.energy) || (a.temperature - b.temperature))[0];
}

export function selfSelect(run, limits = run.limits) {
  if (!run.first || run.key !== 'dune') throw new Error('Use the actual first chill of Dune.');
  const result = plans(run, limits);
  const choice = recommend(result);
  if (!choice) throw new Error('No arrangement meets the three limits; the recorded first chill stays available.');
  return adopt(updateLimits(run, limits), choice.temperature, choice.screen);
}

export function coolSelected(run) {
  if (run.afterCooling || !run.setup) throw new Error('Adopt an unstarted cooling arrangement first.');
  const phase = equilibrium(run.key, run.setup.temperature);
  return { ...run, afterCooling: { phase, energy: powerFor(run.first.phase, phase) } };
}

export function splitSelected(run) {
  if (!run.afterCooling || run.cake) throw new Error('Chill the adopted arrangement before its one actual separation.');
  return { ...run, cake: separate(run.afterCooling.phase, run.setup.screen) };
}
