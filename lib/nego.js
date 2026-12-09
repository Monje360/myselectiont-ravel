// Lectura del catálogo de Nego.Planet (API XML v5) y conversión al formato de la web.
// Documentación: "Funcionamiento API Nego Planet v5". Credenciales en NEGO_USER y NEGO_PASS.
import { XMLParser } from 'fast-xml-parser';
import { parse } from 'node-html-parser';

const BASE = 'https://www.negoplanet.com/nego-xml';
const xml = new XMLParser({ ignoreAttributes: true, trimValues: true, parseTagValue: false, processEntities: true, htmlEntities: true });

const arr = v => (v == null ? [] : Array.isArray(v) ? v : [v]);
const txt = v => (v == null ? '' : String(v).trim());

async function get(path, params, { user, pass, timeout = 25000 }) {
  const qs = new URLSearchParams({ ...params, usuario: user, pass });
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), timeout);
  try {
    const r = await fetch(`${BASE}/${path}?${qs}`, { signal: ctrl.signal, redirect: 'manual', headers: { 'user-agent': 'myselectiontravel-web/1.0' } });
    // Con usuario o contraseña incorrectos Nego responde con una redirección a su portada.
    if (r.status >= 300 && r.status < 400) throw new Error('Nego: credenciales no válidas');
    if (!r.ok) throw new Error(`Nego ${path || 'destino'} HTTP ${r.status}`);
    return xml.parse(await r.text());
  } finally {
    clearTimeout(t);
  }
}

// ---------- HTML de Nego -> bloques de la web ----------
const KEEP = new Set(['strong', 'b', 'em', 'i', 'br', 'u']);
function clean(node) {
  // Deja solo formato básico; quita estilos, spans, enlaces externos e imágenes.
  if (node.nodeType === 3) return escapeHtml(node.rawText.replace(/&nbsp;/g, ' ').replace(/&#8211;/g, '–'));
  const tag = (node.rawTagName || '').toLowerCase();
  const inner = node.childNodes.map(clean).join('');
  if (tag === 'br') return '<br>';
  if (KEEP.has(tag)) return inner.trim() ? `<${tag === 'b' ? 'strong' : tag === 'i' ? 'em' : tag}>${inner}</${tag === 'b' ? 'strong' : tag === 'i' ? 'em' : tag}>` : inner;
  if (tag === 'img' || tag === 'script' || tag === 'style' || tag === 'iframe') return '';
  return inner;
}
function escapeHtml(s) {
  return decode(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}
function decode(s) {
  return s
    .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(+n))
    .replace(/&#x([0-9a-f]+);/gi, (_, n) => String.fromCodePoint(parseInt(n, 16)))
    .replace(/&amp;/g, '&').replace(/&quot;/g, '"').replace(/&#039;|&apos;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&nbsp;/g, ' ');
}
const plain = n => decode(n.text).replace(/\s+/g, ' ').trim();
const tidy = h => h.replace(/(\s*<br>\s*)+$/g, '').replace(/^(\s*<br>\s*)+/g, '').replace(/\s+/g, ' ').trim();

export function htmlToBlocks(html) {
  if (!html) return [];
  const root = parse(`<div>${html}</div>`, { blockTextElements: { script: false, style: false } });
  const out = [];
  let loose = '';
  const flush = () => { const h = tidy(loose); if (h.replace(/<[^>]+>/g, '').trim()) out.push({ t: 'p', h }); loose = ''; };
  for (const n of root.firstChild.childNodes) {
    const tag = (n.rawTagName || '').toLowerCase();
    if (/^h[1-6]$/.test(tag)) {
      flush();
      const h = plain(n);
      if (h) out.push({ t: tag === 'h1' || tag === 'h2' ? 'h2' : tag === 'h3' ? 'h3' : 'h4', h });
    } else if (tag === 'ul' || tag === 'ol') {
      flush();
      const items = n.querySelectorAll('li').map(li => tidy(clean(li))).filter(Boolean);
      if (items.length) out.push({ t: 'ul', items });
    } else if (tag === 'table') {
      flush();
      const rows = n.querySelectorAll('tr').map(tr => tr.querySelectorAll('td,th').map(td => tidy(clean(td))));
      if (rows.length) out.push({ t: 'table', rows });
    } else if (tag === 'p' || tag === 'div') {
      flush();
      const h = tidy(clean(n));
      if (h.replace(/<[^>]+>/g, '').trim()) out.push({ t: 'p', h });
    } else {
      loose += clean(n);
    }
  }
  flush();
  return out;
}

// ---------- Programa de Nego -> viaje de la web ----------
const fmtPrice = n => {
  const v = Math.round(Number(String(n).replace(/[^\d.,]/g, '').replace(',', '.')));
  return v > 0 ? `${v.toLocaleString('de-DE')} €` : '';
};
function image(imgs) {
  const i = arr(imgs)[0] || {};
  return txt(i.large || i.medium_large || i['thumb-slider'] || i.medium || i.thumbnail);
}

export function toTrip(p, dest) {
  const s = [];
  const it = htmlToBlocks(txt(p.itinerario));
  const inc = htmlToBlocks(txt(p.incluye));
  const pr = htmlToBlocks(txt(p.precio));
  if (it.length) s.push({ t: 'Itinerario', b: it });
  if (inc.length) s.push({ t: 'Incluye', b: inc });
  if (pr.length) s.push({ t: 'Precio', b: pr });
  const dias = parseInt(txt(p.dias || p['días']), 10);
  return {
    t: decode(txt(p.post_title)),
    ex: decode(txt(p.post_excerpt)),
    pr: fmtPrice(p.preciosimple),
    d: dias > 0 ? `${dias} días` : '',
    img: image(p.imagenes),
    nd: dest.slug, // destino de Nego; la web lo traduce a su país y región
    nl: dest.loc,
    mod: txt(p.post_modified),
    s,
  };
}

// ---------- Catálogo completo ----------
async function pool(items, n, fn) {
  const out = new Array(items.length);
  let i = 0;
  await Promise.all(Array.from({ length: Math.min(n, items.length) }, async () => {
    while (i < items.length) { const k = i++; out[k] = await fn(items[k], k); }
  }));
  return out;
}

export async function fetchCatalog({ user, pass, concurrency = 8 }) {
  const list = await get('destinos/', { tipo: 'destino' }, { user, pass });
  const destinos = arr(list?.rss?.destinos?.destino ?? list?.destinos?.destino)
    .map(d => ({ slug: txt(d.post_name), title: decode(txt(d.post_title)), loc: decode(txt(d.location)) }))
    .filter(d => d.slug);
  if (!destinos.length) throw new Error('Nego: lista de destinos vacía (¿credenciales?)');

  const V = {};
  const errors = [];
  await pool(destinos, concurrency, async d => {
    try {
      const j = await get('', { tipo: 'destino', busca: d.slug }, { user, pass });
      const dd = arr(j?.rss?.destinos?.destino ?? j?.destinos?.destino)[0];
      for (const p of arr(dd?.programas?.item)) {
        const slug = txt(p.post_name);
        if (!slug || V[slug]) continue; // un programa puede salir en varios destinos: se queda el primero
        V[slug] = toTrip(p, d);
      }
    } catch (e) {
      errors.push(`${d.slug}: ${e.message}`);
    }
  });
  return { updated: new Date().toISOString(), n: Object.keys(V).length, destinos: destinos.length, errors, V };
}
