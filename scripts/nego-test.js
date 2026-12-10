// Prueba local del catálogo: NEGO_USER=... NEGO_PASS=... node scripts/nego-test.js
import { fetchCatalog } from '../lib/nego.js';
import { writeFileSync } from 'node:fs';
const t = Date.now();
const c = await fetchCatalog({ user: process.env.NEGO_USER || 'x', pass: process.env.NEGO_PASS || 'x' });
writeFileSync('/tmp/nego-catalog.json', JSON.stringify(c));
console.log({ segundos: (Date.now() - t) / 1000, programas: c.n, destinos: c.destinos, errores: c.errors.slice(0, 5), kb: Math.round(JSON.stringify(c).length / 1024) });
