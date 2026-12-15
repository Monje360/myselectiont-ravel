// Sitemap de viajes a partir del catálogo de Nego.
// Replica la regla de la web (index.html, negoMerge): si Nego publica varias temporadas
// del mismo programa (p. ej. 2026-27 y 2027-28), solo existe la más reciente; las antiguas
// redirigen a la nueva y no deben ir al sitemap.
const SITE = 'https://myselectiontravel.com';

const nrm = (t) => String(t).normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
const season = (k, v) => {
  const m = (k + ' ' + v.t).match(/20\d\d/g);
  return m ? Math.max(...m.map(Number)) : 0;
};

export function tripKeys(catalog) {
  const V = { ...catalog.V };
  const groups = {};
  for (const [k, v] of Object.entries(V)) {
    if (!season(k, v)) continue;
    const nd = v.nd || '';
    const skip = new Set(nd.split('-'));
    const name = nrm(v.t).split(/[^a-z0-9]+/).filter((w) => w && !/^\d+$/.test(w) && !skip.has(w)).join(' ');
    (groups[nd + '|' + name] = groups[nd + '|' + name] || []).push(k);
  }
  for (const ks of Object.values(groups)) {
    if (ks.length < 2) continue;
    ks.sort((a, b) => season(b, V[b]) - season(a, V[a]));
    const keep = ks[0];
    for (const k of ks.slice(1)) if (season(k, V[k]) < season(keep, V[keep])) delete V[k];
  }
  return Object.keys(V).sort();
}

export function tripSitemap(catalog) {
  const day = String(catalog.updated || new Date().toISOString()).slice(0, 10);
  const urls = tripKeys(catalog)
    .map((k) => `<url><loc>${SITE}/viajes/${encodeURIComponent(k)}/</loc><lastmod>${day}</lastmod></url>`)
    .join('\n');
  return `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls}\n</urlset>\n`;
}
