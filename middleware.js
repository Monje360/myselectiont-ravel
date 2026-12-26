// Viajes que ya no existen: responder 404 de verdad (no "200 + No encontramos esta página",
// que Google marca como Soft 404).
//
// La lista de viajes vigentes la escribe cada noche api/nego.js en Vercel Blob (nego/viajes.json).
// Regla igual que la web (index.html, vKey): un viaje existe si su clave está en Nego o si otra
// temporada del mismo programa está (p. ej. -2025-26 -> -2026-27).
// Ante cualquier duda (lista que no carga, lista corta, error) se deja pasar la página: nunca se
// rompe un viaje bueno.
import { next } from '@vercel/functions';

export const config = { matcher: ['/viajes/:slug', '/viajes/:slug/'] };

const KEYS_URL = 'https://yvqcwceliuv0f8ff.public.blob.vercel-storage.com/nego/viajes.json';
const TTL = 10 * 60 * 1000;
const MIN_KEYS = 100;

// Viajes de la web antigua que siguen existiendo en Nego con otro nombre: 301 al vigente.
const RENOMBRADOS = {
  'tour-de-sicilia-barocco': 'tour-sicilia-barroco-2026-27',
  'descubre-corea-del-sur-2026': 'descubre-corea-2027',
  'paises-bajos-y-belgica': 'paises-bajos-y-begica-en-otono',
};

const base = (k) => k.replace(/-?\d{2,4}(-\d{2,4})?$/, '');

let cache = { t: 0, keys: null, bases: null };

async function vigentes() {
  if (cache.keys && Date.now() - cache.t < TTL) return cache;
  try {
    const r = await fetch(KEYS_URL, { signal: AbortSignal.timeout(2500) });
    if (!r.ok) throw new Error('HTTP ' + r.status);
    const j = await r.json();
    const keys = Array.isArray(j.keys) ? j.keys : [];
    if (keys.length < MIN_KEYS) throw new Error('lista corta: ' + keys.length);
    cache = { t: Date.now(), keys: new Set(keys), bases: new Set(keys.map(base)) };
  } catch (e) {
    console.error('[viajes] no se pudo cargar la lista:', e.message);
    // Se reintenta en 1 minuto; mientras, se sigue con la última lista buena si la hay.
    cache.t = Date.now() - TTL + 60 * 1000;
  }
  return cache;
}

export default async function middleware(request) {
  try {
    const url = new URL(request.url);
    const slug = decodeURIComponent(url.pathname.split('/')[2] || '').toLowerCase();
    if (!slug) return next();

    if (RENOMBRADOS[slug]) {
      return Response.redirect(new URL(`/viajes/${RENOMBRADOS[slug]}/${url.search}`, url), 301);
    }

    const { keys, bases } = await vigentes();
    if (!keys) return next();
    if (keys.has(slug) || bases.has(base(slug))) return next();

    // No existe: la misma página de la web (que muestra "Este viaje ya no está disponible"
    // con enlace a su destino), pero con estado 404.
    const page = await fetch(new URL('/', url), {
      headers: { cookie: request.headers.get('cookie') || '' },
      signal: AbortSignal.timeout(3000),
    });
    if (!page.ok) return next();
    return new Response(await page.text(), {
      status: 404,
      headers: {
        'content-type': 'text/html; charset=utf-8',
        'cache-control': 'public, max-age=0, must-revalidate',
        'x-robots-tag': 'noindex',
      },
    });
  } catch (e) {
    console.error('[viajes]', e.message);
    return next();
  }
}
