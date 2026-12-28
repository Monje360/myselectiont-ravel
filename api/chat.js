// POST /api/chat -> asistente de la web.
// Busca en el catálogo los viajes que encajan con la conversación y manda el mensaje, con el
// historial que guarda el navegador, al flujo de n8n "My Selection Travel · Chatbot web",
// que llama a Gemini. n8n no guarda memoria: la conversación viaja entera en cada mensaje.
// Variables: CHAT_WEBHOOK_URL y CHAT_WEBHOOK_KEY. CHAT_PRECIOS=0 quita los precios "desde".

import { contexto, precargar, fichas } from '../lib/chat-kb.js';
import { instrucciones, enHorario, PROHIBIDAS } from '../lib/chat-prompt.js';

const MAX_LEN = 600;        // caracteres por mensaje del visitante
const MAX_HIST = 16;        // mensajes de historial que se mandan al modelo
const MAX_TURNOS = 30;      // mensajes por conversación
const MAX_IP_HORA = 60;     // mensajes por IP y hora (aproximado: cada instancia cuenta por su lado)
const turnos = new Map();
const ips = new Map();

function limite(mapa, clave, max, ventana) {
  const ahora = Date.now();
  const e = mapa.get(clave);
  if (!e || ahora - e.t > ventana) { mapa.set(clave, { t: ahora, n: 1 }); return false; }
  e.n += 1;
  return e.n > max;
}

// Inglés o español, para las etiquetas del formulario. El modelo responde solo en el idioma que toque.
export function idioma(txt) {
  const t = ` ${String(txt).toLowerCase()} `;
  if (/[ñáéíóú¿¡]/.test(t)) return 'es';
  const en = (t.match(/\b(the|and|we|i|i'm|you|want|would|like|trip|travel|holiday|hello|hi|to|for|with|my|our|is|are|how|much|what|where|when)\b/g) || []).length;
  const es = (t.match(/\b(el|la|los|las|y|que|de|para|con|un|una|quiero|queremos|viaje|hola|cuanto|donde|cuando|es|mi|nuestro)\b/g) || []).length;
  return en >= 2 && en > es ? 'en' : 'es';
}

// Solo se aceptan peticiones desde la propia web (o sus vistas previas de Vercel), para que nadie gaste
// el cupo de IA llamando a la API desde fuera. Sin cabecera Origin solo se permite fuera de producción (pruebas).
export function origenPermitido(req) {
  const o = String(req.headers.origin || '');
  if (!o) return process.env.VERCEL_ENV !== 'production';
  try {
    const h = new URL(o).hostname;
    return h === 'myselectiontravel.com' || h.endsWith('.myselectiontravel.com') || (h.endsWith('.vercel.app') && h.startsWith('myselectiontravel')) || h === 'localhost';
  } catch { return false; }
}

export default async function handler(req, res) {
  res.setHeader('cache-control', 'no-store');
  // GET al abrir el chat: despierta la función y carga el catálogo antes de que el visitante escriba.
  if (req.method === 'GET') { try { await precargar(); } catch {} return res.status(204).end(); }
  if (req.method !== 'POST') return res.status(405).json({ error: 'Método no permitido' });

  if (!origenPermitido(req)) return res.status(403).json({ error: 'Origen no permitido' });

  const url = process.env.CHAT_WEBHOOK_URL;
  const key = process.env.CHAT_WEBHOOK_KEY;
  if (!url || !key) return res.status(503).json({ error: 'Chat sin configurar' });

  let body = req.body;
  if (typeof body === 'string') { try { body = JSON.parse(body); } catch { body = null; } }
  if (!body || typeof body !== 'object') return res.status(400).json({ error: 'Datos no válidos' });

  const sesion = String(body.sesion || '');
  const mensaje = String(body.mensaje || '').trim().slice(0, MAX_LEN);
  if (!/^[a-zA-Z0-9_-]{12,64}$/.test(sesion) || !mensaje) return res.status(400).json({ error: 'Datos no válidos' });

  const ip = String(req.headers['x-forwarded-for'] || '').split(',')[0].trim() || 'x';
  if (limite(ips, ip, MAX_IP_HORA, 3600e3)) return res.status(429).json({ error: 'Demasiados mensajes' });
  if (limite(turnos, sesion, MAX_TURNOS, 6 * 3600e3)) {
    return res.status(200).json({ ok: true, respuesta: 'Para seguir con tu viaje lo mejor es que lo vea el equipo. Puedes llamar al 961 10 41 85 o dejarme tus datos y te llaman ellos.', contacto: 'viaje', idioma: idioma(mensaje) });
  }

  // Historial que guarda el navegador: [{r:'u'|'b', t:'...'}]. Solo texto, recortado.
  const historial = (Array.isArray(body.historial) ? body.historial : [])
    .filter(m => m && (m.r === 'u' || m.r === 'b') && typeof m.t === 'string')
    .slice(-MAX_HIST)
    .map(m => ({ r: m.r, t: m.t.slice(0, m.r === 'u' ? MAX_LEN : 1500) }));
  // Formato de Gemini: turnos user/model; el primero siempre es del visitante.
  // En inglés, el recordatorio va pegado al último mensaje: los modelos ligeros siguen el idioma de las instrucciones si no.
  const ultimo = idioma(mensaje) === 'en' ? `${mensaje}\n\n(Reply in English.)` : mensaje;
  const contents = [...historial, { r: 'u', t: ultimo }]
    .map(m => ({ role: m.r === 'u' ? 'user' : 'model', parts: [{ text: m.t }] }));
  while (contents.length && contents[0].role !== 'user') contents.shift();

  const precios = process.env.CHAT_PRECIOS !== '0';
  const fecha = new Date().toLocaleDateString('es-ES', { timeZone: 'Europe/Madrid', weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
  const consulta = [...historial.filter(m => m.r === 'u').slice(-4).map(m => m.t), mensaje].join('\n');

  try {
    const ctx = await contexto({ consulta, pagina: String(body.pagina || '').slice(0, 300), precios });
    const sistema = instrucciones({ contexto: ctx.texto, precios, fecha, enHorario: enHorario(), idioma: idioma(mensaje) });
    const preguntar = async (cont, ms) => {
      const ac = new AbortController();
      const t = setTimeout(() => ac.abort(), ms);
      try {
        const r = await fetch(url, { method: 'POST', headers: { 'content-type': 'application/json', 'x-mst-key': key }, body: JSON.stringify({ sesion, contents: cont, sistema }), signal: ac.signal });
        if (!r.ok) throw new Error(`n8n respondió ${r.status}`);
        const j = await r.json().catch(() => ({}));
        const txt = String(j.respuesta || '').trim();
        if (!j.ok || !txt) throw new Error('n8n sin respuesta' + (j.fin ? ` (${j.fin})` : ''));
        if (j.fin && j.fin !== 'STOP') console.warn('[chat] respuesta terminada por', j.fin);
        return txt;
      } finally { clearTimeout(t); }
    };
    let respuesta = await preguntar(contents, 50000);
    // Si la respuesta se queda en un resumen (sin pregunta ni paso al equipo), se pide otra vez con un recordatorio.
    if (!respuesta.includes('?') && !/\[\[CONTACTO/i.test(respuesta)) {
      const aviso = idioma(mensaje) === 'en' ? '(Remember: end with one question to move forward, or offer to pass the enquiry to the team with the marker.)' : '(Recuerda: termina con una sola pregunta para avanzar o, si ya tienes los datos obligatorios, ofrece pasar la consulta al equipo con la marca.)';
      const otra = contents.slice(0, -1).concat([{ role: 'user', parts: [{ text: contents[contents.length - 1].parts[0].text + '\n\n' + aviso }] }]);
      try { const r2 = await preguntar(otra, 15000); if (r2.includes('?') || /\[\[CONTACTO/i.test(r2)) respuesta = r2; } catch (e) { console.warn('[chat] segundo intento', e.message); }
    }
    const m = respuesta.match(/\[\[CONTACTO(?::(viaje|duda|problema))?\]\]/i);
    let contacto = m ? (m[1] || 'viaje').toLowerCase() : null;
    // Freno: el formulario de viaje no sale en el primer mensaje salvo que el visitante pida contacto, precio o reserva.
    const turnosUsuario = historial.filter(x => x.r === 'u').length + 1;
    if (contacto === 'viaje' && turnosUsuario < 2 && !/llam|contact|presupuest|reserv|precio|cu[aá]nto|hablar|tel[eé]fono|email|correo|call|quote|book|price|how much|phone/i.test(mensaje)) contacto = null;
    let opciones = [];
    const mo = respuesta.match(/\[\[OPCIONES:([^\]]*)\]\]/i);
    if (mo && !contacto) opciones = mo[1].split('|').map(x => x.replace(/[\[\]<>]/g, '').trim()).filter(x => x && x.length <= 40).slice(0, 4);
    respuesta = respuesta.replace(/\s*\[\[OPCIONES:[^\]]*\]\]\s*/gi, '\n');
    respuesta = respuesta.replace(/\s*\[\[CONTACTO[^\]]*\]\]\s*/gi, '\n').replace(/\*\*([^*]+)\*\*/g, '$1').replace(/[ \t]+\n/g, '\n').replace(/\n{2,}/g, '\n').trim();
    // Si hay formulario y el texto no lo anuncia, se añade una frase fija para que se entienda.
    if (contacto && respuesta && !/equipo|team|datos|details/i.test(respuesta)) {
      respuesta += idioma(mensaje) === 'en' ? '\nIf you like, leave your details below and the team will prepare a proposal for you.' : '\nSi te parece, déjame tus datos aquí abajo y el equipo te prepara una propuesta.';
    }
    // Si el modelo solo ha devuelto la marca, se responde con una frase fija para que no quede un mensaje vacío.
    if (!respuesta) {
      if (!contacto) throw new Error('respuesta vacía');
      respuesta = idioma(mensaje) === 'en' ? 'Of course. Leave your details below and the team will get back to you.' : 'Claro. Déjame tus datos aquí abajo y el equipo te contesta.';
    }
    const sinEnlaces = respuesta.replace(/\[[^\]]*\]\([^)]*\)/g, '');
    const malas = PROHIBIDAS.filter(p => new RegExp(`(^|[^a-záéíóúñ])${p}`, 'i').test(sinEnlaces));
    if (malas.length) console.warn('[chat] palabras prohibidas en la respuesta:', malas.join(', '));
    let viajes = [];
    try { viajes = await fichas(respuesta, precios); } catch {}
    return res.status(200).json({ ok: true, respuesta, contacto, opciones, viajes, idioma: idioma(mensaje) });
  } catch (e) {
    console.error('[chat]', e.message);
    return res.status(502).json({ error: 'No se pudo responder' });
  }
}
