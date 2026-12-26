// Catálogo de Nego.Planet para la web.
// Nego recomienda no consultar su API en cada visita, y leer los 96 destinos tarda ~2 minutos.
// Por eso una tarea diaria de Vercel (vercel.json -> crons) llama a esta función, que genera
// el catálogo y lo guarda como archivo público en Vercel Blob (nego/catalogo.json).
// La web lo lee desde /nego.json (reescritura en vercel.json), sin esperar a Nego.
// También genera el sitemap de viajes (nego/sitemap-viajes.xml -> /sitemap-viajes.xml).
//
// Variables: NEGO_USER, NEGO_PASS (claves de Nego), BLOB_READ_WRITE_TOKEN (Blob),
// CRON_SECRET (Vercel la manda sola en la tarea diaria; sirve también para forzar una
// actualización a mano: GET /api/nego/ con la cabecera Authorization: Bearer <CRON_SECRET>).
import { put } from '@vercel/blob';
import { fetchCatalog } from '../lib/nego.js';
import { tripSitemap } from '../lib/sitemap.js';

export const config = { maxDuration: 300, regions: ['cdg1'] };

export default async function handler(req, res) {
  res.setHeader('cache-control', 'no-store');
  const secret = process.env.CRON_SECRET;
  if (!secret || req.headers.authorization !== `Bearer ${secret}`) {
    return res.status(401).json({ error: 'No autorizado' });
  }
  const user = process.env.NEGO_USER;
  const pass = process.env.NEGO_PASS;
  if (!user || !pass) return res.status(503).json({ error: 'Faltan NEGO_USER y NEGO_PASS' });

  try {
    const t0 = Date.now();
    const catalog = await fetchCatalog({ user, pass, concurrency: 16 });
    const secs = Math.round((Date.now() - t0) / 1000);
    console.log(`[nego] ${catalog.n} programas de ${catalog.destinos} destinos en ${secs} s; errores: ${catalog.errors.length}`, catalog.errors.slice(0, 5));
    // Si Nego falla a medias no se pisa el catálogo bueno del día anterior.
    if (catalog.n < 100) throw new Error(`Catálogo demasiado corto (${catalog.n} programas)`);
    const blob = await put('nego/catalogo.json', JSON.stringify(catalog), {
      access: 'public',
      addRandomSuffix: false,
      allowOverwrite: true,
      contentType: 'application/json; charset=utf-8',
      cacheControlMaxAge: 300,
    });
    // Sitemap de viajes (los que existen hoy en Nego), servido en /sitemap-viajes.xml.
    await put('nego/sitemap-viajes.xml', tripSitemap(catalog), {
      access: 'public',
      addRandomSuffix: false,
      allowOverwrite: true,
      contentType: 'application/xml; charset=utf-8',
      cacheControlMaxAge: 3600,
    });
    // Lista de viajes que existen hoy: middleware.js la usa para responder 404 a los que ya no están.
    await put('nego/viajes.json', JSON.stringify({ updated: catalog.updated || new Date().toISOString(), keys: Object.keys(catalog.V).sort() }), {
      access: 'public',
      addRandomSuffix: false,
      allowOverwrite: true,
      contentType: 'application/json; charset=utf-8',
      cacheControlMaxAge: 300,
    });
    return res.status(200).json({ ok: true, programas: catalog.n, destinos: catalog.destinos, errores: catalog.errors.length, segundos: secs, url: blob.url });
  } catch (e) {
    console.error('[nego]', e.message);
    return res.status(502).json({ error: e.message });
  }
}
