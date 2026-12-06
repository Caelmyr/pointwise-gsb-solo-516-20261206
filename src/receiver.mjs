import { receivingLimit, stations } from './stock.mjs';

export function mount(seal, station) {
  if (!Object.hasOwn(stations, station)) throw new Error('Set a marked melt station.');
  return { seal, station, cups: [] };
}

export function fillCup(log) {
  if (log.cups.length === 2) throw new Error('Both local melt cups have been filled.');
  const step = log.cups.length + 1;
  const fractions = stations[log.station].fractions[step-1];
  if (!fractions) return { ...log, cups: [...log.cups, { step, observed: null }] };
  const from = log.seal.run.cake;
  const [iceFraction, liquorFraction] = fractions;
  const iceWater = from.ice * iceFraction;
  const pocketLiquid = from.motherLiquor * liquorFraction;
  const salt = from.trappedSalt * liquorFraction;
  const mass = iceWater + pocketLiquid;
  return { ...log, cups: [...log.cups, { step, observed: { iceFraction, liquorFraction, iceWater, pocketLiquid, salt, mass, saltFraction: salt / mass } }] };
}

export function verdict(log) {
  if (log.cups.length < 2 || log.cups.some(cup => !cup.observed)) return 'Pending';
  return log.cups.every(cup => cup.observed.saltFraction <= receivingLimit + 1e-12) ? 'Accepted' : 'Rejected';
}

// The first actual cup whose measured salt fraction crosses the hard line.
// Unread (covered) cups are not measurements and can never be failures.
export function firstFailure(log) {
  for (const cup of log.cups ?? []) {
    const reading = cup.observed;
    if (reading && reading.saltFraction > receivingLimit + 1e-12) {
      return { step: cup.step, saltFraction: reading.saltFraction, limit: receivingLimit };
    }
  }
  return null;
}

export function cupState(cup) {
  if (!cup.observed) return { key: 'unread', label: 'Covered · pending' };
  return cup.observed.saltFraction > receivingLimit + 1e-12
    ? { key: 'fail', label: `Reject cup ${cup.step}` }
    : { key: 'pass', label: `Pass cup ${cup.step}` };
}

export function inspect(log) {
  return { state: verdict(log), firstFailure: firstFailure(log) };
}
