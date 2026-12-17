// POST /api/chat -> asistente de la web.
// Busca en el catálogo los viajes que encajan con lo que pregunta el visitante y manda el
// mensaje al flujo de n8n "My Selection Travel · Chatbot web", que llama al modelo de IA
// y guarda la memoria de la conversación por sesión.
// Variables de entorno: CHAT_WEBHOOK_URL y CHAT_WEBHOOK_KEY. CHAT_PRECIOS=1 deja que el bot dé
// el precio "desde" del catálogo (por defecto no da precios).

import { contexto } from '../lib/chat-kb.js';
import { instrucciones } from '../lib/chat-prompt.js';

const MAX_LEN = 600;        // caracteres por mensaje del visitante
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

export default async function handler(req, res) {
  res.setHeader('cache-control', 'no-store');
  if (req.method !== 'POST') return res.status(405).json({ error: 'Método no permitido' });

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
    return res.status(200).json({ ok: true, respuesta: 'Para seguir con tu viaje lo mejor es hablarlo con una asesora. Llámanos al 961 10 41 85 o déjanos tus datos y te llamamos.', contacto: true });
  }

  const previos = Array.isArray(body.previos) ? body.previos.slice(-3).map(x => String(x).slice(0, MAX_LEN)) : [];
  const precios = process.env.CHAT_PRECIOS === '1';
  const fecha = new Date().toLocaleDateString('es-ES', { timeZone: 'Europe/Madrid', weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });

  try {
    const ctx = await contexto({ consulta: [...previos, mensaje].join('\n'), pagina: String(body.pagina || '').slice(0, 300), precios });
    const ac = new AbortController();
    const t = setTimeout(() => ac.abort(), 40000);
    const r = await fetch(url, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-mst-key': key },
      body: JSON.stringify({ sesion, mensaje, sistema: instrucciones({ contexto: ctx.texto, precios, fecha }) }),
      signal: ac.signal,
    });
    clearTimeout(t);
    if (!r.ok) throw new Error(`n8n respondió ${r.status}`);
    const j = await r.json().catch(() => ({}));
    let respuesta = String(j.respuesta || '').trim();
    if (!j.ok || !respuesta) throw new Error('n8n sin respuesta');
    const contacto = /\[\[CONTACTO\]\]/.test(respuesta);
    respuesta = respuesta.replace(/\s*\[\[CONTACTO\]\]\s*/g, '\n').trim();
    return res.status(200).json({ ok: true, respuesta, contacto });
  } catch (e) {
    console.error('[chat]', e.message);
    return res.status(502).json({ error: 'No se pudo responder' });
  }
}
