export const mass = 10;
export const slushTemperature = -3;
export const liquidusSlope = 40;
export const sensibleFactor = .2;
export const latentFactor = 2;
export const stock = Object.freeze({ dune: { name: 'Dune', salt: .5 }, shoal: { name: 'Shoal', salt: .8 } });
export const temperatures = Object.freeze([-4, -5, -6, -7]);
export const separators = Object.freeze({ drain: { name: 'Drain screen', retention: .1, energy: 0 }, press: { name: 'Press screen', retention: .04, energy: 2 } });
export const defaultLimits = Object.freeze({ energy: 18, salt: .014, water: 0 });
export const receivingLimit = .006;
export const stations = Object.freeze({
  even: { name: 'Even cups', fractions: [[.5, .5], [.5, .5]] },
  pockets: { name: 'Pockets first', fractions: [[.25, .75], [.75, .25]] },
  hood: { name: 'Hooded cups', fractions: [[.5, .5], null] },
});

export function charge(key) {
  if (!Object.hasOwn(stock, key)) throw new Error('Mount an original charge.');
  return stock[key];
}
