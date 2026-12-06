import { mass } from './stock.mjs';

export function paint(width, height, phase, mode, cake = null) {
  const rgba = new Uint8ClampedArray(width * height * 4);
  const cool = Math.round(-phase.temperature * 9);
  const freezeHeight = Math.round(80 * (cake ? cake.ice : phase.ice) / mass);
  const brineHeight = Math.round(80 * (cake ? cake.motherLiquor : phase.liquid) / mass);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const insideX = x >= 35 && x < width-35;
      const h = height - 23 - y;
      let ink = [22, 39, 53, 255];
      if (insideX && h >= -2 && h < 81) {
        if (h === 0 || x === 35 || x === width-36) ink = [116, 152, 165, 255];
        else if (mode === 'temperature' && h <= 80) ink = [101-cool, 150+Math.round(cool/2), 180+cool, 255];
        else if (h <= freezeHeight) ink = [194, 230, 242, 255];
        else if (h <= freezeHeight+brineHeight) ink = [31, 131, 155, 255];
      } else if (insideX && h > 80 && h < 86) ink = [28, 55, 70, 255];
      rgba.set(ink, (y * width + x) * 4);
    }
  }
  return rgba;
}

export function draw(canvas, phase, mode, cake) {
  const { width, height } = canvas;
  canvas.getContext('2d').putImageData(new ImageData(paint(width, height, phase, mode, cake), width, height), 0, 0);
}

function csv(header, rows) {
  return [header, ...rows.map(row => row.join(','))].join('\n') + '\n';
}

export function sourceCsv(run, initial) {
  const phases = [['Load', initial, { sensible: 0, latent: 0, sum: 0 }]];
  if (run.first) phases.push(['First chill', run.first.phase, run.first.energy]);
  if (run.afterCooling) phases.push(['Cool order', run.afterCooling.phase, run.afterCooling.energy]);
  return csv('stage,temperature,pure_ice,brine_mass,brine_salt,brine_water,brine_fraction,sensible,latent,thermal_total',
    phases.map(([stage, p, e]) => [stage,p.temperature,p.ice,p.liquid,p.dissolvedSalt,p.liquidWater,p.brineFraction,e.sensible,e.latent,e.sum]));
}

export function splitCsv(run) {
  const c=run.cake;
  return csv('screen,pure_ice,retained_liquor,retained_salt,recovered_water,fully_melted_salt_fraction,runoff_mass,runoff_salt,runoff_water,separation_energy',
    [[c.key,c.ice,c.motherLiquor,c.trappedSalt,c.recoveredWater,c.saltFraction,c.runoff.mass,c.runoff.salt,c.runoff.water,c.energy]]);
}

export function receiptCsv(log) {
  return csv('seal,station,cup,ice_fraction,liquor_fraction,ice_water,pocket_liquid,salt,mass,salt_fraction,state', log.cups.map(cup=>[
    log.seal.id,log.station,cup.step,...(cup.observed ? [cup.observed.iceFraction,cup.observed.liquorFraction,cup.observed.iceWater,cup.observed.pocketLiquid,cup.observed.salt,cup.observed.mass,cup.observed.saltFraction,'measured'] : ['','','','','','','','unread']),
  ]));
}
