import { charge, liquidusSlope, mass, separators } from './stock.mjs';
import { equilibrium } from './phase.mjs';

const fmt = value => (Number.isFinite(value) ? String(Number(value.toFixed(10))) : '');

// Full auditable ledger: every real operation (load, first chill, order chill,
// screen separation) with its energy, plus the cake/runoff brine balance so
// salt and water close against the actual ice-liquid phases.
export function ledgerCsv(run) {
  const chargeInfo = charge(run.key);
  const header = ['seq','record_kind','stage','temperature_c','operation',
    'pure_ice','brine_mass','brine_salt','brine_water',
    'sensible_energy','new_ice_energy','screen_energy','operation_energy','cumulative_energy','note'];
  const rows = [header];
  let seq = 0;
  let cumulative = 0;
  const push = (kind, stage, temperature, operation, m, energy = {}, note = '') => {
    seq += 1;
    const opEnergy = energy.sum ?? '';
    if (typeof opEnergy === 'number') cumulative += opEnergy;
    rows.push([seq, kind, stage, temperature, operation,
      fmt(m?.ice ?? ''), fmt(m?.liquid ?? m?.brine ?? ''), fmt(m?.dissolvedSalt ?? m?.salt ?? ''),
      fmt(m?.liquidWater ?? (m?.water ?? '')),
      fmt(energy.sensible ?? ''), fmt(energy.latent ?? ''), fmt(energy.screen ?? ''),
      fmt(opEnergy), fmt(cumulative), note]);
  };

  const load = equilibrium(run.key, 0);
  push('operation', 'Load', 0, `Mount ${chargeInfo.name} original charge`, load, { sum: 0 },
    `total mass ${mass}; salt ${chargeInfo.salt}; all salt in mother liquor`);

  if (run.first) {
    push('operation', 'First chill', -3, 'Real first chill to -3', run.first.phase, run.first.energy,
      `liquidus T=-${liquidusSlope}x; actual ice ${fmt(run.first.phase.ice)}`);
  }
  if (run.afterCooling) {
    const p = run.afterCooling.phase;
    const e = run.afterCooling.energy;
    push('operation', 'Order chill', run.setup.temperature,
      `Continued cooling from -3 to ${run.setup.temperature}`, p, e,
      `sensible ${0.2} per mass-degree on raw mass ${mass}; new ice costs 2 per unit`);
  }
  if (run.cake) {
    const c = run.cake;
    const screen = separators[c.key];
    push('operation', 'Separation', run.setup.temperature,
      `${screen.name} (entrainment ${screen.retention} of pure ice; screen extra energy ${screen.energy})`,
      run.afterCooling.phase, { screen: c.energy, sum: c.energy },
      `entrained mother liquor capped by actual brine; cake salt fraction ${fmt(c.saltFraction)}; recovered clean water ${fmt(c.recoveredWater)}`);
    push('balance', 'Ice cake output', run.setup.temperature, 'Sealed ice cake (pure ice + retained mother liquor)',
      { ice: c.ice, brine: c.motherLiquor, salt: c.trappedSalt, water: c.motherLiquor - c.trappedSalt }, {},
      `recovered water = ice + retained liquor water; seal source ${run.key}`);
    push('balance', 'Runoff output', run.setup.temperature, 'Runoff leaving the screen',
      { ice: 0, brine: c.runoff.mass, salt: c.runoff.salt, water: c.runoff.water }, {},
      'all salt not entrained leaves in runoff');
    const input = run.afterCooling.phase;
    const saltGap = input.dissolvedSalt - (c.trappedSalt + c.runoff.salt);
    const waterClosure = input.ice + input.liquidWater - (c.ice + (c.motherLiquor - c.trappedSalt) + c.runoff.water);
    rows.push([seq + 1, 'reconcile', 'Balance check', run.setup.temperature, 'Cake + runoff vs cold pan',
      '', '', fmt(saltGap), '', '', '', '', '', fmt(cumulative),
      `salt residual ${fmt(saltGap)}; water residual ${fmt(waterClosure)}; screen energy ${fmt(c.energy)}`]);
    seq += 1;
  }
  // Explicit energy subtotals so the work-order limit (continued cooling +
  // screen) can be checked separately from the prior real first chill.
  const firstEnergy = run.first?.energy.sum ?? 0;
  const orderCoolEnergy = run.afterCooling?.energy.sum ?? 0;
  const screenEnergy = run.cake?.energy ?? 0;
  const workOrderEnergy = orderCoolEnergy + screenEnergy;
  const summary = (label, value, note) => {
    seq += 1;
    rows.push([seq, 'summary', 'Energy subtotal', '', label,
      '', '', '', '', '', '', '', fmt(value), fmt(value), note]);
  };
  if (run.first) summary('First chill energy (0 to -3)', firstEnergy, 'Recorded separately for each original charge.');
  if (run.afterCooling) summary('Work-order energy (continued cooling + screen)', workOrderEnergy,
    'This is the total compared with the order energy limit.');
  if (run.cake) summary('Full chain energy (first chill + work order)', firstEnergy + workOrderEnergy,
    'Every paid operation from mounted charge to sealed cake.');
  return rows.map(row => row.map(cell => {
    const text = String(cell ?? '');
    return /[",\n]/.test(text) ? `"${text.replaceAll('"', '""')}"` : text;
  }).join(',')).join('\n') + '\n';
}

// Liquidus phase diagram: T = -40x with the actual recorded points for the
// mounted charge. Two-phase points sit on the line; an all-liquid point stays
// above it (e.g. Shoal at -3).
export function drawLiquidus(canvas, run) {
  const ctx = canvas.getContext('2d');
  const W = canvas.width, H = canvas.height;
  ctx.fillStyle = '#fdfefe';
  ctx.fillRect(0, 0, W, H);
  const pad = { left: 50, right: 14, top: 18, bottom: 46 };
  const xMax = 0.2, tMin = -8, tMax = 1;
  const plotW = W - pad.left - pad.right;
  const plotH = H - pad.top - pad.bottom;
  const X = x => pad.left + (x / xMax) * plotW;
  const Y = t => pad.top + ((tMax - t) / (tMax - tMin)) * plotH;
  const halo = (draw) => {
    ctx.lineJoin = 'round';
    ctx.lineWidth = 3.2;
    ctx.strokeStyle = 'rgba(253,254,254,0.94)';
    draw(true);
    draw(false);
  };
  const text = (value, x, y, color, align = 'left') => {
    ctx.font = '11px system-ui, sans-serif';
    ctx.textAlign = align;
    ctx.textBaseline = 'alphabetic';
    halo(stroke => {
      ctx.fillStyle = color;
      if (stroke) ctx.strokeText(value, x, y); else ctx.fillText(value, x, y);
    });
  };

  ctx.strokeStyle = '#d7e3eb';
  ctx.lineWidth = 1;
  ctx.fillStyle = '#4b6373';
  ctx.font = '11px system-ui, sans-serif';
  ctx.textAlign = 'right';
  for (let t = 0; t >= -8; t -= 2) {
    ctx.beginPath(); ctx.moveTo(pad.left, Y(t)); ctx.lineTo(W - pad.right, Y(t)); ctx.stroke();
    ctx.fillText(`${t}°`, pad.left - 7, Y(t) + 4);
  }
  ctx.textAlign = 'center';
  for (let x = 0; x <= 0.2001; x += 0.05) {
    ctx.beginPath(); ctx.moveTo(X(x), pad.top); ctx.lineTo(X(x), H - pad.bottom); ctx.stroke();
    ctx.fillText(x.toFixed(2), X(x), H - pad.bottom + 17);
  }
  // axes
  ctx.strokeStyle = '#162b3e';
  ctx.lineWidth = 1.6;
  ctx.beginPath(); ctx.moveTo(pad.left, pad.top); ctx.lineTo(pad.left, H - pad.bottom); ctx.lineTo(W - pad.right, H - pad.bottom); ctx.stroke();
  // liquidus line T = -40x
  const lx0 = X(0), ly0 = Y(0), lx1 = X(xMax), ly1 = Y(-liquidusSlope * xMax);
  ctx.strokeStyle = '#164667';
  ctx.lineWidth = 2.4;
  ctx.beginPath(); ctx.moveTo(lx0, ly0); ctx.lineTo(lx1, ly1); ctx.stroke();
  // Equation sits in the empty upper-right corner so it never crosses points.
  text('liquidus T = −40x', W - pad.right - 2, pad.top + 13, '#164667', 'right');
  ctx.fillStyle = '#4b6373';
  ctx.font = '11px system-ui, sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText('mother-liquor salt fraction x', (pad.left + W - pad.right) / 2, H - 9);
  ctx.save();
  ctx.translate(15, (pad.top + H - pad.bottom) / 2);
  ctx.rotate(-Math.PI / 2);
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('Temperature °C', 0, 0);
  ctx.restore();
  ctx.textBaseline = 'alphabetic';

  const points = [{ label: 'Load 0°', p: equilibrium(run.key, 0), color: '#8a6d1d' }];
  if (run.first) points.push({ label: `First ${run.first.phase.temperature}°`, p: run.first.phase, color: '#aa5e05' });
  if (run.afterCooling) points.push({ label: `Order ${run.setup.temperature}°`, p: run.afterCooling.phase, color: '#1d7a8c' });
  for (const pt of points) {
    const x = Math.min(pt.p.brineFraction, xMax);
    const t = Math.max(tMin, Math.min(tMax, pt.p.temperature));
    const px = X(x), py = Y(t);
    ctx.beginPath(); ctx.arc(px, py, 4.6, 0, Math.PI * 2);
    ctx.fillStyle = pt.color; ctx.fill();
    ctx.strokeStyle = '#fdfefe'; ctx.lineWidth = 1.6; ctx.stroke();
    const detail = `x=${pt.p.brineFraction.toFixed(4)}  ice=${Number(pt.p.ice.toFixed(3))}`;
    // Labels sit on the side with room; white halos keep them legible over grid/line.
    const onLeft = px > W - pad.right - 120;
    const align = onLeft ? 'right' : 'left';
    const tx = onLeft ? px - 9 : px + 9;
    text(pt.label, tx, py - 7, pt.color, align);
    text(detail, tx, py + 9, pt.color, align);
  }
}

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
