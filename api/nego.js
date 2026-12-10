// GET /api/nego -> catálogo de viajes de Nego.Planet en el formato de la web.
// Nego recomienda no consultar su API en cada visita: la respuesta se guarda en la CDN de Vercel
// un día y, mientras se renueva, se sigue sirviendo la anterior (stale-while-revalidate).
// Un cron diario (vercel.json) la llama para que esté siempre caliente.
import { fetchCatalog } from '../lib/nego.js';

export const config = { maxDuration: 300, regions: ["cdg1"] };

export default async function handler(req, res) {
  const user = process.env.NEGO_USER;
  const pass = process.env.NEGO_PASS;
  res.setHeader('content-type', 'application/json; charset=utf-8');

  if (!user || !pass) {
    // Sin claves (pendiente del contrato con Nego) la web usa los viajes que ya trae.
    res.setHeader('cache-control', 'no-store');
    return res.status(503).json({ error: 'Faltan NEGO_USER y NEGO_PASS' });
  }

  try {
    const t0 = Date.now();
    const catalog = await fetchCatalog({ user, pass, concurrency: 16 });
    console.log(`[nego] ${catalog.n} programas de ${catalog.destinos} destinos en ${Math.round((Date.now() - t0) / 1000)} s; errores: ${catalog.errors.length}`, catalog.errors.slice(0, 5));
    if (catalog.n < 20) throw new Error(`Catálogo demasiado corto (${catalog.n} programas)`);
    res.setHeader('cache-control', 'public, s-maxage=86400, stale-while-revalidate=604800');
    return res.status(200).json(catalog);
  } catch (e) {
    console.error('[nego]', e.message);
    res.setHeader('cache-control', 'no-store');
    return res.status(502).json({ error: e.message });
  }
}
