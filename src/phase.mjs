import { charge, latentFactor, liquidusSlope, mass, sensibleFactor, separators } from './stock.mjs';

export function equilibrium(key, temperature) {
  const { salt } = charge(key);
  if (!Number.isFinite(temperature) || temperature > 0 || temperature < -7) throw new Error('Temperature is outside the modeled liquidus window.');
  const concentrationAtFreeze = -temperature / liquidusSlope;
  const liquid = temperature === 0 ? mass : Math.min(mass, salt / concentrationAtFreeze);
  return { temperature, ice: mass - liquid, liquid, dissolvedSalt: salt, liquidWater: liquid - salt, brineFraction: salt / liquid };
}

export function powerFor(previous, cooler) {
  if (cooler.temperature >= previous.temperature || cooler.ice < previous.ice) throw new Error('Cool from the actual prior phase state.');
  const sensible = mass * sensibleFactor * (previous.temperature - cooler.temperature);
  const latent = latentFactor * (cooler.ice - previous.ice);
  return { sensible, latent, sum: sensible + latent };
}

export function separate(cold, key) {
  if (!Object.hasOwn(separators, key)) throw new Error('Select an installed screen.');
  if (!(cold.ice > 0)) throw new Error('The pan has no formed ice to separate.');
  const setting = separators[key];
  const motherLiquor = Math.min(cold.ice * setting.retention, cold.liquid);
  const trappedSalt = motherLiquor * cold.brineFraction;
  const recoveredWater = cold.ice + motherLiquor - trappedSalt;
  return { key, ice: cold.ice, motherLiquor, trappedSalt, recoveredWater,
    saltFraction: trappedSalt / (cold.ice + motherLiquor), energy: setting.energy,
    runoff: { mass: cold.liquid - motherLiquor, salt: cold.dissolvedSalt - trappedSalt, water: cold.liquidWater - (motherLiquor - trappedSalt) } };
}
