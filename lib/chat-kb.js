// Base de conocimiento del chatbot: viajes, destinos y tipos de viaje de la web.
// Los viajes salen del catálogo diario de Nego (el mismo que usa la web). Si no responde,
// se usan los de data.json. Nada se escribe a mano aquí: si un viaje está mal, se corrige en Nego.

import { readFileSync } from 'node:fs';

const NEGO_URL = 'https://yvqcwceliuv0f8ff.public.blob.vercel-storage.com/nego/catalogo.json';
// Mismos alias que usa index.html para colgar los viajes de Nego de los países de la web.
const NEGO_ALIAS = { 'emiratos-arabes-unidos': 'emiratos-arabes', holanda: 'paises-bajos', polinesia: 'polinesia-francesa', 'reino-unido': 'gran-bretana', 'ee-uu-2': 'eeuu-este', corea: 'corea-del-sur' };
const NEGO_FIX = { 'joyas-del-este': 'eeuu-este' };
const TTL = 10 * 60 * 1000;

const STOP = new Set('que con para por una uno unos unas los las del como mas pero sus nos les este esta estos estas ese esa eso hay muy quiero queremos busco buscamos algo algun alguna viaje viajes viajar ir hacer tengo tenemos sea son ser donde cual cuales cuando cuanto cuantos hola gracias favor puedes podrias seria desde hasta sobre entre sin tambien todo toda todos todas mucho poco dias dia semana semanas'.split(' '));

const norm = s => String(s || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9ñ ]+/g, ' ').replace(/\s+/g, ' ').trim();
const toks = s => norm(s).split(' ').filter(w => w.length > 2 && !STOP.has(w));
const strip = h => String(h || '').replace(/<[^>]+>/g, ' ').replace(/&amp;/g, '&').replace(/&nbsp;/g, ' ').replace(/\s+/g, ' ').trim();
const base = k => k.replace(/-?\d{2,4}(-\d{2,4})?$/, '');

let cache = null;

function readData() {
  return JSON.parse(readFileSync(new URL('../data.json', import.meta.url), 'utf8'));
}

async function readNego() {
  try {
    const ac = new AbortController();
    const t = setTimeout(() => ac.abort(), 4000);
    const r = await fetch(NEGO_URL, { signal: ac.signal });
    clearTimeout(t);
    if (!r.ok) return null;
    const j = await r.json();
    return j && j.V && Object.keys(j.V).length > 100 ? j : null;
  } catch { return null; }
}

// Ciudades del itinerario a partir de los títulos "Día 3 LONDRES – OXFORD – ..."
function route(sections) {
  let s = sections;
  if (typeof s === 'string') { try { s = JSON.parse(s.replace(/'/g, '"')); } catch { return ''; } }
  const it = Array.isArray(s) ? s.find(x => /itinerario/i.test(x.t || '')) : null;
  if (!it || !Array.isArray(it.b)) return '';
  const seen = new Set(); const out = [];
  for (const b of it.b) {
    if (b.t !== 'h3') continue;
    const txt = strip(b.h).replace(/^d[ií]as?\s*[\d\s,y-]+/i, '').replace(/^[\s:.]+/, '');
    for (const p of txt.split(/[–\-\/,·]+/)) {
      const c = p.trim().replace(/^[:.\s]+/, '').replace(/\s*\(.*$/, '');
      if (!c || c.length > 28 || /llegada|salida|regreso|vuelo|libre|traslado|espa[nñ]a|madrid|barcelona|valencia|fin de/i.test(c)) continue;
      const k = norm(c); if (seen.has(k)) continue; seen.add(k);
      out.push(c.charAt(0) + c.slice(1).toLowerCase());
      if (out.length >= 9) return out.join(' · ');
    }
  }
  return out.join(' · ');
}

async function load() {
  if (cache && Date.now() - cache.t < TTL) return cache;
  const D = readData();
  const nego = await readNego();
  const C = D.C || {};
  const R = Object.fromEntries((D.R || []).map(r => [r.s, r.t]));
  const trips = [];
  if (nego) {
    const oldC = {};
    Object.entries(D.V || {}).forEach(([k, v]) => { if (v.c) oldC[base(k)] = v.c; });
    const byBase = {};
    for (const [k, v] of Object.entries(nego.V)) {
      const b = base(k);
      if (byBase[b] && byBase[b] > k) continue; // se queda la temporada más reciente, como la web
      byBase[b] = k;
    }
    for (const k of Object.values(byBase)) {
      const v = nego.V[k];
      const nc = NEGO_ALIAS[v.nd] || v.nd; const oc = oldC[base(k)];
      let c = nc; if (oc && C[oc] && (!C[nc] || C[oc].r === C[nc].r)) c = oc; if (NEGO_FIX[k]) c = NEGO_FIX[k]; if (!C[c]) c = null;
      trips.push({ k, t: v.t, ex: v.ex, pr: v.pr, d: v.d, img: v.img, c, r: c ? C[c].r : null, loc: v.nl || '', ruta: route(v.s) });
    }
  } else {
    for (const [k, v] of Object.entries(D.V || {})) trips.push({ k, t: v.t, ex: v.ex, pr: v.pr, d: v.d, img: v.img, c: v.c, r: v.r, loc: '', ruta: route(v.s) });
  }
  for (const t of trips) {
    const pais = t.c && C[t.c] ? C[t.c].t : '';
    t.pais = pais; t.region = t.r ? (R[t.r] || '') : '';
    t.dias = parseInt(String(t.d || '').replace(/\D+/g, ''), 10) || 0;
    t.idx = { titulo: new Set(toks(t.t)), resto: new Set(toks([t.ex, t.ruta, t.loc].join(' '))), pais: norm(pais), region: norm(t.region) };
  }
  const paises = Object.entries(C).map(([s, c]) => ({ s, t: c.t, n: norm(c.t), r: c.r, tag: strip(c.tag) }));
  const tipos = (D.T || []).map(t => ({ s: t.s, t: t.t, n: norm(t.t), subs: (t.subs || []).map(x => ({ s: x.s, t: x.t })), txt: strip((t.b || []).map(b => b.h || '').join(' ')).slice(0, 400) }));
  const regiones = (D.R || []).map(r => ({ s: r.s, t: r.t, n: norm(r.t) }));
  cache = { t: Date.now(), trips, paises, tipos, regiones, fuente: nego ? 'nego' : 'data.json' };
  return cache;
}

// Palabras que la gente usa y que apuntan a un tipo de viaje de la web
const TIPO_SIN = [
  [/novi[oa]s|luna de miel|boda|recien casad/, 'luna-de-miel'],
  [/crucero|barco|naviera/, 'cruceros-magicos'],
  [/\btren\b|ferrocarril|orient express/, 'lujo-en-tren'],
  [/parques? tematic|disney|universal|port aventura/, 'parques-tematicos'],
];

// Temas que la gente pide sin nombrar un país: apuntan a destinos de la web donde encajan.
// Solo orientan la búsqueda (pesan menos que un país nombrado); el bot sigue recomendando lo que hay en el catálogo.
const TEMAS = [
  [/playa|playas|caribe|paradisiac|isla |islas|arena blanca|snorkel|buceo|beach/, ['maldivas', 'seychelles', 'polinesia-francesa', 'mauricio', 'republica-dominicana', 'mexico', 'zanzibar', 'filipinas', 'tailandia', 'islas-fiji']],
  [/safari|animales|fauna|sabana|leones|gorilas|big five|wildlife/, ['kenia', 'tanzania', 'sudafrica', 'botswana', 'namibia', 'uganda', 'zambia', 'zimbabue']],
  [/nieve|auroras?|boreal|papa noel|trineo|husky|renos|northern lights|snow/, ['laponia', 'finlandia', 'islandia', 'noruega', 'suecia', 'canada', 'alaska']],
  [/desierto|dunas|camellos|desert/, ['jordania', 'marruecos', 'egipto', 'oman', 'emiratos-arabes', 'namibia']],
  [/naturaleza|montanas?|paisajes|fiordos|volcanes|senderismo|trekking|hiking|nature/, ['nueva-zelanda', 'canada', 'islandia', 'noruega', 'costa-rica', 'nepal', 'peru', 'chile', 'argentina']],
  [/templos?|espiritual|zen|budis/, ['japon', 'india', 'nepal', 'camboya', 'tailandia', 'sri-lanka', 'myanmar', 'butan']],
  [/descansar|desconectar|relax|tranquil|resort/, ['maldivas', 'seychelles', 'polinesia-francesa', 'mauricio', 'bali', 'sri-lanka']],
];

function diasPedidos(q) {
  const n = norm(q);
  const m = n.match(/(\d{1,2})\s*(dias|noches)/); if (m) return +m[1];
  if (/dos semanas|15 dias|quincena/.test(n)) return 15;
  if (/una semana|semana/.test(n)) return 8;
  if (/puente|escapada|fin de semana/.test(n)) return 4;
  return 0;
}

const linkViaje = t => `/viajes/${t.k}/`;

function fichaViaje(t, precios) {
  const partes = [`[${t.t}](${linkViaje(t)})`, t.pais || t.region, t.d];
  if (precios && t.pr) partes.push(`desde ${t.pr}`);
  let s = '- ' + partes.filter(Boolean).join(' · ');
  if (t.ex) s += `\n  ${t.ex}`;
  if (t.ruta) s += `\n  Ruta: ${t.ruta}`;
  return s;
}

// Devuelve el bloque de contexto que se añade a las instrucciones del bot en este turno.
export async function contexto({ consulta, pagina, precios }) {
  const kb = await load();
  const q = norm(consulta);
  const qt = new Set(toks(consulta));
  const out = [];

  // 1. La página en la que está el visitante
  let path = '';
  try { path = new URL(pagina || '', 'https://x').pathname; } catch {}
  const seg = path.split('/').filter(Boolean);
  let paisPagina = null; let actual = null;
  if (seg[0] === 'viajes' && seg[1]) {
    const t = kb.trips.find(x => x.k === seg[1]) || kb.trips.find(x => base(x.k) === base(seg[1]));
    if (t) { out.push('## Viaje que está viendo ahora\n' + fichaViaje(t, precios)); paisPagina = t.c; actual = t; }
  } else if (seg[0] === 'destinos' && seg[1]) {
    const p = kb.paises.find(x => x.s === seg[1]);
    if (p) { out.push(`## Destino que está viendo ahora\n[${p.t}](/destinos/${p.s}/)${p.tag ? ': ' + p.tag : ''}`); paisPagina = p.s; }
  } else if (seg[0] === 'tipos-de-viaje' && seg[1]) {
    const tp = kb.tipos.find(x => x.s === seg[1]);
    if (tp) out.push(`## Tipo de viaje que está viendo ahora\n[${tp.t}](/tipos-de-viaje/${tp.s}/): ${tp.txt}`);
  }

  // 2. Países, regiones y tipos que nombra
  const paisesQ = kb.paises.filter(p => p.n.length > 2 && (` ${q} `).includes(` ${p.n} `));
  const regionesQ = kb.regiones.filter(r => q.includes(r.n));
  const tiposQ = kb.tipos.filter(tp => q.includes(tp.n) || TIPO_SIN.some(([re, s]) => s === tp.s && re.test(q)));
  if (tiposQ.length) out.push('## Tipos de viaje relacionados\n' + tiposQ.map(tp => `- [${tp.t}](/tipos-de-viaje/${tp.s}/): ${tp.txt.slice(0, 220)}${tp.subs.length ? ' Estilos: ' + tp.subs.map(x => x.t).join(', ') + '.' : ''}`).join('\n'));

  // 3. Viajes que encajan
  const dias = diasPedidos(consulta);
  const paisSet = new Set(paisesQ.map(p => p.s));
  if (!paisSet.size && paisPagina) paisSet.add(paisPagina);
  const regSet = new Set(regionesQ.map(r => r.s));
  const temaSet = new Set();
  if (!paisSet.size) for (const [re, paises] of TEMAS) if (re.test(q)) paises.forEach(p => temaSet.add(p));
  const ranked = kb.trips.map(t => {
    let s = 0;
    if (t.c && paisSet.has(t.c)) s += 12;
    else if (t.c && temaSet.has(t.c)) s += 6;
    if (t.r && regSet.has(t.r)) s += 5;
    for (const w of qt) { if (t.idx.titulo.has(w)) s += 3; else if (t.idx.resto.has(w)) s += 1; }
    if (s > 0 && dias && t.dias) s += Math.abs(t.dias - dias) <= 2 ? 3 : (Math.abs(t.dias - dias) > 6 ? -2 : 0);
    return [s, t];
  }).filter(([s, t]) => s >= 3 && t !== actual).sort((a, b) => b[0] - a[0]);
  // Si ha nombrado un país, se queda con viajes de ese país cuando hay suficientes
  const delPais = paisSet.size ? ranked.filter(([, t]) => paisSet.has(t.c)) : [];
  // Sin país concreto, como mucho 2 viajes por país para que la propuesta tenga variedad.
  const porPais = {};
  const variado = paisSet.size ? ranked : ranked.filter(([, t]) => { const k = t.c || t.k; porPais[k] = (porPais[k] || 0) + 1; return porPais[k] <= 2; });
  const scored = (delPais.length >= 2 ? delPais : variado).slice(0, 6).map(([, t]) => t);
  if (scored.length) out.push('## Viajes del catálogo que pueden encajar\n' + scored.map(t => fichaViaje(t, precios)).join('\n'));
  else out.push('## Viajes del catálogo\nNinguno coincide con lo que ha escrito hasta ahora. No te inventes viajes: pregunta lo que falte o propón destinos de la lista de abajo.');

  // 4. Destinos con página en la web: solo si no hay viajes claros, para orientar y enlazar
  const conViajes = new Set(kb.trips.map(t => t.c).filter(Boolean));
  if (scored.length < 2) out.push('## Destinos con página en la web\n' + kb.paises.filter(p => conViajes.has(p.s)).map(p => `[${p.t}](/destinos/${p.s}/)`).join(', '));
  return { texto: out.join('\n\n'), viajes: scored.length, fuente: kb.fuente };
}

// Precarga del catálogo para que el primer mensaje no espere a descargarlo (la web la pide al abrir el chat).
export async function precargar() {
  const kb = await load();
  return kb.trips.length;
}

// Fichas de los viajes que el bot ha enlazado en su respuesta, para pintarlas como tarjetas en el chat.
export async function fichas(texto, precios) {
  const kb = await load();
  const vistos = new Set(); const out = [];
  for (const m of String(texto).matchAll(/\/viajes\/([a-z0-9-]+)\/?/g)) {
    const slug = m[1]; if (vistos.has(slug)) continue; vistos.add(slug);
    const t = kb.trips.find(x => x.k === slug) || kb.trips.find(x => base(x.k) === base(slug));
    if (!t) continue;
    const img = t.img ? (/^https?:\/\//.test(t.img) ? t.img : '/w/' + t.img) : '';
    out.push({ k: t.k, t: t.t, d: t.d || '', pr: precios ? (t.pr || '') : '', img, pais: t.pais || '' });
    if (out.length >= 3) break;
  }
  return out;
}

