#!/usr/bin/env node
// Re-open every JSON artifact produced by the real browser E2E using the
// project's own archive verifier, and prove tampered measured values fail.
import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { restore, pack } from '../src/archive.mjs';
import { verdict, firstFailure } from '../src/receiver.mjs';

const dir = process.argv[2] ?? '/tmp/fp-e2e/dl';
const files = readdirSync(dir).filter(f => f.endsWith('.json')).sort();
let ok = 0;
for (const file of files) {
  const text = readFileSync(join(dir, file), 'utf8');
  const archive = restore(text); // throws on checksum/replay mismatch
  if (archive.kind === 'source') {
    const r = archive.data;
    const stage = r.cake ? `cake ${r.cake.key}@${r.setup.temperature}` : r.afterCooling ? `cooled@${r.setup.temperature}` : r.first ? 'first-chill' : 'load';
    console.log(`VERIFIED source  ${file} -> ${r.key} ${stage}`);
  } else if (archive.kind === 'seal') {
    console.log(`VERIFIED seal    ${file} -> ${archive.data.id} (cake salt ${archive.data.run.cake.saltFraction.toFixed(6)})`);
  } else {
    const log = archive.data;
    console.log(`VERIFIED receiver ${file} -> ${log.seal.id} ${log.station} cups=${log.cups.length} verdict=${verdict(log)} firstFail=${firstFailure(log)?.step ?? '-'}`);
  }
  ok += 1;
}

// Tamper the measured cup-1 salt of the final pockets record and re-seal the
// checksum correctly: replay must still reject the changed observation.
const target = join(dir, 'seal-pockets-final.json');
const packed = JSON.parse(readFileSync(target, 'utf8'));
packed.data.cups[0].observed.saltFraction = 0.004;
const tampered = pack('receiver', packed.data);
try {
  restore(tampered);
  console.error('TAMPER CHECK FAILED: altered measurement was accepted');
  process.exit(1);
} catch (error) {
  if (!/actual observations/.test(error.message)) {
    console.error('TAMPER CHECK FAILED with unexpected error:', error.message);
    process.exit(1);
  }
  console.log('TAMPER CHECK OK: altered measured salt rejected after replay');
}
console.log(`\n${ok} browser artifacts verified.`);
